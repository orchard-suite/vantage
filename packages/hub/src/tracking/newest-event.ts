/**
 * The newest event of one sort on an item: its last note, its last run,
 * the suggestion that stands. Asks made side by side in a request, of any
 * sorts, are read in one statement, each item by its own index walk
 * (VAN-3123), so a page of cards reads them once.
 */
import type { Db } from '../db/db.ts';
import { byId } from '../load/loader.ts';

/** Each sort: which events it takes, and what it reads of the newest. */
const SORTS = {
  note: { where: "e.type = 'noted'", cols: "e.at, e.data->>'text' as text" },
  ran: { where: "e.type = 'ran'", cols: "e.data->'run' as run" },
  run: { where: 'e.run is not null', cols: 'e.run' },
  // The one event that filed it, and whether anyone but its asker wrote its words since.
  created: { where: "e.type = 'created'", first: true, cols: "e.data->'came' as came, e.data->>'filedBy' as filed_by, e.actor_id, e.actor_kind, e.agent_id, e.data ? 'imported' as imported, exists (select 1 from item_events c where c.item_id = e.item_id and c.type = 'changed' and c.data ? 'bodyId' and c.actor_id is distinct from e.data->>'askerId') as changed" },
  // A suggestion is its space's own: one made before the item went to another space says nothing there.
  suggested: { where: "e.type = 'suggested' and not exists (select 1 from item_events c where c.item_id = e.item_id and c.position > e.position and c.type = 'rekinded' and c.data ? 'workspaceId')", cols: 'e.data, e.actor_id, e.agent_id, e.at' },
  // Whether a new title or body came after it, or it went to another space, whose lines it was never weighed against: then it no longer stands.
  aligned: { where: "e.type = 'aligned'", cols: "e.data, e.actor_id, e.agent_id, e.at, not exists (select 1 from item_events c where c.item_id = e.item_id and c.position > e.position and ((c.type in ('changed', 'mirrored') and (c.data ? 'bodyId' or c.data ? 'title')) or (c.type = 'rekinded' and c.data ? 'workspaceId'))) as current" },
} as const;

export type EventSort = keyof typeof SORTS;

/** The newest event of a sort on the item, as the sort reads it; undefined when it has none. Every sort asked side by side goes in the one statement. */
export function newestEvent<T extends object>(db: Db, sort: EventSort, itemId: string): Promise<T | undefined> {
  return byId(`newest-event`, `${sort}\t${itemId}`, ['item_events'], async (asks) => {
    const by = new Map<EventSort, string[]>();
    for (const a of asks) {
      const [s, id] = a.split('\t') as [EventSort, string];
      (by.get(s) ?? by.set(s, []).get(s)!).push(id);
    }
    const sorts = [...by];
    const rows = await db.query<{ sort: EventSort; item_id: string; row: Record<string, unknown> }>(
      sorts
        .map(([s], i) => `select '${s}' as sort, x.id as item_id, row_to_json(n) as row from unnest($${i + 1}::text[]) as x(id)
         cross join lateral (select ${SORTS[s].cols} from item_events e where e.item_id = x.id and ${SORTS[s].where} order by e.position ${'first' in SORTS[s] ? 'asc' : 'desc'} limit 1) n`)
        .join('\nunion all\n'),
      sorts.map(([, ids]) => ids),
    );
    // A time comes back as text in the row's JSON; it reads as the time it was.
    return new Map(rows.map((r) => [`${r.sort}\t${r.item_id}`, { ...r.row, ...(typeof r.row['at'] === 'string' ? { at: new Date(r.row['at']) } : {}) }]));
  }) as Promise<T | undefined>;
}
