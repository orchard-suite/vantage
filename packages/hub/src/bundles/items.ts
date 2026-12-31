/**
 * Items a bundle shares through its query members (VAN-3049, VAN-3042).
 * Each query runs as the steward who added it, so a bundle shares only
 * items that person could see, and only in the kinds the query names. A
 * bundle reader reads a matching item read only; an item in a workspace
 * marked sensitive (VAN-2012), in a restricted one, or in an area (VAN-2033
 * point 6) never travels.
 */
import { mayLeaveSql } from '../areas/area.ts';
import type { AppContext } from '../context.ts';
import { memberTeams } from '../auth/identity.ts';
import type { Db } from '../db/db.ts';
import type { Principal, SystemRole } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { reachOf } from '../tracking/access.ts';
import { compileQuery } from '../tracking/query-compile.ts';
import { find } from '../tracking/read.ts';

interface QueryMember {
  readonly bundle_id: string;
  readonly query: string;
  readonly added_by: string;
  readonly org_id: string;
}

/** The query members of the bundles a reader reads. */
async function queriesFor(db: Db, p: Pick<Principal, 'userId' | 'teamIds'>): Promise<QueryMember[]> {
  return db.query<QueryMember>(
    "select m.bundle_id, m.target as query, m.added_by, b.org_id from bundle_members m join bundles b on b.id = m.bundle_id where m.kind = 'query' and m.bundle_id in (select id from bundles_of($1, $2::text[]))",
    [p.userId, [...p.teamIds]],
  );
}

/** The steward who added a query, as a principal: what they see bounds what it shares. */
async function asAdder(db: Db, m: QueryMember): Promise<Principal | undefined> {
  const u = await maybe<{ subject: string; system_role: SystemRole | null }>(db, 'select subject, system_role from users where id = $1 and disabled_at is null', [m.added_by]);
  if (!u) return undefined;
  const teamIds = await memberTeams(db, m.added_by, m.org_id);
  return { userId: m.added_by, orgId: m.org_id, subject: u.subject, ...(u.system_role ? { system: u.system_role } : {}), teamIds, surface: 'system', via: 'none' };
}

/** Whether a space keeps its items out of every bundle: it is marked sensitive, or nothing leaves it. */
const kept = async (db: Db, workspaceId: string): Promise<boolean> => (await db.query(`select 1 as x from workspaces w where w.id = $1 and (not ${mayLeaveSql('w')} or exists (select 1 from sensitive_marks s where s.target_kind = 'workspace' and s.target_id = w.id))`, [workspaceId])).length > 0;

/** Whether a bundle the reader reads shares this item through one of its queries. */
export async function bundledItem(ctx: AppContext, p: Pick<Principal, 'userId' | 'teamIds' | 'orgId'>, item: { readonly id: string; readonly workspaceId: string }): Promise<boolean> {
  const queries = (await queriesFor(ctx.db, p)).filter((m) => m.org_id === p.orgId);
  if (!queries.length || (await kept(ctx.db, item.workspaceId))) return false;
  for (const m of queries) {
    const as = await asAdder(ctx.db, m);
    if (!as) continue;
    const reach = await reachOf(ctx, as);
    const c = await compileQuery(ctx, as, reach, m.query);
    if ((await find(ctx, as, { ...c.find, ids: [item.id], limit: 1 }, reach)).rows.length) return true;
  }
  return false;
}

export interface SharedItem {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
}

/** The first page of the items one query member shares, as its steward sees them, and how many it matches. */
export async function sharedItems(ctx: AppContext, m: { readonly bundleId: string; readonly query: string }, limit = 40): Promise<{ items: SharedItem[]; total: number }> {
  const row = await maybe<QueryMember>(ctx.db, "select m.bundle_id, m.target as query, m.added_by, b.org_id from bundle_members m join bundles b on b.id = m.bundle_id where m.bundle_id = $1 and m.kind = 'query' and m.target = $2", [m.bundleId, m.query]);
  const as = row ? await asAdder(ctx.db, row) : undefined;
  if (!as) return { items: [], total: 0 };
  const reach = await reachOf(ctx, as);
  const c = await compileQuery(ctx, as, reach, m.query);
  const r = await find(ctx, as, { ...c.find, limit }, reach);
  const items: SharedItem[] = [];
  for (const x of r.rows) {
    const ws = await maybe<{ workspace_id: string }>(ctx.db, 'select workspace_id from item_rows where org_id = $1 and key = $2', [row!.org_id, x.key]);
    if (ws && !(await kept(ctx.db, ws.workspace_id))) items.push({ key: x.key, title: x.title, workspace: x.workspace });
  }
  return { items, total: r.total };
}
