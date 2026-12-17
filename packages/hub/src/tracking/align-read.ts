/**
 * What the gate reads of an item's alignment (VAN-3148, VAN-3151): the
 * newest one written on it, while the item still reads as it did when it
 * was weighed, and whether its asker is outside its space's team. It reads
 * events and rosters alone, so the ground a move stands on can carry it.
 */
import type { Db } from '../db/db.ts';
import { newestEvent } from './newest-event.ts';
import { askerStanding } from '../filers.ts';
import type { Aligned, CitedLine, Verdict } from './align-shape.ts';
import type { ItemState } from './state.ts';

export interface Weighed {
  /** The alignment that stands: its verdict, and whether one against quotes its line. */
  readonly alignment?: { readonly verdict: Verdict; readonly cited: boolean };
  /** It was asked from outside: its asker is no member of its space, or it came from an item whose asker is none of that item's, read now. */
  readonly outside: boolean;
}

/** Whether an item was asked from outside its team: by its own asker, or by the asker of an item it links came-from. */
async function askedOutside(db: Db, item: Pick<ItemState, 'askerId' | 'workspaceId' | 'links'>): Promise<boolean> {
  if (item.askerId && (await askerStanding(db, item.workspaceId, item.askerId)) !== 'member') return true;
  const sources = item.links.filter((l) => l.rel === 'came-from').map((l) => l.target);
  if (!sources.length) return false;
  const askers = await db.query<{ workspace_id: string; asker_id: string }>('select workspace_id, asker_id from items where id = any($1::text[]) and asker_id is not null', [sources]);
  for (const a of askers) if ((await askerStanding(db, a.workspace_id, a.asker_id)) !== 'member') return true;
  return false;
}

/** The types of ask that are never weighed (VAN-3155): a question wants an answer and a problem a fix, so only a change is held to the program's lines. */
const UNWEIGHED: ReadonlySet<string> = new Set(['question', 'problem']);

/** How an item not yet started weighs: only an ask to accept and a plan to approve are weighed, so started work, a question, and a problem read as inside and unweighed. */
export async function weighedOf(db: Db, item: Pick<ItemState, 'id' | 'class' | 'askerId' | 'workspaceId' | 'links' | 'labels'>): Promise<Weighed> {
  if (item.class !== 'not-started' || UNWEIGHED.has(String(item.labels['type'] ?? ''))) return { outside: false };
  const [row, outside] = await Promise.all([newestEvent<{ data: Aligned; current: boolean }>(db, 'aligned', item.id), askedOutside(db, item)]);
  return { ...(row?.current ? { alignment: { verdict: row.data.verdict, cited: !!row.data.line } } : {}), outside };
}

/** The line an item's alignment says it goes against, while that alignment stands. */
export async function citedOn(db: Db, itemId: string): Promise<CitedLine | undefined> {
  const row = await newestEvent<{ data: Aligned; current: boolean }>(db, 'aligned', itemId);
  return row?.current && row.data.verdict === 'against' ? row.data.line : undefined;
}
