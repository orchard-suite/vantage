/**
 * How many lines of an item's Done when are still open (VAN-3129): kept on
 * its row as it is written, and counted once for the items written before.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { criteriaOf } from './criteria.ts';
import type { ItemState } from './state.ts';

/** How many lines of its Done when are open, and how many of those its work meets: every one, since proof meets each line (VAN-3129, VAN-3138); none for an item with no body. */
export async function openLines(db: Db, s: Pick<ItemState, 'bodyId' | 'ticks'>): Promise<OpenLines> {
  if (!s.bodyId) return { all: 0, work: 0 };
  return openIn((await maybe<{ text: string }>(db, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '', s.ticks);
}

/** How many lines of a body's Done when are open once these ticks are in. */
export function openIn(text: string, ticks: ItemState['ticks']): OpenLines {
  const open = criteriaOf(text, ticks).filter((c) => !c.tick).length;
  return { all: open, work: open };
}

export interface OpenLines {
  readonly all: number;
  readonly work: number;
}

/**
 * Counts the open lines of each item that has no count yet (VAN-3129): the
 * items written before the hub kept them. Answers how many it counted.
 */
export async function backfillLines(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; body_id: string | null; ticks: ItemState['ticks'] }>('select id, body_id, ticks from item_rows where open_lines is null order by id');
  for (const r of rows) {
    const open = await openLines(db, { bodyId: r.body_id, ticks: r.ticks });
    await db.query('update item_rows set open_lines = $2, open_work = $3 where id = $1 and open_lines is null', [r.id, open.all, open.work]);
  }
  return rows.length;
}

