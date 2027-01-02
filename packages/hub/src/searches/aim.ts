/**
 * Where a search was aimed (VAN-3127), which decides who may read its
 * words: a space, a document, or a registry opens to whoever may open that
 * place; what is a person's own (their work, day, files, chats) goes to
 * their personal space, which is theirs alone; everything else is the whole
 * hub, which only the estate zoom reads. A place that cannot be told keeps
 * no words, so none ever reaches a reader its place would refuse.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { workspaceBySlug } from '../authz.ts';
import { documentBySlug } from '../documents/repo.ts';
import type { Address } from '../text/address.ts';
import { placeAddress } from '../text/items.ts';
import { ESTATE, MY_WORKSPACES } from '../tracking/runs.ts';

/** One place, or `{}` for the whole hub. */
export interface Aim {
  readonly workspace?: string;
  readonly document?: string;
  readonly registry?: string;
}

const HUB: Aim = {};

async function own(ctx: AppContext, p: Principal): Promise<Aim | undefined> {
  const w = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' and disabled_at is null", [p.orgId, p.userId]);
  return w && { workspace: w.id };
}

async function space(ctx: AppContext, p: Principal, slug: string): Promise<Aim | undefined> {
  if (slug === MY_WORKSPACES) return own(ctx, p);
  const w = await workspaceBySlug(ctx.db, p.orgId, slug);
  return w && { workspace: w.id };
}

/** An address that names a space or a scope: a scope is no one space's, so it counts for the hub. */
const spaceOrScope = async (ctx: AppContext, p: Principal, id: string): Promise<Aim | undefined> => (id === MY_WORKSPACES ? own(ctx, p) : id === ESTATE ? HUB : ((await space(ctx, p, id)) ?? HUB));

async function document(ctx: AppContext, p: Principal, slug: string, name: string): Promise<Aim | undefined> {
  const at = await space(ctx, p, slug);
  const d = at?.workspace ? await documentBySlug(ctx.db, at.workspace, name) : undefined;
  return d && { document: d.id };
}

async function registry(ctx: AppContext, p: Principal, prefix: string): Promise<Aim | undefined> {
  const r = await maybe<{ id: string }>(ctx.db, 'select id from decision_registries where org_id = $1 and prefix = $2', [p.orgId, prefix]);
  return r && { registry: r.id };
}

/** The place an address stands for; none when it cannot be told. */
export async function aimOf(ctx: AppContext, p: Principal, given: Address): Promise<Aim | undefined> {
  const a = await placeAddress(ctx, p, given);
  switch (a.kind) {
    case 'workspace':
    case 'journal':
    case 'journal-day':
    case 'dashboards':
    case 'dashboard':
      return space(ctx, p, a.workspace);
    case 'document':
    case 'page':
      return document(ctx, p, a.workspace, a.document);
    case 'kind':
      return space(ctx, p, a.prefix.slice(0, a.prefix.indexOf('/')));
    case 'registry':
      return registry(ctx, p, a.prefix);
    case 'record':
      return registry(ctx, p, a.ref.slice(0, a.ref.lastIndexOf('-')));
    case 'item': {
      const i = await maybe<{ workspace_id: string }>(ctx.db, 'select workspace_id from items where org_id = $1 and key = $2', [p.orgId, a.key]);
      return i && { workspace: i.workspace_id };
    }
    case 'glossary':
    case 'showcases':
      return a.workspace === undefined ? HUB : space(ctx, p, a.workspace);
    case 'status':
      return spaceOrScope(ctx, p, a.at);
    case 'runs':
    case 'analytics':
    case 'utilization':
      return spaceOrScope(ctx, p, a.id);
    case 'program':
      return spaceOrScope(ctx, p, a.scope);
    case 'mine':
    case 'day':
    case 'file':
    case 'person':
    case 'sprout':
    case 'time':
    case 'timesheet':
    case 'favorites':
    case 'queries':
    case 'query':
    case 'friction':
    case 'wakes':
    case 'delegations':
    case 'delegation':
    case 'routines':
    case 'routine':
      return own(ctx, p);
    case 'request':
    case 'permanent':
      return undefined;
    case 'root':
    case 'ask':
    case 'guide':
    case 'help':
    case 'schema':
    case 'scopes':
    case 'scope':
    case 'standards':
    case 'standard':
    case 'policies':
    case 'steering':
    case 'analytics-grants':
    case 'governance':
    case 'conflicts':
    case 'conflict':
    case 'exceptions':
    case 'exception':
    case 'budgets':
    case 'jobs':
    case 'installs':
    case 'install':
    case 'load':
    case 'load-budgets':
    case 'playbook':
    case 'hub':
    case 'hub-under':
    case 'hub-settings':
    case 'sprout-console':
    case 'friction-points':
    case 'friction-point':
    case 'features':
    case 'feature':
    case 'catalog-thing':
    case 'goals':
      return HUB;
  }
}
