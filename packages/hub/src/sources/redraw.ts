/**
 * Which documents a run of a source draws again (VAN-3123 point 7): only
 * those whose read of the source moved. A box draws from the entity it
 * binds, the children drift lists under it, and whether the entity is
 * fresh or stale; an `observe` block draws every entity and relation of its
 * source; open items may land on any box; and a deck's data set reads its
 * source again on every draw. A run that moved nothing a document reads
 * leaves its picture as it is. Many runs before a draw are one draw: the
 * draw queue keeps one waiting draw for each document.
 */
import { freshnessOf, type ObservedChanges, type ObservedModel } from '@vantage/connectors';
import type { BindDetail } from '../documents/model.ts';

/** What one run of a source moved. */
export interface Moved {
  /** Anything at all: an `observe` block draws every entity and relation of the source. */
  readonly any: boolean;
  /** Open items moved: they may land on any bound box. */
  readonly items: boolean;
  /** The bound keys whose box draws differently now. */
  readonly keys: ReadonlySet<string>;
}

/**
 * The keys a run moved: an entity that appeared, went, came back, or changed
 * a fact or a field; the entity that holds one that appeared, went, or came
 * back, whose box lists it as drift; and an entity that turned fresh or stale.
 */
export function movedBy(slug: string, before: ObservedModel, after: ObservedModel, changes: ObservedChanges, now: Date, thresholdDays: number): Moved {
  const keys = new Set<string>([...changes.appeared, ...changes.vanished, ...changes.returned, ...changes.facts.map((f) => f.key), ...changes.fields.map((f) => f.key)]);
  for (const key of [...changes.appeared, ...changes.vanished, ...changes.returned]) {
    const e = after.entities[key] ?? before.entities[key];
    if (e?.parent !== undefined) keys.add(`${e.source}:${e.parent}`);
  }
  for (const [key, e] of Object.entries(after.entities)) {
    const was = before.entities[key];
    if (e.source === slug && was && freshnessOf(was, now, thresholdDays) !== freshnessOf(e, now, thresholdDays)) keys.add(key);
  }
  const items = changes.items.opened.length + changes.items.closed.length > 0;
  const relations = changes.relations.appeared.length + changes.relations.vanished.length + changes.relations.returned.length > 0;
  return { any: keys.size > 0 || items || relations, items, keys };
}

/** Whether a document draws again after a run of this source moved this. */
export function redraws(detail: BindDetail | null, slug: string, moved: Moved): boolean {
  if (detail?.decks.includes(slug)) return true;
  if (!moved.any) return false;
  if (!detail || moved.items || detail.observes.includes(slug)) return true;
  return detail.keys.some((k) => moved.keys.has(k));
}
