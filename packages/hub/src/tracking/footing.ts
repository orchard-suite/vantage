/**
 * What an approved item rests on (VAN-3111). The move that approves an
 * item keeps its footing on the event: each item above it, by the body
 * it had; each record it and that chain link, by what the record decided;
 * each box it adds, changes, or retires, by what the box said; and the
 * edition of the standard that binds it. The fold keeps the newest, and a
 * verdict that the item still holds moves the versions it judged forward.
 * Pure: the reads that fill a pin and judge it live in footing-read.ts.
 */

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
}

/** What a verdict judged: the versions it says the item still holds on. A record it names that the pin did not joins the pin. */
export interface Judged {
  readonly items?: readonly Pinned[];
  readonly records?: readonly Pinned[];
  readonly boxes?: readonly Pinned[];
  readonly standard?: PinnedStandard;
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
  return { at: f.at, items: merged(f.items, j.items), records: merged(f.records, j.records), boxes: merged(f.boxes, j.boxes), standard: j.standard ?? f.standard };
}
