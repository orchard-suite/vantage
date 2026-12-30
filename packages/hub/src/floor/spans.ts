/**
 * When each run held its items (VANW-1357): every claim it made, from
 * when its work began (VAN-3169) to the release that ended it, or to when
 * the run's record says the work was over, or open while it still holds it.
 * The Agents page draws these as the run's work on its lane; the time
 * between them is the session sitting open, not work.
 */
import type { AppContext } from '../context.ts';
import { eventWhat } from '../tracking/event-text.ts';
import type { EventData } from '../tracking/state.ts';
import type { Principal } from '../auth/principal.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { eventOf, keyed, runKeys, runOfEvent, workKeys } from '../models/event-keys.ts';
import { CLAIM_BEGAN, RUN_ENDED } from '../tracking/began.ts';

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
       select distinct on (e.position) er.run, i.key, ${CLAIM_BEGAN('e')} as from,
              (select least(r.at, (select ${RUN_ENDED('q')} from item_events q where q.item_id = e.item_id and q.type = 'ran' and q.run = er.run and q.position > e.position order by q.position limit 1))
                 from item_events r where r.item_id = e.item_id and r.type = 'released' and r.position > e.position order by r.position limit 1) as to
         from ${keyed('$1', workKeys('$2', true), true)} k ${eventOf('k', 'e')} ${runOfEvent('e', 'er', "e.data ->> 'run'")} join items i on i.id = e.item_id
        where e.type = 'claimed' and er.run = any($2::text[]) and ${seen.sql}) x
      where x.to is null or (x.to >= $3 and x.to >= x.from) order by x.from`,
    [p.orgId, runs, since, ...seen.params],
  );
  return rows.map((r) => ({ run: r.run, key: r.key, from: r.from.toISOString(), to: r.to ? r.to.toISOString() : null }));
}

/** One act of a run on an item that is not a hold of it (VAN-3167): a note, a link, a move, a tick, a file, a question. */
export interface RunMark {
  readonly run: string;
  readonly key: string;
  readonly at: string;
  /** The act in a few words. */
  readonly what: string;
}

/** The most acts one read answers. */
export const MARKS = 3000;

/** The acts of these runs in [`from`, `to`) on items the reader may see, oldest first. A hold is a span, never a mark. */
export async function runMarks(ctx: AppContext, p: Principal, runs: readonly string[], from: Date, to: Date): Promise<RunMark[]> {
  if (!runs.length) return [];
  const seen = visibleWhere(blended(await reachOf(ctx, p)), 5);
  const rows = await ctx.dbRead.query<{ run: string; key: string; at: Date; data: EventData }>(
    `select er.run, i.key, e.at, e.data from ${keyed('$1', runKeys('$2'), true)} k ${eventOf('k', 'e')} ${runOfEvent('e', 'er')} join items i on i.id = e.item_id
      where er.run = any($2::text[]) and e.type not in ('claimed', 'released', 'renewed', 'held', 'watched', 'unwatched') and e.at >= $3 and e.at < $4 and ${seen.sql}
      order by e.at limit ${MARKS}`,
    [p.orgId, runs, from, to, ...seen.params],
  );
  return rows.map((r) => ({ run: r.run, key: r.key, at: r.at.toISOString(), what: eventWhat(r.data) }));
}
