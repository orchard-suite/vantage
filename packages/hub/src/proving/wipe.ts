/**
 * Taking a proving space away, whole, and moving one's clock back. Both
 * act on every row the space holds (reach.ts) and refuse an organization
 * that is no proving space, so no call can reach a person's work.
 */
import type { AppContext } from '../context.ts';
import { forgetAttachments } from '../sprout/attachments.ts';
import { makeMonths } from '../tracking/store.ts';
import { isProving } from './org.ts';
import { orgTables } from './reach.ts';

/** Where the hub keeps an organization's files, each under the organization's id. */
const FILES = ['assets', 'icons', 'sites', 'photos', 'uploads', 'recordings', 'items', 'kept', 'connector-files', 'batches', 'repositories'] as const;

/** The most days a space's clock moves back in one call: the item history keeps a piece for each month, and those before it are gone. */
export const AGE_MAX = 90;

/** Tables whose times say when the hub's own machinery runs, not when something happened in the space. */
const MACHINERY: ReadonlySet<string> = new Set(['jobs', 'sprout_shared_hosts', 'sprout_rooms', 'sprout_room_slots', 'sprout_computers', 'tokens', 'agents']);

const held = (orgId: string): void => {
  if (!isProving(orgId)) throw new Error(`${orgId} is no proving space`);
};

/** Deletes a proving space: its rows, its files, and the organization itself. Answers how many rows went. */
export async function wipe(ctx: AppContext, orgId: string): Promise<number> {
  held(orgId);
  const tables = await orgTables(ctx.db);
  const talks = (await ctx.db.query<{ id: string }>('select id from sprout_conversation_rows where org_id = $1', [orgId])).map((r) => r.id);
  const keys = new Set<string>();
  for (const t of tables) {
    if (!t.columns.some((c) => c.name === 'blob_key')) continue;
    for (const r of await ctx.db.query<{ key: string }>(`select distinct blob_key as key from "${t.name}" where ${t.mine}`, [orgId])) keys.add(r.key);
  }
  const rows = await ctx.db.transaction(async (tx) => {
    // Whoever is still writing a row of the space ends first, and nobody starts another: a row that lands behind the deletes would hold the organization.
    await tx.query('select 1 from orgs where id = $1 for update', [orgId]);
    let n = 0;
    for (const t of tables) n += Number((await tx.query<{ n: string }>(`with gone as (delete from "${t.name}" where ${t.mine} returning 1) select count(*)::text as n from gone`, [orgId]))[0]!.n);
    // A delete tells the search feed and the catalog's marks what went, which writes rows of the space again.
    for (const t of tables) if (t.mine === 'org_id = $1') await tx.query(`delete from "${t.name}" where org_id = $1`, [orgId]);
    await tx.query('delete from orgs where id = $1', [orgId]);
    return n;
  });
  for (const kind of FILES) for (const key of await ctx.blob.list(`${kind}/${orgId}/`)) keys.add(key);
  for (const key of keys) await ctx.blob.delete(key);
  await forgetAttachments(ctx.blob, talks);
  ctx.log.info('proving.wiped', { space: orgId, rows, files: keys.size });
  return rows;
}

/**
 * Moves everything a proving space holds `days` back, as if it had all
 * happened that long ago: what waits a week for a check reads as a week
 * old. A date in an item's own text or labels stays as written. Answers
 * how many tables moved.
 */
export async function age(ctx: AppContext, orgId: string, days: number): Promise<number> {
  held(orgId);
  const first = (await ctx.db.query<{ at: Date | null }>('select min(created_at) as at from item_rows where org_id = $1', [orgId]))[0]?.at;
  if (first) await makeMonths(ctx.db, [new Date(first.getTime() - (days + 1) * 86_400_000).toISOString(), new Date().toISOString()]);
  return ctx.db.transaction(async (tx) => {
    let moved = 0;
    for (const t of await orgTables(tx)) {
      const times = t.columns.filter((c) => c.type === 'timestamp with time zone').map((c) => c.name);
      if (!times.length || MACHINERY.has(t.name)) continue;
      const sets = times.map((c) => `"${c}" = "${c}" - make_interval(days => $2)`).join(', ');
      await tx.query(`update "${t.name}" set ${sets} where ${t.mine}`, [orgId, days]);
      moved++;
    }
    return moved;
  });
}
