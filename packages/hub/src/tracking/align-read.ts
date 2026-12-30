/**
 * What the gate reads of an item's alignment (VAN-3148, VAN-3151): the
 * newest one written on it, while the item still reads as it did when it
 * was weighed, and whether its asker is outside its space's team. It reads
 * events and rosters alone, so the ground a move stands on can carry it.
 */
import type { Db } from '../db/db.ts';
import { newestEvent } from './newest-event.ts';
import { ASKED_OUTSIDE } from './sql-rules.ts';
import type { Aligned, CitedLine, Verdict } from './align-shape.ts';
import type { ItemState } from './state.ts';
import { byId } from '../load/loader.ts';
import { kindById } from './kinds.ts';
import { natureOf } from './request-types.ts';

export interface Weighed {
  /** The alignment that stands: its verdict, and whether one against quotes its line. */
  readonly alignment?: { readonly verdict: Verdict; readonly cited: boolean };
  /** It was asked from outside: its asker is no member of its space, or it came from an item whose asker is none of that item's, read now. */
  readonly outside: boolean;
}

/** Whether an item was asked from outside its team: by its own asker, or by the asker of an item it links came-from. The one rule a list reads too. */
export async function askedOutside(db: Db, itemId: string): Promise<boolean> {
  const outside = await byId('asked-outside', itemId, ['item_rows', 'item_links', 'workspaces', 'grants', 'team_members'], async (ids) =>
    new Map((await db.query<{ id: string; outside: boolean }>(`select i.id, ${ASKED_OUTSIDE} as outside from item_rows i where i.id = any($1::text[])`, [[...ids]])).map((r) => [r.id, r.outside])),
  );
  return outside === true;
}

/** How an item not yet started weighs: only an ask to accept and a plan to approve are weighed, so started work reads as inside and unweighed, and so do a question and a problem, by the nature its kind gives its type (VAN-3155). */
export async function weighedOf(db: Db, item: Pick<ItemState, 'id' | 'kindId' | 'class' | 'labels'>): Promise<Weighed> {
  if (item.class !== 'not-started') return { outside: false };
  const type = item.labels['type'];
  if (type && natureOf((await kindById(db, item.kindId))?.definition, type) !== 'change') return { outside: false };
  const [row, outside] = await Promise.all([newestEvent<{ data: Aligned; current: boolean }>(db, 'aligned', item.id), askedOutside(db, item.id)]);
  return { ...(row?.current ? { alignment: { verdict: row.data.verdict, cited: !!row.data.line } } : {}), outside };
}

/** The line an item's alignment says it goes against, while that alignment stands. */
export async function citedOn(db: Db, itemId: string): Promise<CitedLine | undefined> {
  const row = await newestEvent<{ data: Aligned; current: boolean }>(db, 'aligned', itemId);
  return row?.current && row.data.verdict === 'against' ? row.data.line : undefined;
}
