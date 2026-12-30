/**
 * Modules' apps (VAN-2005). An admin registers an OAuth client
 * with the kinds it works and the workspace its kinds live in. Under its
 * app role a module reads its kinds whole, puts items and publishes their
 * labels, links them, and loads its kinds files; it never holds an item and
 * never makes a move a lifecycle gives a person. A person's act comes with
 * the person's own token.
 */
import { kindIds } from './kinds.ts';
import { ruleActor, RULE_SURFACE } from './rules.ts';
import type { Actor } from './store.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { requireWorkspace } from '../authz.ts';
import { requireRoom } from '../roles.ts';
import { randomId } from '../crypto.ts';
import { badRequest, forbidden } from '../http.ts';
import { audit } from '../audit.ts';
import { workspaceById } from '../workspace-by-id.ts';

export interface AppRow {
  readonly id: string;
  readonly org_id: string;
  readonly client_id: string;
  readonly name: string;
  readonly workspace_id: string;
  readonly kinds: readonly string[];
}

export async function appOf(db: Db, orgId: string, clientId: string): Promise<AppRow | undefined> {
  return maybe<AppRow>(db, 'select * from item_apps where org_id = $1 and client_id = $2', [orgId, clientId]);
}

/** The app a module principal stands for; refused when no admin registered its client. */
export async function requireApp(ctx: AppContext, p: Principal): Promise<AppRow> {
  if (!p.module) throw forbidden('only a module app works as an app');
  const app = await appOf(ctx.db, p.orgId, p.module.clientId);
  if (!app) throw forbidden(`no admin has registered client ${p.module.clientId} as a module; register it with POST /api/v1/apps`);
  return app;
}

/** Who acts when nobody in person does: a tracker mirror's connector, a kind's rule, or a module's own app; undefined for a person or an agent. */
export function appActor(p: Principal): Actor | undefined {
  if (p.mirror) return { userId: `connector:${p.mirror.sourceId}`, kind: 'app', agentId: null, surface: `app:connector:${p.mirror.sourceId}` };
  if (p.rule) return { userId: ruleActor(p.rule.kindId, p.rule.id), kind: 'app', agentId: null, surface: `${RULE_SURFACE}${p.rule.run}` };
  if (p.module) return { userId: `app:${p.module.clientId}`, kind: 'app', agentId: null, surface: `app:${p.module.clientId}` };
  return undefined;
}

/** Throws unless the principal is a person or an agent: an app holds nothing and makes no person's move. */
export function requirePerson(p: Principal, what: string): void {
  if (p.rule) throw forbidden(`${what} is for a person or an agent; a rule holds nothing`);
  if (p.module) throw forbidden(`${what} is for a person or an agent; a module makes a person's act with the person's own token, and its own work with its app`);
}

export interface AppInput {
  readonly clientId: string;
  readonly name: string;
  readonly workspace: string;
  readonly kinds: readonly string[];
}

/** Registers a module's client, or changes what it may work. Admins only. */
export async function registerApp(ctx: AppContext, p: Principal, input: AppInput): Promise<AppRow> {
  requireRoom(p, 'keys', 'act');
  const ws = await requireWorkspace(ctx.db, p, input.workspace, 'author');
  const kinds = [...new Set(input.kinds.map((k) => k.trim()))];
  if (kinds.some((k) => !KIND_NAME.test(k))) throw badRequest("kinds are named by address (shop/forms), by slug in the app's space (forms), or by a code that was a kind's prefix (FORMS)");
  if (!input.clientId.trim() || !input.name.trim()) throw badRequest('an app has a client id and a name');
  const existing = await appOf(ctx.db, p.orgId, input.clientId);
  const id = existing?.id ?? randomId();
  await ctx.db.query(
    `insert into item_apps (id, org_id, client_id, name, workspace_id, kinds, created_by) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (org_id, client_id) do update set name = excluded.name, workspace_id = excluded.workspace_id, kinds = excluded.kinds`,
    [id, p.orgId, input.clientId, input.name.trim(), ws.id, JSON.stringify(kinds), p.userId],
  );
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: existing ? 'app.update' : 'app.register', surface: p.surface, target: `app:${input.clientId}`, details: { name: input.name, kinds } });
  return (await appOf(ctx.db, p.orgId, input.clientId))!;
}

export async function listApps(ctx: AppContext, p: Principal): Promise<AppRow[]> {
  requireRoom(p, 'keys', 'read');
  return ctx.db.query<AppRow>('select * from item_apps where org_id = $1 order by name', [p.orgId]);
}

/** A kind as an app's registration names one: an address, a slug in the app's workspace, or a code that was a kind's prefix. */
const KIND_NAME = /^(?:[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)?|[A-Z][A-Z0-9]{1,11})$/;

/** The kinds an app works, by id: each name read in the app's own workspace. */
export async function appKindIds(db: Db, app: AppRow): Promise<string[]> {
  const ws = await workspaceById(db, app.workspace_id);
  return kindIds(db, app.org_id, app.kinds, ws?.slug);
}
