/**
 * Your day's axis and where each mark sits on it. The axis is elastic and
 * fills the room it is given. The hours that held something, the hour that
 * holds now, and an hour still to come that has something planned share the
 * width; every other stretch folds to a sliver, or into the cap at its end
 * of the day. So a day opens on the hours ahead and, as it goes, the hours
 * lived take their place.
 *
 * Now splits its hour: what has gone by is drawn at the day's scale, and
 * what is left of it is a short lead. The hour after it opens as that lead
 * runs out, so the room ahead of now stays about the same. While the hours
 * lived are too few to fill the room at their widest, the nearest hours
 * ahead unfold. A stretch the person pressed open stays open, and only when
 * the hours cannot fit at their least does the day grow past its room.
 *
 * The working day is the person's working hours, widened to the hour of
 * anything they did outside them, and to now: what came in the night opens
 * no hour of it.
 *
 * Marks on a lane never cover each other: spans take the first row free
 * by their drawn width, mail stacks in a column, and pins of one kind that
 * crowd fold into one with their count. Pure: no clock, no page.
 */
import type { Activity } from '../../../hub/src/day/activity.ts';
import { DAY_MIN, WORK_FROM, WORK_TO } from './day-plot.ts';

/** A cap at the day's end, a folded sliver, an hour at the day's scale, or an hour with nothing in it yet, or that the person opened. */
export type SegKind = 'cap' | 'fold' | 'full' | 'open';
/** One stretch of the axis. */
export interface Seg {
  readonly from: number;
  readonly to: number;
  readonly x: number;
  readonly w: number;
  readonly kind: SegKind;
  /** A cap: which end of the day it folds. */
  readonly side?: 'before' | 'after';
}

/** A stretch of the day, in minutes. */
export interface Stretch {
  readonly from: number;
  readonly to: number;
}

/** How wide each kind of stretch is drawn, in pixels. */
export interface Widths {
  /** An hour that held something: the least it is drawn at, and on today the most. */
  readonly least: number;
  readonly most: number;
  /** An hour with nothing in it: the lead after now, or one opened. */
  readonly open: number;
  readonly fold: number;
  readonly cap: number;
}

export interface AxisInput {
  /** The minutes something happened at, and the spans that ran. */
  readonly points: readonly number[];
  readonly spans: readonly (readonly [number, number])[];
  /** The minutes the calendar's entries start at: one still to come opens its hour, however long it runs. */
  readonly plans?: readonly number[];
  /** The minutes of what the person did themselves: a meeting, a call, a sent mail, a close. They widen the working day. */
  readonly own: readonly number[];
  readonly now?: number;
  readonly widths: Widths;
  /** The room the axis fills, in pixels; not known before the page is laid out. */
  readonly room?: number;
  /** Folded stretches the person opened into their hours. */
  readonly open?: readonly Stretch[];
}

export interface Axis {
  readonly segs: readonly Seg[];
  readonly width: number;
  /** Where a minute of the day sits, in pixels. */
  readonly x: (m: number) => number;
}

const hourDown = (m: number): number => Math.floor(m / 60) * 60;
const hourUp = (m: number): number => Math.ceil(m / 60) * 60;

/** The working day: the working hours, widened to the hour of what the person did and of now. */
export function workOf(own: readonly number[], now: number | undefined): Stretch {
  const ends = [...own, ...(now !== undefined ? [now] : [])];
  const from = Math.max(0, Math.min(WORK_FROM, ...ends.map(hourDown)));
  const to = Math.min(DAY_MIN, Math.max(WORK_TO, ...ends.map((m) => hourUp(m + 1))));
  return { from, to };
}

/** A stretch before it has its place: its least width, its share of the day's scale, and whether it takes the room left over. */
interface Part extends Stretch {
  readonly kind: SegKind;
  readonly side?: 'before' | 'after';
  readonly w: number;
  readonly share: number;
  readonly gives: boolean;
}

