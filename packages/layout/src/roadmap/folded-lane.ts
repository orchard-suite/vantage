/**
 * One agent's work on one item, folded (VAN-5106): each stretch it worked
 * is as wide as it was long, and each wait between two of them keeps one
 * fixed width that says how long it was, so a night of waiting never
 * squeezes the work to a sliver. A bar stands for the steps of a few
 * minutes, a darker part for a long stretch, stripes for a wait on a
 * person, and a thin line for a wait on other work. Where there is not
 * room for every wait, the waits narrow first, then the oldest stretches
 * are left out; the words beside the lane count all of them.
 */
import { RULES } from '../style.ts';
import { HOUR, minutesText } from './run-lane.ts';

/** What an idle agent waits on: the reader, another person, other work, a job it started or was given, or nothing it said. */
export type PauseOn = 'you' | 'person' | 'work' | 'job' | 'rest';

/** The time between two stretches, or from the last one to now. */
export interface Pause {
  readonly from: string;
  /** Absent while it still waits. */
  readonly to?: string;
  readonly on: PauseOn;
}

/** One stretch an agent worked. */
export interface Stretch {
  readonly from: string;
  /** Absent while it works. */
  readonly to?: string;
  /** Its steps, a count for each few minutes from its start (`RULES.roadmap.foldedLane.bucket`). */
  readonly steps: readonly number[];
  /** Since when it has been a long stretch. */
  readonly long?: string;
  /** How often it stopped part way and the hub started it again. */
  readonly restarts?: number;
  /** The wait after it. */
  readonly then?: Pause;
}

export interface FoldedStretch {
  readonly left: number;
  readonly width: number;
  /** It is at work now. */
  readonly now: boolean;
  /** Where its long part begins, from its own left edge. */
  readonly long?: number;
  readonly bars: readonly { readonly x: number; readonly h: number }[];
}
export interface FoldedPause {
  readonly left: number;
  readonly width: number;
  /** A person holds it: striped. Else a thin line. */
  readonly person: boolean;
  /** How long it was, where it fits. */
  readonly text?: string;
}
export interface FoldedLane {
  readonly stretches: readonly FoldedStretch[];
  readonly pauses: readonly FoldedPause[];
  /** When each stretch began, where it fits; the last may end at the right edge. */
  readonly axis: readonly { readonly left: number; readonly text: string; readonly end?: true }[];
}

const MINUTE = 60_000;
const minutes = (from: string, to: string | undefined, now: number): number => Math.max(0, ((to ? Date.parse(to) : now) - Date.parse(from)) / MINUTE);

/** How long a stretch ran, in minutes. */
export const stretchMinutes = (s: Stretch, now: number): number => minutes(s.from, s.to, now);
/** How long a pause was, in minutes. */
export const pauseMinutes = (p: Pause, now: number): number => minutes(p.from, p.to, now);

/** A wait in few letters, as its narrow mark says it: `15h 51m`, `40m`. */
export function tightText(m: number): string {
  return minutesText(m).replace(/ (?=[hm]\b)/g, '');
}

/** A length in a list or a sum: `<1 min`, `27 min`, `2h 03m`. */
export function spanText(m: number): string {
  if (Math.round(m) < 1) return '<1 min';
  return Math.round(m) < HOUR ? `${Math.round(m)} min` : tightText(m);
}

const wide = (text: string): number => text.length * RULES.roadmap.foldedLane.char;

/** Shares `room` among the stretches by their length, none under the least width. */
function widths(lengths: readonly number[], room: number, least: number): number[] {
  const small = new Set<number>();
  for (;;) {
    const rest = lengths.reduce((n, m, i) => (small.has(i) ? n : n + m), 0);
    const left = Math.max(0, room - small.size * least);
    const k = rest ? left / rest : 0;
    const next = lengths.findIndex((m, i) => !small.has(i) && m * k < least);
    if (next < 0 || small.size + 1 >= lengths.length) return lengths.map((m, i) => (small.has(i) ? least : Math.max(least, m * k)));
    small.add(next);
  }
}

