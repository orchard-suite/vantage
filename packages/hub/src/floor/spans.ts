/**
 * When each run held its items (VANW-1357): every claim it made, from the
 * claim to the release that ended it, or open while it still holds it.
 * The Agents page draws these as the run's work on its lane; the time
 * between them is the session sitting open, not work.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { eventOf, keyed, runKeys } from '../models/event-keys.ts';

/** One claim a run held: the item, when it started, and when it ended (null while it holds it). */
export interface RunSpan {
  readonly run: string;
  readonly key: string;
  readonly from: string;
  readonly to: string | null;
}

/** The claims of these runs that were held at any time since `since`, oldest first, on items the reader may see. */
export async function runSpans(ctx: AppContext, p: Principal, runs: readonly string[], since: Date): Promise<RunSpan[]> {
  if (!runs.length) return [];
  const seen = visibleWhere(blended(await reachOf(ctx, p)), 4);
  const rows = await ctx.dbRead.query<{ run: string; key: string; from: Date; to: Date | null }>(
    `select x.* from (
       select e.data ->> 'run' as run, i.key, e.at as from,
              (select r.at from item_events r where r.item_id = e.item_id and r.type = 'released' and r.position > e.position order by r.position limit 1) as to
         from ${keyed('$1', runKeys('$2'), true)} k ${eventOf('k', 'e')} join items i on i.id = e.item_id
        where e.type = 'claimed' and e.data ->> 'run' = any($2::text[]) and ${seen.sql}) x
      where x.to is null or x.to >= $3 order by x.from`,
    [p.orgId, runs, since, ...seen.params],
  );
  return rows.map((r) => ({ run: r.run, key: r.key, from: r.from.toISOString(), to: r.to ? r.to.toISOString() : null }));
}