export function axisOf(i: AxisInput): Axis {
  const work = workOf(i.own, i.now);
  const { widths } = i;
  const nowH = i.now === undefined ? undefined : hourDown(i.now);
  const gone = i.now === undefined ? 0 : i.now - nowH!;
  const nextH = nowH === undefined ? undefined : nowH + 60;
  const holds = (a: number, b: number): boolean => i.points.some((m) => m >= a && m < b) || i.spans.some(([p, q]) => p < b && q > a) || (i.now !== undefined && (i.plans ?? []).some((m) => m > i.now! && m >= a && m < b));
  const hours = Array.from({ length: DAY_MIN / 60 }, (_, k) => k * 60);
  const held = new Set(hours.filter((h) => h >= work.from && h < work.to && holds(h, h + 60)));
  const ahead = nowH === undefined ? [] : hours.filter((h) => h > nextH! && h < work.to && !held.has(h));
  const pressed = (h: number): boolean => (i.open ?? []).some((o) => h >= o.from && h < o.to);
  // A past day that held nothing shows its working hours as they are: there is no hour to give the room to.
  const bare = nowH === undefined && !held.size;

  /** The day's stretches with this many of the empty hours ahead unfolded, nearest first. */
  const partsWith = (unfolded: number): Part[] => {
    const near = new Set(ahead.slice(0, unfolded));
    const drawn = (h: number): boolean => h === nowH || h === nextH || held.has(h) || near.has(h) || pressed(h) || (bare && h >= work.from && h < work.to);
    const out: Part[] = [];
    for (let h = 0; h < DAY_MIN; h += 60) {
      if (!drawn(h)) {
        const last = out.at(-1);
        if (last && (last.kind === 'fold' || last.kind === 'cap')) out[out.length - 1] = { ...last, to: h + 60 };
        else out.push({ from: h, to: h + 60, share: 0, gives: false, ...(h === 0 ? { kind: 'cap', side: 'before', w: widths.cap } : { kind: 'fold', w: widths.fold }) });
      } else if (h === nowH) {
        if (gone) out.push({ from: h, to: h + gone, kind: 'full', w: 0, share: gone / 60, gives: false });
        const left = 1 - gone / 60;
        out.push(holds(i.now! + 1, h + 60) ? { from: h + gone, to: h + 60, kind: 'full', w: 0, share: left, gives: false } : { from: h + gone, to: h + 60, kind: 'open', w: widths.open * left, share: 0, gives: true });
      } else if (held.has(h)) out.push({ from: h, to: h + 60, kind: 'full', w: 0, share: 1, gives: false });
      else if (h === nextH && !near.size && !pressed(h)) out.push({ from: h, to: h + 60, kind: 'open', w: widths.fold + (widths.open - widths.fold) * (gone / 60), share: 0, gives: true });
      else out.push({ from: h, to: h + 60, kind: 'open', w: widths.open, share: 0, gives: bare || (nowH !== undefined && h > nowH) });
    }
    const end = out.at(-1)!;
    if (end.kind === 'fold') out[out.length - 1] = { ...end, kind: 'cap', side: 'after', w: widths.cap };
    return out;
  };

  const room = i.room ?? 0;
  const most = nowH === undefined ? Infinity : widths.most;
  const sum = (parts: readonly Part[], of: (p: Part) => number): number => parts.reduce((n, p) => n + of(p), 0);
  const drawnAt = (parts: readonly Part[], scale: number): number => sum(parts, (p) => p.w + p.share * scale);
  let parts = partsWith(0);
  for (let n = 1; n <= ahead.length && drawnAt(parts, most) < room; n++) {
    const next = partsWith(n);
    if (drawnAt(next, most) > room) break;
    parts = next;
  }
  const shares = sum(parts, (p) => p.share);
  // An empty hour is never drawn wider than one that held something: where the room is short, it takes the day's scale too.
  if (shares && (room - sum(parts, (p) => p.w)) / shares < widths.open) {
    const empty = sum(parts, (p) => (p.kind === 'open' ? p.w / widths.open : 0));
    const fair = Math.max(widths.least, Math.min(widths.open, (room - sum(parts, (p) => (p.kind === 'open' ? 0 : p.w))) / (shares + empty)));
    parts = parts.map((p) => (p.kind === 'open' ? { ...p, w: (p.w / widths.open) * fair } : p));
  }
  const scale = shares ? Math.max(widths.least, Math.min(most, (room - sum(parts, (p) => p.w)) / shares)) : 0;
  // What the hours at their widest leave goes to the hours ahead, each by its own width.
  const over = Math.max(0, room - drawnAt(parts, scale));
  const givers = sum(parts, (p) => (p.gives ? p.w : 0));
  const grow = givers ? 1 + over / givers : 1;

  let x = 0;
  const segs = parts.map((p): Seg => {
    const w = p.share * scale + p.w * (p.gives ? grow : 1);
    const seg = { from: p.from, to: p.to, x, w, kind: p.kind, ...(p.side ? { side: p.side } : {}) };
    x += w;
    return seg;
  });
  const at = (m: number): number => {
    const c = Math.max(0, Math.min(DAY_MIN, m));
    const s = segs.find((g) => c >= g.from && c < g.to) ?? segs.at(-1)!;
    return s.x + ((Math.min(c, s.to) - s.from) / (s.to - s.from)) * s.w;
  };
  return { segs, width: x, x: at };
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
function dodge(xs: readonly number[], room: number, until?: number): number[] {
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

/** A pin: one thing, or the things of one kind that crowded it, and where it is drawn. */
export interface Pin {
  readonly items: readonly Activity[];
  readonly x: number;
}

/**
 * A lane's pins, `room` pixels each. Pins of one kind that start within a pin's room for each kind on the lane fold
 * into one at the first's place, so every kind has room beside the others and a busy hour stays in its hour. None is
 * drawn past `until`.
 */
export function pinsOf(things: readonly { readonly a: Activity; readonly x: number }[], kindOf: (a: Activity) => string, room: number, until?: number): Pin[] {
  const near = room * new Set(things.map((t) => kindOf(t.a))).size;
  const pins: { items: Activity[]; x: number }[] = [];
  const last = new Map<string, { items: Activity[]; x: number }>();
  for (const { a, x } of [...things].sort((p, q) => p.x - q.x || Date.parse(p.a.at) - Date.parse(q.a.at))) {
    const pin = last.get(kindOf(a));
    if (pin && x - pin.x < near) pin.items.push(a);
    else {
      const next = { items: [a], x };
      pins.push(next);
      last.set(kindOf(a), next);
    }
  }
  const xs = dodge(pins.map((p) => p.x), room, until);
  return pins.map((p, k) => ({ items: p.items, x: xs[k]! }));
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