/** A stretch's bars: its steps, those too close to draw apart as one. */
function barsOf(steps: readonly number[], length: number, width: number, top: number): { x: number; h: number }[] {
  const k = RULES.roadmap.foldedLane;
  const n = Math.max(1, Math.ceil(length / k.bucket), steps.length);
  const each = Math.max(1, Math.ceil((k.bar + k.air) / (width / n)));
  const many = Math.ceil(n / each);
  const out: { x: number; h: number }[] = [];
  for (let i = 0; i < many; i++) {
    const held = steps.slice(i * each, (i + 1) * each);
    const most = held.length ? held.reduce((a, b) => a + b, 0) / each : 0;
    if (most > 0) out.push({ x: ((i + 0.5) * width) / many - k.bar / 3, h: Math.min(k.tall, Math.max(2, Math.sqrt(most / top) * k.tall)) });
  }
  return out;
}

/** Lays one agent's stretches across `width`. `gap` is how wide a wait is, `when` the words for a stretch's start. */
export function foldedLane(all: readonly Stretch[], o: { readonly width: number; readonly gap: number; readonly now: number; readonly when?: (at: string) => string }): FoldedLane {
  const k = RULES.roadmap.foldedLane;
  const rooms = [o.gap, ...k.gaps.filter((g) => g < o.gap)];
  let kept = all;
  let gap = o.gap;
  let room = o.width;
  // The waits narrow first, then the oldest stretches are left out.
  fit: for (;;) {
    const inner = kept.slice(0, -1).filter((s) => s.then).length;
    const last = kept.at(-1)?.then ? 1 : 0;
    for (const g of rooms) {
      gap = g;
      room = o.width - inner * (g + 2 * k.pad) - last * (g + k.pad) - (kept.length - 1 - inner) * k.pad;
      if (room >= o.width * k.share && room >= kept.length * k.min) break fit;
    }
    if (kept.length <= 1) break;
    kept = kept.slice(1);
  }
  const lengths = kept.map((s) => stretchMinutes(s, o.now));
  const wides = widths(lengths, Math.max(room, k.min), k.min);
  const top = Math.max(k.busy, ...kept.flatMap((s) => s.steps));
  const stretches: FoldedStretch[] = [];
  const pauses: FoldedPause[] = [];
  let x = 0;
  kept.forEach((s, i) => {
    const width = wides[i]!;
    const long = s.long ? Math.min(width, (minutes(s.from, s.long, o.now) / Math.max(lengths[i]!, 1 / 60)) * width) : undefined;
    stretches.push({ left: x, width, now: !s.to, bars: barsOf(s.steps, lengths[i]!, width, top), ...(long !== undefined && long < width ? { long } : {}) });
    x += width + (s.then || i < kept.length - 1 ? k.pad : 0);
    if (!s.then) return;
    const m = pauseMinutes(s.then, o.now);
    const text = [tightText(m), m >= HOUR ? `${Math.round(m / HOUR)}h` : ''].find((t) => t && wide(t) + 2 * k.pad <= gap);
    pauses.push({ left: x, width: gap, person: s.then.on === 'you' || s.then.on === 'person', ...(text ? { text } : {}) });
    x += gap + k.pad;
  });
  return { stretches, pauses, axis: o.when ? axisOf(kept, stretches, o.width, o.when) : [] };
}

/** The start of each stretch under it: the newest first, then each older one that stands clear of the next. */
function axisOf(kept: readonly Stretch[], placed: readonly FoldedStretch[], width: number, when: (at: string) => string): FoldedLane['axis'] {
  const out: { left: number; text: string; end?: true }[] = [];
  let free = width;
  for (let i = kept.length - 1; i >= 0; i--) {
    const text = when(kept[i]!.from);
    const end = i === kept.length - 1 && i > 0 && (placed[i]!.now || placed[i]!.left + wide(text) > width);
    const left = end ? width - wide(text) : placed[i]!.left;
    if (left < 0 || left + wide(text) > free) continue;
    out.unshift({ left: placed[i]!.left, text, ...(end ? { end } : {}) });
    free = left - RULES.roadmap.foldedLane.char;
  }
  return out;
}
