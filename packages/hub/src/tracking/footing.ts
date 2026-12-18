/**
 * What an approved item rests on (VAN-3111). The move that approves an
 * item keeps its footing on the event: each item above it and each open
 * item it waits on (VAN-3204), by the body it had; each record it and that chain link, by what the record decided;
 * each box it adds, changes, or retires, by what the box said; and the
 * edition of the standard that binds it. Code shipped under a pinned box
 * is read beside it (shipped.ts), and a verdict names the releases it judged. The fold keeps the newest, and a
 * verdict that the item still holds moves the versions it judged forward.
 * Pure: the reads that fill a pin and judge it live in footing-read.ts.
 */
import { badRequest } from '../http.ts';

/** One thing a pin names, by id, and the version it had. */
export interface Pinned {
  readonly id: string;
  /** An item's body, a record's substance, a box's hash; null when it had none. */
  readonly v: string | null;
}

/** The edition of the standard that bound the item's scope. */
export interface PinnedStandard {
  readonly scope: string;
  readonly v: number;
}

/** What an approval pins: the climb, with versions. */
export interface Pin {
  readonly items: readonly Pinned[];
  readonly records: readonly Pinned[];
  readonly boxes: readonly Pinned[];
  readonly standard: PinnedStandard | null;
}

/** A pin as the item keeps it: when it was pinned, and each version as last judged. */
export interface Footing extends Pin {
  readonly at: string;
  /** The releases that shipped code under its boxes since, judged to leave it holding, as `host/owner/name@tag`. */
  readonly shipped?: readonly string[];
}

/** What a verdict judged: the versions it says the item still holds on. A record it names that the pin did not joins the pin. */
export interface Judged {
  readonly items?: readonly Pinned[];
  readonly records?: readonly Pinned[];
  readonly boxes?: readonly Pinned[];
  readonly standard?: PinnedStandard;
  readonly shipped?: readonly string[];
}

/** A writer's mark on an item their change would make stale: it still holds, or it goes back to be shaped. */
export const MARKS = ['holds', 'reshape'] as const;
export type Mark = (typeof MARKS)[number];
/** The writer's mark for each item, by key. */
export type Marks = Readonly<Record<string, Mark>>;

/** The `touches:` header of a text write, as marks by key. */
export function marksOf(value: unknown): Marks | undefined {
  if (value === undefined || value === null) return undefined;
  const ok = typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((m) => (MARKS as readonly unknown[]).includes(m));
  if (!ok) throw badRequest('touches marks each approved item the change would make stale, by key: touches: { SW-12: holds, SW-14: reshape }. holds keeps its approval; reshape sends it back to be shaped');
  return Object.fromEntries(Object.entries(value as Record<string, Mark>).map(([k, m]) => [k.toUpperCase(), m]));
}

/** Whether a pin names nothing at all. */
export const emptyPin = (p: Pin): boolean => !p.items.length && !p.records.length && !p.boxes.length && !p.standard;

function merged(was: readonly Pinned[], judged: readonly Pinned[] | undefined): readonly Pinned[] {
  if (!judged?.length) return was;
  const next = new Map(was.map((x) => [x.id, x.v]));
  for (const j of judged) next.set(j.id, j.v);
  return [...next].map(([id, v]) => ({ id, v }));
}

/** The footing after a verdict: each thing it judged at the version it judged. */
export function rechecked(f: Footing, j: Judged): Footing {
  const shipped = [...new Set([...(f.shipped ?? []), ...(j.shipped ?? [])])];
  return { at: f.at, items: merged(f.items, j.items), records: merged(f.records, j.records), boxes: merged(f.boxes, j.boxes), standard: j.standard ?? f.standard, ...(shipped.length ? { shipped } : {}) };
}
