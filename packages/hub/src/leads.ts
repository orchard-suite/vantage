/**
 * A space's leads (VAN-3179 point 2). Leads change the space's setup: its
 * kinds (and the rules a kind holds) and its boards' shared views. Its
 * owner names and removes them, and is always one; a Platform admin acts
 * as one. Any other author works the space's items and proposes a change
 * of setup to a lead. A person's agent leads where its person does. An app
 * loading its own kinds, a connector, a mirror, and an import write setup
 * for the hub, and no lead is asked.
 */
import type { AppContext } from './context.ts';
import type { Db } from './db/db.ts';
import { maybe } from './db/db.ts';
import { once } from './load/loader.ts';
import type { Principal } from './auth/principal.ts';
import { isWorkspaceOwner, requireWorkspace, type WorkspaceRow } from './authz.ts';
import { audit } from './audit.ts';
import { holdersOf } from './auth/people.ts';
import { normalAddress } from './auth/address.ts';
import { badRequest, forbidden, HttpError } from './http.ts';

/** The most leads a space names besides its owner. */
export const LEADS_MAX = 50;

type Space = Pick<WorkspaceRow, 'id' | 'slug' | 'owner_user_id'>;

export interface Lead {
  readonly userId: string;
  readonly email: string | null;
  /** The space's owner, who leads by owning it. */
  readonly owner: boolean;
}

/** The space's leads: its owner first, then the people its owner named, in the order they were named. */
export async function leadsOf(db: Db, ws: Space): Promise<Lead[]> {
  const named = await db.query<{ user_id: string; email: string | null }>('select l.user_id, u.email from space_leads l join users u on u.id = l.user_id where l.workspace_id = $1 and u.disabled_at is null order by l.created_at, u.email', [ws.id]);
  const owner = ws.owner_user_id ? await maybe<{ email: string | null }>(db, 'select email from users where id = $1', [ws.owner_user_id]) : undefined;
  return [...(ws.owner_user_id ? [{ userId: ws.owner_user_id, email: owner?.email ?? null, owner: true }] : []), ...named.filter((r) => r.user_id !== ws.owner_user_id).map((r) => ({ userId: r.user_id, email: r.email, owner: false }))];
}

/** Whether the hub writes this setup for itself: an app loading its own kinds, a connector, a mirror, or an import. No lead is asked then. */
export const writesForHub = (p: Pick<Principal, 'module' | 'connector' | 'mirror' | 'importing'>): boolean => !!(p.module || p.connector || p.mirror || p.importing);

/** Whether the principal may change the space's setup: a lead, its owner, a Platform admin, or the hub writing for itself. */
export async function leads(db: Db, p: Principal, ws: Space): Promise<boolean> {
  return writesForHub(p) || (await isLead(db, p, ws));
}

/** Whether the principal is a lead of the space: named as one, its owner, or a Platform admin; a person's agent where its person is. A move for the space's leads asks it (tracking/gate.ts). */
export async function isLead(db: Db, p: Pick<Principal, 'userId' | 'system'>, ws: Pick<Space, 'id' | 'owner_user_id'>): Promise<boolean> {
  return isWorkspaceOwner(p, ws) || (await once(`space-lead\n${ws.id}\n${p.userId}`, ['space_leads'], () => maybe<{ x: number }>(db, 'select 1 as x from space_leads where workspace_id = $1 and user_id = $2', [ws.id, p.userId]))) !== undefined;
}

/** The leads, named for a person: by address, or by how many when none has one. */
export function leadNames(all: readonly Lead[]): string {
  const named = all.map((l) => l.email).filter((e): e is string => !!e);
  return named.length ? named.join(', ') : 'nobody named yet; its owner or a Platform admin names them';
}

/** A save of setup by someone who does not lead the space; it names the leads, and the proposal it was kept as once the hub filed one. */
export class NotALead extends HttpError {
  constructor(
    readonly space: string,
    readonly what: string,
    readonly leadList: string,
    readonly proposal?: string,
  ) {
    super(403, `only the leads of ${space} change its ${what} (VAN-3179): ${leadList}. ${proposal ? `Nothing was saved; your change is kept as ${proposal}, for a lead to accept or decline` : 'Nothing was saved; propose the change to a lead'}`, { leads: leadList, ...(proposal ? { proposal } : {}) });
  }
}

/** Refuses a change of the space's setup by someone who does not lead it. */
export async function requireLead(db: Db, p: Principal, ws: Space, what: string): Promise<void> {
  if (await leads(db, p, ws)) return;
  throw new NotALead(ws.slug, what, leadNames(await leadsOf(db, ws)));
}

export interface LeadsChange {
  readonly slug: string;
  readonly leads: readonly Lead[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/** Names or removes a space's leads by address: its owner or a Platform admin only. A lead is a person who has signed in here and is not disabled. */
export async function setLeads(ctx: AppContext, p: Principal, by: string, slug: string, input: { readonly add?: readonly string[] | undefined; readonly remove?: readonly string[] | undefined }): Promise<LeadsChange> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${ws.slug} and Platform admins name its leads`);
  const addresses = (list: readonly string[]): string[] =>
    list.map((a) => {
      const n = normalAddress(a);
      if (!n) throw badRequest(`${a} is not an email address`);
      return n;
    });
  const add = addresses(input.add ?? []);
  const remove = addresses(input.remove ?? []);
  if (!add.length && !remove.length) throw badRequest('name who to add or remove as leads, by email');
  const held = await holdersOf(ctx.db, p.orgId, [...add, ...remove]);
  for (const a of add) {
    const h = held.get(a);
    if (!h || h.pending) throw badRequest(`${a} has not signed in here yet; a lead is someone who can change the setup today`);
    if (h.disabled) throw badRequest(`${a} is disabled here`);
  }
  const added: string[] = [];
  const removed: string[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const a of remove) {
      const h = held.get(a);
      if (h?.userId === ws.owner_user_id) throw badRequest(`${a} owns ${ws.slug} and leads it while they own it; hand the space to a new owner first`);
      if (h && (await tx.query('delete from space_leads where workspace_id = $1 and user_id = $2 returning user_id', [ws.id, h.userId])).length) removed.push(a);
    }
    for (const a of add) {
      const h = held.get(a)!;
      if (h.userId === ws.owner_user_id) continue;
      if ((await tx.query('insert into space_leads (org_id, workspace_id, user_id, named_by) values ($1, $2, $3, $4) on conflict do nothing returning user_id', [p.orgId, ws.id, h.userId, by])).length) added.push(a);
    }
    const count = await maybe<{ n: number }>(tx, 'select count(*)::int as n from space_leads where workspace_id = $1', [ws.id]);
    if ((count?.n ?? 0) > LEADS_MAX) throw badRequest(`a space names at most ${LEADS_MAX} leads besides its owner`);
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.leads', surface: p.surface, target: `workspace:${ws.id}`, details: { added, removed } });
  });
  return { slug: ws.slug, leads: await leadsOf(ctx.db, ws), added, removed };
}

/** The answer an agent reads. */
export function leadsText(c: LeadsChange): string {
  const did = [c.added.length ? `named ${c.added.join(', ')}` : '', c.removed.length ? `removed ${c.removed.join(', ')}` : ''].filter(Boolean).join('; ');
  return `${c.slug}: ${did || 'no change'}. Its leads now: ${leadNames(c.leads)}`;
}
