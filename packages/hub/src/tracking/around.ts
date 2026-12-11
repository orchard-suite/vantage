/**
 * The work around some items, for `around:` in a query: the items named,
 * their parents up to the outcome, their parts, and the chain of waits
 * that runs into and out of them. A conversation names a few keys; this
 * draws the roadmap they stand in, and no more.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Reach } from './access.ts';

/** How many waits the walk follows each way from the items named and their parts. */
export const AROUND_WAITS = 4;
/** How many items one `around:` may name. */
export const AROUND_MAX = 50;

/** The ids of the items around the keys named, as the caller may name them: each key is read as they may see it. */
export async function aroundIds(ctx: AppContext, p: Principal, reach: Reach, keys: readonly string[]): Promise<string[]> {
  const seeds = await Promise.all(keys.map(async (k) => (await findItem(ctx, p, k, reach)).item.id));
  const rows = await ctx.db.query<{ id: string }>(
    `with recursive
       down(id) as (select unnest($1::text[]) union select c.id from items c join down on c.parent_id = down.id),
       up(id) as (select unnest($1::text[]) union select i.parent_id from items i join up on i.id = up.id where i.parent_id is not null),
       before(id, n) as (select id, 0 from down union select l.target, b.n + 1 from item_links l join before b on l.item_id = b.id where l.rel = 'waits-on' and b.n < $2),
       after(id, n) as (select id, 0 from down union select l.item_id, a.n + 1 from item_links l join after a on l.target = a.id where l.rel = 'waits-on' and a.n < $2)
     select id from up union select id from before union select id from after`,
    [seeds, AROUND_WAITS],
  );
  return rows.map((r) => r.id);
}
