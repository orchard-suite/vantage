/**
 * Your day's axis and where each mark sits on it. The axis is elastic: the
 * hours of the working day each take the room they earn, so an hour that
 * held something or holds now is wide, an hour still to come is a little
 * narrower unless a meeting holds it, so the meeting keeps the room it is
 * drawn in, and a past hour with nothing in it folds to a sliver. The hours
 * before and after work fold into one cap each until the person opens
 * them. The working day is the person's working hours, widened to the
 * hour of anything they did outside them, and to now.
 *
 * Marks on a lane never cover each other: spans take the first row free
 * by their drawn width, and points of one kind stack in a column or step
 * aside. Pure: no clock, no page.
 */
import type { Activity } from '../../../hub/src/day/activity.ts';
import { DAY_MIN, WORK_FROM, WORK_TO } from './day-plot.ts';

export type SegKind = 'cap' | 'fold' | 'full' | 'future';
/** One stretch of the axis: a cap before or after work, or one hour of it. */
export interface Seg {
  readonly from: number;
  readonly to: number;
  readonly x: number;
  readonly w: number;
  readonly kind: SegKind;
  /** A cap: which side of the working day it folds. */
  readonly side?: 'before' | 'after';
}

/** How wide each kind of stretch is drawn, in pixels. */
export interface Widths {
  readonly full: number;
  readonly future: number;
  readonly fold: number;
  readonly cap: number;
}

export interface AxisInput {
  /** The minutes something happened at, and the spans that ran. */
  readonly points: readonly number[];
  readonly spans: readonly (readonly [number, number])[];
  /** The minutes of what the person did themselves: a meeting, a call, a sent mail, a close. They widen the working day. */
  readonly own: readonly number[];
  readonly now?: number;
  readonly widths: Widths;
  /** Caps the person opened into their hours. */
  readonly open?: { readonly before?: boolean; readonly after?: boolean };
}

export interface Axis {
  readonly segs: readonly Seg[];
  readonly width: number;
  /** The working day's first and last minute. */
  readonly from: number;
  readonly to: number;
  /** Where a minute of the day sits, in pixels. */
  readonly x: (m: number) => number;
}

const hourDown = (m: number): number => Math.floor(m / 60) * 60;
const hourUp = (m: number): number => Math.ceil(m / 60) * 60;

/** The working day: the working hours, widened to the hour of what the person did and of now. */
export function workOf(own: readonly number[], now: number | undefined): { from: number; to: number } {
  const ends = [...own, ...(now !== undefined ? [now] : [])];
  const from = Math.max(0, Math.min(WORK_FROM, ...ends.map(hourDown)));
  const to = Math.min(DAY_MIN, Math.max(WORK_TO, ...ends.map((m) => hourUp(m + 1))));
  return { from, to };
}

export function axisOf(i: AxisInput): Axis {
  const { from, to } = workOf(i.own, i.now);
  const nowH = i.now === undefined ? undefined : hourDown(i.now);
  const busy = (h: number): boolean => i.points.some((m) => m >= h && m < h + 60) || i.spans.some(([a, b]) => a < h + 60 && b > h);
  const hour = (h: number): SegKind => (nowH === undefined ? (busy(h) ? 'full' : 'fold') : h > nowH ? (busy(h) ? 'full' : 'future') : h === nowH || busy(h) ? 'full' : 'fold');
  const out: Omit<Seg, 'x' | 'w'>[] = [];
  const hours = (a: number, b: number): void => {
    for (let h = a; h < b; h += 60) out.push({ from: h, to: h + 60, kind: hour(h) });
  };
  if (from > 0) {
    if (i.open?.before) hours(0, from);
    else out.push({ from: 0, to: from, kind: 'cap', side: 'before' });
  }
  hours(from, to);
  if (to < DAY_MIN) {
    if (i.open?.after) hours(to, DAY_MIN);
    else out.push({ from: to, to: DAY_MIN, kind: 'cap', side: 'after' });
  }
  let x = 0;
  const segs = out.map((s): Seg => {
    const w = i.widths[s.kind];
    const seg = { ...s, x, w };
    x += w;
    return seg;
  });
  const width = x;
  const at = (m: number): number => {
    const c = Math.max(0, Math.min(DAY_MIN, m));
    const s = segs.find((g) => c >= g.from && c < g.to) ?? segs.at(-1)!;
    return s.x + ((Math.min(c, s.to) - s.from) / (s.to - s.from)) * s.w;
  };
  return { segs, width, from, to, x: at };
}

/** Each span in the first row whose last span ends `gap` pixels before it starts; overlapping ones stack. */
export function rowsByPixels(spans: readonly { readonly l: number; readonly r: number }[], gap = 4): { rows: number[]; count: number } {
  const ends: number[] = [];
  const rows = spans.map((s) => {
    let k = ends.findIndex((e) => e <= s.l - gap);
    if (k < 0) k = ends.push(0) - 1;
    ends[k] = s.r;
    return k;
  });
  return { rows, count: ends.length };
}

/**
 * Spreads marks at least `room` apart, each at its place or after the one before it. With `until` (now on today), the
 * run that would pass it is drawn back to end there, so nothing that happened is drawn in what has not.
 */
export function dodge(xs: readonly number[], room: number, until?: number): number[] {
  let last = -Infinity;
  const out = xs.map((x) => {
    const at = Math.max(x, last + room);
    last = at;
    return at;
  });
  if (until === undefined) return out;
  let next = Infinity;
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i]! <= until && out[i]! <= next - room) break;
    out[i] = Math.min(out[i]!, until, next - room);
    next = out[i]!;
  }
  return out;
}

/** Mail in columns of `room` pixels: each mail at its place, stacked on the ones before it in its column. */
export interface Stacked {
  readonly a: Activity;
  readonly x: number;
  /** Its place in its column, 0 nearest the line. */
  readonly n: number;
  /** The column's key, which the column's count and its list open by. */
  readonly col: number;
}

export function columnsOf(mail: readonly { readonly a: Activity; readonly x: number }[], room: number): { marks: Stacked[]; columns: Map<number, Activity[]> } {
  const columns = new Map<number, Activity[]>();
  const marks = [...mail]
    .sort((p, q) => p.x - q.x)
    .map(({ a, x }) => {
      const col = Math.round(x / room);
      const list = columns.get(col) ?? [];
      list.push(a);
      columns.set(col, list);
      return { a, x: col * room, n: list.length - 1, col };
    });
  return { marks, columns };
}
