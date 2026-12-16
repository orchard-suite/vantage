/**
 * The newest event of one sort on an item: its last note, its last run,
 * the suggestion that stands. Asks for the same sort made side by side in
 * a request are read in one statement, each item by its own index walk
 * (VAN-3123), so a page of cards reads each sort once.
 */
import type { Db } from '../db/db.ts';
import { byId } from '../load/loader.ts';

/** Each sort: which events it takes, and what it reads of the newest. */
const SORTS = {
  note: { where: "e.type = 'noted'", cols: "e.at, e.data->>'text' as text" },
  ran: { where: "e.type = 'ran'", cols: "e.data->'run' as run" },
  run: { where: 'e.run is not null', cols: 'e.run' },
  suggested: { where: "e.type = 'suggested'", cols: 'e.data, e.actor_id, e.agent_id, e.at' },
  // Whether a new title or body came after it, so it no longer stands.
  aligned: { where: "e.type = 'aligned'", cols: "e.data, e.actor_id, e.agent_id, e.at, not exists (select 1 from item_events c where c.item_id = e.item_id and c.position > e.position and c.type in ('changed', 'mirrored') and (c.data ? 'bodyId' or c.data ? 'title')) as current" },
} as const;

export type EventSort = keyof typeof SORTS;

/** The newest event of a sort on the item, as the sort reads it; undefined when it has none. */
export function newestEvent<T extends object>(db: Db, sort: EventSort, itemId: string): Promise<T | undefined> {
  const { where, cols } = SORTS[sort];
  return byId(`newest-event\n${sort}`, itemId, ['item_events'], async (ids) => {
    const rows = await db.query<T & { item_id: string }>(
      `select x.id as item_id, n.* from unnest($1::text[]) as x(id)
         cross join lateral (select ${cols} from item_events e where e.item_id = x.id and ${where} order by e.position desc limit 1) n`,
      [[...ids]],
    );
    return new Map(rows.map((r) => [r.item_id, r]));
  });
}
