/**
 * What a text says now beside what it said, as a person reads it
 * (VAN-3111): the sentences that changed, each beside the one it was, with
 * the words only one side says marked. Pure: footing-changes.ts reads the
 * two texts.
 */
import { diffArrays } from 'diff';
import { plainText } from '../decisions/lead.ts';
import { unlinked } from '../desk/summary-story.ts';

/** A run of words, and whether only its side says it. */
export interface Phrase {
  readonly t: string;
  readonly own?: true;
}

/** One sentence that changed: what it was, what it is, or both. */
export interface Swap {
  readonly was?: readonly Phrase[];
  readonly now?: readonly Phrase[];
}

/** A text by the name of the part it is of, as a sentence names it: "the decision". */
export type Part = readonly [part: string, text: string];

/** What changed between two texts: the first sentences, how many more, and the places they are in. */
export interface Swapped {
  readonly swaps: readonly Swap[];
  readonly more: number;
  readonly places: readonly string[];
}

/** The most sentences one change shows; the thing itself has the rest. */
export const SWAPS_MAX = 3;
/** Fewer words than this in common between two that differ are part of the difference, so a rewrite reads as one phrase and not as confetti. */
const JOINS = 3;
/** How much two sentences share, of the longer, to be one sentence reworded rather than one dropped and one added. */
const ALIKE = 0.35;

const bare = (w: string): string => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const wordsOf = (s: string): string[] => s.split(/\s+/).filter(Boolean);

/** A sentence whole, with nothing in it marked. */
export const whole = (t: string): readonly Phrase[] => [{ t }];

/** Two sentences beside each other, each with the words only it says marked. */
export function swapOf(was: string, now: string): Required<Swap> {
  const a = wordsOf(was);
  const b = wordsOf(now);
  const runs: { a: string[]; b: string[]; same: boolean }[] = [];
  let i = 0;
  let j = 0;
  for (const c of diffArrays(a, b, { comparator: (x, y) => (bare(x) || x) === (bare(y) || y) })) {
    const n = c.value.length;
    const same = !c.added && !c.removed;
    const run = { a: c.added ? [] : a.slice(i, (i += n)), b: c.removed ? [] : b.slice(j, (j += n)), same };
    const last = runs.at(-1);
    if (last && !last.same && !same) {
      last.a.push(...run.a);
      last.b.push(...run.b);
    } else runs.push(run);
  }
  const joined: typeof runs = [];
  runs.forEach((r, k) => {
    const differs = !r.same || (k > 0 && k < runs.length - 1 && r.b.length < JOINS);
    const last = joined.at(-1);
    if (last && last.same === !differs) {
      last.a.push(...r.a);
      last.b.push(...r.b);
    } else joined.push({ a: [...r.a], b: [...r.b], same: !differs });
  });
  const side = (of: 'a' | 'b'): Phrase[] => joined.flatMap((r) => (r[of].length ? [{ t: r[of].join(' '), ...(r.same ? {} : { own: true as const }) }] : []));
  return { was: side('a'), now: side('b') };
}

interface Sentence {
  readonly t: string;
  readonly place: string;
}

const ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+/;

/** The sentences of a text, as plain words, each with the place a reader finds it: its numbered point, or the part. */
function sentencesOf([part, text]: Part): Sentence[] {
  const blocks: { lines: string[]; point?: string }[] = [];
  let point: string | undefined;
  let fresh = true;
  for (const line of text.split('\n')) {
    if (!line.trim() || /^\s*(```|:?-{3,}|\|[\s:|-]+\|?$)/.test(line)) {
      fresh = true;
      continue;
    }
    const item = ITEM.exec(line);
    // A numbered point holds what is indented under it; a line back at the margin leaves it.
    if (item && !/^\s/.test(line)) point = item[1];
    else if (fresh && !/^\s/.test(line)) point = undefined;
    if (fresh || item || /^\s*(#{1,6}\s|\|)/.test(line)) blocks.push({ lines: [line], ...(point ? { point } : {}) });
    else blocks.at(-1)!.lines.push(line.trim());
    fresh = /^\s*(#{1,6}\s|\|)/.test(line);
  }
  return blocks.flatMap((b) => {
    const words = plainText(unlinked(b.lines.join(' '))).replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, ', ');
    return words.split(/(?<=[.!?]["”)]?)\s+(?=["“(]?[A-Z0-9])/).filter(Boolean).map((t) => ({ t, place: b.point ? `point ${b.point} of ${part}` : part }));
  });
}

/** How much of the longer sentence both say. */
function alike(a: string, b: string): number {
  const x = wordsOf(a).map(bare);
  const left = new Map<string, number>();
  for (const w of x) left.set(w, (left.get(w) ?? 0) + 1);
  const y = wordsOf(b).map(bare);
  let n = 0;
  for (const w of y) {
    const k = left.get(w) ?? 0;
    if (!k) continue;
    left.set(w, k - 1);
    n++;
  }
  return n / Math.max(x.length, y.length, 1);
}

/** What changed from one version of a thing to another, part by part. A part only one version has is all its own. */
export function swapped(was: readonly Part[], now: readonly Part[]): Swapped {
  const out: { swap: Swap; place: string }[] = [];
  const parts = [...new Set([...now, ...was].map(([p]) => p))];
  for (const part of parts) {
    const of = (v: readonly Part[]): Sentence[] => sentencesOf(v.find(([p]) => p === part) ?? [part, '']);
    const gone: Sentence[] = [];
    const put = (added: readonly Sentence[]): void => {
      const left = [...added];
      for (const g of gone.splice(0)) {
        const at = left.findIndex((x) => alike(g.t, x.t) >= ALIKE);
        for (const x of at > 0 ? left.splice(0, at) : []) out.push({ swap: { now: whole(x.t) }, place: x.place });
        const mate = at < 0 ? undefined : left.shift();
        out.push(mate ? { swap: swapOf(g.t, mate.t), place: mate.place } : { swap: { was: [{ t: g.t, own: true }] }, place: g.place });
      }
      for (const x of left) out.push({ swap: { now: whole(x.t) }, place: x.place });
    };
    let fresh: Sentence[] = [];
    const a = of(was);
    const b = of(now);
    let i = 0;
    let j = 0;
    for (const c of diffArrays(a.map((s) => s.t), b.map((s) => s.t))) {
      if (c.removed) gone.push(...a.slice(i, (i += c.value.length)));
      else if (c.added) fresh.push(...b.slice(j, (j += c.value.length)));
      else {
        put(fresh);
        fresh = [];
        i += c.value.length;
        j += c.value.length;
      }
    }
    put(fresh);
  }
  const shown = out.slice(0, SWAPS_MAX);
  return { swaps: shown.map((x) => x.swap), more: out.length - shown.length, places: [...new Set(shown.map((x) => x.place))] };
}
