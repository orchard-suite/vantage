/**
 * Where an item came from, when a tracker's mirror made it (VAN-3076): the
 * tracker, its key there, and its link. While the mirror is live the item
 * is read-only in Vantage and changed only in the tracker.
 */
import { maybe, type Db } from '../db/db.ts';
import type { ItemState } from './state.ts';

export interface ItemSource {
  readonly tracker: string;
  readonly ticket: string;
  readonly url: string;
  /** Its workspace mirrors the tracker now. */
  readonly live: boolean;
}

/** An item's source, from the provenance its first event keeps; none for an item Vantage made. */
export async function mirroredSource(db: Db, item: Pick<ItemState, 'id' | 'ref' | 'workspaceId'>): Promise<ItemSource | undefined> {
  if (!item.ref) return undefined;
  const row = await maybe<{ tracker: string | null; ticket: string | null; url: string | null; live: boolean }>(db, "select e.data -> 'imported' ->> 'tracker' as tracker, e.data -> 'imported' ->> 'ticket' as ticket, e.data -> 'imported' ->> 'url' as url, exists (select 1 from workspace_mirrors m where m.workspace_id = $2 and m.live) as live from item_events e where e.item_id = $1 and e.type = 'created'", [item.id, item.workspaceId]);
  return row?.tracker && row.ticket && row.url && /^https?:\/\//.test(row.url) ? { tracker: row.tracker, ticket: row.ticket, url: row.url, live: row.live } : undefined;
}
