/**
 * What the gate reads of an item's alignment (VAN-3148, VAN-3151): the
 * newest one written on it, while the item still reads as it did when it
 * was weighed, and whether its asker is outside its space's team. It reads
 * events and rosters alone, so the ground a move stands on can carry it.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { askerStanding } from '../filers.ts';
import type { Aligned, CitedLine, Verdict } from './align-shape.ts';
import type { ItemState } from './state.ts';

/** The newest alignment on an item, with who wrote it and whether a new title or body came after it. */
export const NEWEST = `select e.data, e.actor_id, e.agent_id, e.at,
    not exists (select 1 from item_events c where c.item_id = e.item_id and c.position > e.position and c.type in ('changed', 'mirrored') and (c.data ? 'bodyId' or c.data ? 'title')) as current
  from item_events e where e.item_id = $1 and e.type = 'aligned' order by e.position desc limit 1`;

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

/** How an item not yet started weighs: only an ask to accept and a plan to approve are weighed, so started work reads as inside and unweighed. */
export async function weighedOf(db: Db, item: Pick<ItemState, 'id' | 'class' | 'askerId' | 'workspaceId' | 'links'>): Promise<Weighed> {
  if (item.class !== 'not-started') return { outside: false };
  const [row, outside] = await Promise.all([maybe<{ data: Aligned; current: boolean }>(db, NEWEST, [item.id]), askedOutside(db, item)]);
  return { ...(row?.current ? { alignment: { verdict: row.data.verdict, cited: !!row.data.line } } : {}), outside };
}

/** The line an item's alignment says it goes against, while that alignment stands. */
export async function citedOn(db: Db, itemId: string): Promise<CitedLine | undefined> {
  const row = await maybe<{ data: Aligned; current: boolean }>(db, NEWEST, [itemId]);
  return row?.current && row.data.verdict === 'against' ? row.data.line : undefined;
}
