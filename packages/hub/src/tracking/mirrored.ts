/**
 * Where an item came from, when a tracker's mirror made it (VAN-3076): the
 * tracker, its key there, and its link. While the mirror is live the item
 * is read-only in Vantage and changed only in the tracker.
 */
import { maybe, type Db } from '../db/db.ts';
import { lockText, workspaceLock, type LockedWorkspace } from '../authz.ts';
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

/** The workspaces among those named that mirror a tracker now: their items are changed only in the tracker. */
export async function liveMirrors(db: Db, workspaceIds: readonly string[]): Promise<Set<string>> {
  if (!workspaceIds.length) return new Set();
  const rows = await db.query<{ id: string }>('select distinct workspace_id as id from workspace_mirrors where live and workspace_id = any($1::text[])', [[...new Set(workspaceIds)]]);
  return new Set(rows.map((r) => r.id));
}

const TRACKER: Readonly<Record<string, string>> = { jira: 'Jira', youtrack: 'YouTrack', confluence: 'Confluence' };

/** A tracker's name as people say it. */
export const trackerName = (tracker: string): string => TRACKER[tracker] ?? tracker;

/** What a mirror reads: a wiki's pages, or a tracker's tickets. */
export const isWiki = (tracker: string): boolean => tracker === 'confluence';

/** The fields every answer about a mirrored item carries while its workspace mirrors (VAN-3076). */
export interface MirrorFields {
  /** The system and its key: `jira PROJ-123`. */
  readonly source: string;
  readonly readOnly: true;
  /** The source system's own link to change it. */
  readonly editAt: string;
}

/** The three fields, while the item's workspace mirrors; none after cutover or for an item Vantage made. */
export const mirrorFields = (s: ItemSource | undefined): MirrorFields | undefined => (s?.live ? { source: `${s.tracker} ${s.ticket}`, readOnly: true, editAt: s.url } : undefined);

/** The line a mirrored item's indexed text starts with, for a search assistant to repeat. */
export const mirrorNotice = (s: ItemSource): string => `Mirrored from ${trackerName(s.tracker)}, ${s.ticket}. Read-only in Vantage. Change it in ${trackerName(s.tracker)}: ${s.url}`;

/** Why a write to a mirrored item is refused, naming the item and where to change it. */
export const mirrorRefusal = (key: string, s: ItemSource): string => `${key} is mirrored from ${trackerName(s.tracker)}, ${s.ticket}, and is read-only in Vantage. Change it in ${trackerName(s.tracker)}: ${s.url}`;

/** Why an item in a locked workspace takes no write: a mirrored item names itself and its edit link; any other, its workspace's lock. */
export async function lockedItemText(db: Db, ws: LockedWorkspace, item: Pick<ItemState, 'id' | 'key' | 'ref' | 'workspaceId'>): Promise<string> {
  const s = workspaceLock(ws) === 'mirror' ? await mirroredSource(db, item) : undefined;
  return s ? mirrorRefusal(item.key, s) : lockText(db, ws);
}
