/**
 * When an item was last active, apart from when the hub last wrote it: for
 * an item a tracker brought, the tracker's own last change, so a mirror or
 * an import that reads a ticket again moves nothing; for any other item,
 * its last event.
 */
import type { Imported, ItemEvent, ItemState } from './state.ts';

/** A new item's tracker time and last activity: a ticket a tracker brought is as active as the tracker last changed it. */
export function broughtAt(imported: Imported | undefined, at: string): Pick<ItemState, 'trackedAt' | 'activeAt'> {
  if (!imported) return { trackedAt: null, activeAt: at };
  const tracked = imported.updated ?? imported.opened;
  return { trackedAt: tracked, activeAt: tracked };
}

/** The events by which the hub moves an item between types, spaces, and keys. */
const MOVES: ReadonlySet<ItemEvent['data']['type']> = new Set(['renumbered', 'rekinded', 'relabeled', 'scoped', 'placed']);

/**
 * An item's tracker time and last activity after an event. The tracker's own
 * time, when a mirror's read names it, is the item's activity; any other write
 * of a tracker's mirror or import (a note, a file, a fill, a history entry) is
 * the hub copying the ticket, never activity of its own. Anyone else's event is
 * activity at its time. An item that first learns its tracker's time was only
 * ever written by its mirror, so the time is its whole activity.
 */
export function lastActive(before: ItemState, e: ItemEvent): Pick<ItemState, 'trackedAt' | 'activeAt'> {
  const tracked = e.data.type === 'mirrored' ? e.data.tracked : undefined;
  if (tracked) return { trackedAt: tracked, activeAt: before.trackedAt === null || Date.parse(before.activeAt) < Date.parse(tracked) ? tracked : before.activeAt };
  if ((e.by === 'app' || e.by === 'import') && before.trackedAt !== null) return { trackedAt: before.trackedAt, activeAt: before.activeAt };
  // The hub giving it a new key, a new home, or a plainer title is no work on it (VAN-3209).
  const retitled = e.data.type === 'changed' && e.data.title !== undefined && Object.keys(e.data).length === 2;
  if (e.by === 'system' && (retitled || MOVES.has(e.data.type))) return { trackedAt: before.trackedAt, activeAt: before.activeAt };
  // The watch an asker starts with is part of the filing (VAN-3155), whenever it is laid on.
  if (e.data.type === 'watched' && e.data.asked) return { trackedAt: before.trackedAt, activeAt: before.activeAt };
  return { trackedAt: before.trackedAt, activeAt: e.at };
}
