/**
 * A kind as its difference from its base (VAN-3179 point 3): the stages it
 * adds, renames, or leaves out, the moves it narrows, and the fields it
 * adds. How far it moved is the count of those. A kind that follows its
 * base's lifecycle differs only by its fields.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isShipped, shippedDef, type KindDef } from '../tracking/kinds.ts';
import { drawnMoves } from '../tracking/proof-shows.ts';

export interface KindDiff {
  readonly added: readonly { readonly id: string; readonly text: string }[];
  readonly renamed: readonly { readonly id: string; readonly from: string; readonly to: string }[];
  readonly left: readonly { readonly id: string; readonly text: string }[];
  /** A move of the base that the kind draws for fewer people, or not at all between states it keeps. */
  readonly narrowed: readonly { readonly from: string; readonly to: string; readonly base: readonly string[]; readonly now: readonly string[] }[];
  readonly fields: readonly string[];
}

export function kindDiff(base: Pick<KindDef, 'states' | 'moves' | 'drawn' | 'labels'>, def: Pick<KindDef, 'states' | 'moves' | 'drawn' | 'labels'>): KindDiff {
  // Compared as each is drawn: whether a kind's proof moves or shows is a setting beside its lifecycle, never a move narrowed (VAN-3170).
  const theirs = new Map(base.states.map((s) => [s.id, s]));
  const ours = new Map(def.states.map((s) => [s.id, s]));
  const narrowed: KindDiff['narrowed'][number][] = [];
  for (const b of drawnMoves(base)) {
    if (b.free || !ours.has(b.from) || !ours.has(b.to)) continue;
    const m = drawnMoves(def).find((x) => x.from === b.from && x.to === b.to);
    // A free move is for anyone who writes the space: it narrows nothing.
    if (m?.free) continue;
    const was = b.who ?? [];
    const now = m?.who ?? [];
    if (!m || was.some((w) => !now.includes(w))) narrowed.push({ from: b.from, to: b.to, base: was, now: m ? now : [] });
  }
  return {
    added: def.states.filter((s) => !theirs.has(s.id)).map((s) => ({ id: s.id, text: s.text })),
    renamed: def.states.flatMap((s) => {
      const b = theirs.get(s.id);
      return b && b.text !== s.text ? [{ id: s.id, from: b.text, to: s.text }] : [];
    }),
    // The base's shelf is no stage of the work: a kind that leaves it out loses no step (VAN-3180).
    left: base.states.filter((s) => !ours.has(s.id) && !s.aside).map((s) => ({ id: s.id, text: s.text })),
    narrowed,
    fields: def.labels.filter((l) => !base.labels.some((b) => b.name === l.name)).map((l) => l.name),
  };
}

/** How far a kind moved from its base: one for each stage added, renamed, or left out, each move narrowed, and each field added. */
export function distance(d: KindDiff): number {
  return d.added.length + d.renamed.length + d.left.length + d.narrowed.length + d.fields.length;
}

/**
 * A difference as a person reads it, stages by their names: what it adds,
 * renames, and leaves out, each move it narrows, the moves it does not
 * draw, and the fields it adds. Empty when it has none.
 */
export function diffLines(d: KindDiff, stageText: (id: string) => string = (id) => id): string[] {
  const narrowed = d.narrowed.filter((m) => m.now.length);
  const dropped = d.narrowed.filter((m) => !m.now.length);
  const move = (m: KindDiff['narrowed'][number]): string => `${stageText(m.from)} to ${stageText(m.to)}`;
  return [
    d.added.length ? `adds ${d.added.map((s) => s.text).join(', ')}` : '',
    d.renamed.length ? `renames ${d.renamed.map((r) => `${r.from} to ${r.to}`).join(', ')}` : '',
    d.left.length ? `leaves out ${d.left.map((s) => s.text).join(', ')}` : '',
    ...narrowed.map((m) => `lets only ${m.now.join(' or ')} move ${move(m)}, where the base lets ${m.base.join(' or ')}`),
    dropped.length ? `draws no move ${dropped.map(move).join(', ')}` : '',
    d.fields.length ? `adds field${d.fields.length === 1 ? '' : 's'} ${d.fields.join(', ')}` : '',
  ].filter(Boolean);
}

/** Each stage's name, by its id, as the kind or its base draws it. */
export function stageNames(...defs: readonly Pick<KindDef, 'states'>[]): (id: string) => string {
  const names = new Map(defs.flatMap((d) => d.states.map((s) => [s.id, s.text] as const)).reverse());
  return (id) => names.get(id) ?? id;
}

/** A difference in words: each change against the base, or undefined when it has none. */
export function diffWords(d: KindDiff, stageText?: (id: string) => string): string | undefined {
  const lines = diffLines(d, stageText);
  return lines.length ? lines.join('; ') : undefined;
}

/** The base a kind builds on, as the hub enforces it: another kind by its id, or a shipped kind; undefined for a kind on no base. */
export async function baseOf(db: Db, def: Pick<KindDef, 'base' | 'baseId'>): Promise<KindDef | undefined> {
  if (def.baseId) return (await maybe<{ definition: KindDef }>(db, 'select definition from item_kinds where id = $1', [def.baseId]))?.definition;
  return def.base !== undefined && isShipped(def.base) ? shippedDef(def.base) : undefined;
}
