/**
 * Where a day's activity sits on Your day's ribbon and on the full day's
 * line (VAN-5056): minutes into the day in the hub's zone, a conversation
 * as a bar in the first row free at its start, mail in bins of a quarter
 * hour, closes in bins of half an hour, and on the line each point raised
 * on a pin to the first tier clear of the last one. Pure: no clock, no page.
 */
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { Chapter } from '../../../hub/src/day/fold.ts';

export const DAY_MIN = 1440;
/** The working hours, in minutes: the rest of the day is drawn hatched, as on the Agents page. */
export const WORK_FROM = 7 * 60;
export const WORK_TO = 19 * 60;
/** A bin of mail on the ribbon, and a bin of closes, in minutes. */
export const MAIL_BIN = 15;
export const CLOSE_BIN = 30;

export type PointKind = 'mail-in' | 'mail-out' | 'closed';

export const isTalk = (a: Activity): boolean => a.kind === 'meeting' || a.kind === 'call';

/** Minutes into `day` (YYYY-MM-DD) in `zone` for an instant: before the day is 0, after it the day's end. */
export function minutesIn(day: string, zone: string): (at: string) => number {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return (at) => {
    const p: Record<string, string> = {};
    for (const part of f.formatToParts(new Date(at))) p[part.type] = part.value;
    const on = `${p['year']}-${p['month']}-${p['day']}`;
    if (on < day) return 0;
    if (on > day) return DAY_MIN;
    return Number(p['hour']) * 60 + Number(p['minute']);
  };
}

/** An hour as the axis says it: 12 AM, 9 AM, Noon, 3 PM. */
export const hourWord = (h: number): string => (h % 24 === 0 ? '12 AM' : h % 24 === 12 ? 'Noon' : `${h % 12} ${h % 24 < 12 ? 'AM' : 'PM'}`);

/** A conversation on the ribbon: its span and the row it takes when it overlaps another. */
export interface Bar {
  readonly a: Activity;
  readonly from: number;
  readonly to: number;
  /** Where its block ends: its true end, or later when its title needs more room than its length. */
  readonly end: number;
  readonly row: number;
}

/** Points of one kind that fall in one bin. */
export interface Bin {
  readonly id: string;
  readonly kind: PointKind;
  readonly from: number;
  readonly to: number;
  readonly items: readonly Activity[];
}

export interface Ribbon {
  readonly bars: readonly Bar[];
  /** How many rows the conversations take: one, unless two ran at once. */
  readonly rows: number;
  readonly bins: readonly Bin[];
  /** The most mail in one bin, which the bins' heights are scaled to. */
  readonly busiest: number;
}

/** Each span in the first row free at its start; overlapping ones stack. */
function rowsOf(talks: readonly { readonly from: number; readonly to: number }[]): { rows: number[]; count: number } {
  const ends: number[] = [];
  const rows = talks.map((t) => {
    let r = ends.findIndex((e) => e <= t.from);
    if (r < 0) r = ends.push(0) - 1;
    ends[r] = Math.max(t.to, t.from + 1);
    return r;
  });
  return { rows, count: Math.max(1, ends.length) };
}

/**
 * The ribbon's rows and bins. A conversation's block is as long as the
 * conversation, or as its title needs (`reach`, in minutes) when that is
 * longer, and blocks are stacked by where they end, so no title is cut
 * by the next block in its row.
 */
export function ribbonOf(acts: readonly Activity[], min: (at: string) => number, reach: (a: Activity) => number = () => 0): Ribbon {
  const talks = acts
    .filter(isTalk)
    .map((a) => {
      const from = min(a.at);
      const to = min(a.end ?? a.at);
      return { a, from, to, end: Math.min(DAY_MIN, Math.max(to, from + reach(a))) };
    })
    .sort((p, q) => p.from - q.from || q.to - p.to);
  const placed = rowsOf(talks.map((t) => ({ from: t.from, to: t.end })));
  const bins = new Map<string, { kind: PointKind; from: number; to: number; items: Activity[] }>();
  for (const a of acts) {
    if (isTalk(a)) continue;
    const kind = a.kind as PointKind;
    const size = kind === 'closed' ? CLOSE_BIN : MAIL_BIN;
    const from = Math.min(DAY_MIN - size, Math.floor(min(a.at) / size) * size);
    const id = `${kind}@${from}`;
    const bin = bins.get(id) ?? { kind, from, to: from + size, items: [] };
    bin.items.push(a);
    bins.set(id, bin);
  }
  const all = [...bins.entries()].map(([id, b]) => ({ id, ...b })).sort((p, q) => p.from - q.from);
  return { bars: talks.map((t, i) => ({ ...t, row: placed.rows[i]! })), rows: placed.count, bins: all, busiest: Math.max(1, ...all.filter((b) => b.kind !== 'closed').map((b) => b.items.length)) };
}

/** The asks and the agents' runs on their own lanes (VAN-5057): an ask at the minute it came, a run from its start to its end, overlapping runs stacked. */
export interface Beside {
  readonly asks: readonly { readonly a: Activity; readonly at: number }[];
  readonly runs: readonly { readonly a: Activity; readonly from: number; readonly to: number; readonly row: number }[];
  readonly rows: number;
  /** Runs past the rows the lane holds, which the Agents page lists. */
  readonly more: number;
  /** Every run the day holds, and how many of them work now, drawn or not. */
  readonly total: number;
  readonly working: number;
}

/** The rows the agents' lane holds at most. */
export const RUN_ROWS = 3;

export function besideOf(beside: readonly Activity[], min: (at: string) => number): Beside {
  const asks = beside.filter((a) => a.kind === 'asked').map((a) => ({ a, at: min(a.at) }));
  // A run that works, waits, or stopped takes a row before one that finished, so the lane never leaves out what needs the person.
  const live = (a: Activity): number => (a.run === 'finished' ? 1 : 0);
  const spans = beside
    .filter((a) => a.kind === 'run')
    .map((a) => ({ a, from: min(a.at), to: min(a.end ?? a.at) }))
    .sort((p, q) => live(p.a) - live(q.a) || p.from - q.from || q.to - p.to);
  const placed = rowsOf(spans);
  const runs = spans.map((r, i) => ({ ...r, row: placed.rows[i]! }));
  const kept = runs.filter((r) => r.row < RUN_ROWS);
  return { asks, runs: kept, rows: Math.min(placed.count, RUN_ROWS), more: runs.length - kept.length, total: runs.length, working: runs.filter((r) => r.a.run === 'working').length };
}

/** A mark on the full day's line: a conversation on the line, or points of one kind raised on a pin. */
export interface Node {
  readonly id: string;
  readonly kind: Activity['kind'];
  readonly at: number;
  readonly to: number;
  readonly items: readonly Activity[];
  readonly talk: boolean;
  /** A point's tier above the line, 0 nearest; a conversation's label row below it, or -1 when every row is taken there. */
  readonly tier: number;
  /** A conversation's row on the line when it overlaps another. */
  readonly lane: number;
}

export interface Line {
  readonly nodes: readonly Node[];
  /** How many tiers the points take above the line, and rows the labels take below it. */
  readonly tiers: number;
  readonly rows: number;
  /** Stretches of the working hours with nothing in them, 90 minutes or more. */
  readonly quiet: readonly { readonly from: number; readonly to: number }[];
}

/**
 * The full day's line at `perMin` pixels a minute: points of one kind within
 * `near` pixels of their run's first fold into one node, never across now;
 * each node goes to the first tier whose last node is `near` pixels behind
 * it, and each conversation's label to the first of `labelRows` rows clear
 * for `label` pixels. A conversation that finds none keeps its node and
 * goes without a label, so labels never pile up under a run of short ones.
 */
export function lineOf(acts: readonly Activity[], min: (at: string) => number, perMin: number, now?: number, near = 40, label = 220, labelRows = 3): Line {
  const sorted = [...acts].sort((p, q) => min(p.at) - min(q.at));
  const raw: { kind: Activity['kind']; at: number; to: number; items: Activity[]; talk: boolean }[] = [];
  for (const a of sorted) {
    const at = min(a.at);
    if (isTalk(a)) {
      raw.push({ kind: a.kind, at, to: min(a.end ?? a.at), items: [a], talk: true });
      continue;
    }
    const last = raw.findLast((n) => !n.talk && n.kind === a.kind);
    if (last && (at - last.at) * perMin < near && (now === undefined || at <= now === last.at <= now)) last.items.push(a);
    else raw.push({ kind: a.kind, at, to: at, items: [a], talk: false });
  }
  raw.sort((p, q) => p.at - q.at);
  const tierEnds: number[] = [];
  const rowEnds: number[] = [];
  const talks = rowsOf(raw.filter((n) => n.talk).map((n) => ({ from: n.at, to: n.to })));
  let t = 0;
  const nodes: Node[] = raw.map((n, i) => {
    const x = n.at * perMin;
    const ends = n.talk ? rowEnds : tierEnds;
    const room = n.talk ? label : near;
    let tier = ends.findIndex((e) => e <= x);
    if (tier < 0) tier = !n.talk || ends.length < labelRows ? ends.push(0) - 1 : -1;
    if (tier >= 0) ends[tier] = x + room;
    const lane = n.talk ? talks.rows[t++]! : 0;
    return { id: `${n.kind}-${i}-${n.at}`, ...n, tier, lane };
  });
  const busy = raw.filter((n) => n.talk);
  const marks = [WORK_FROM, ...raw.flatMap((n) => [n.at, n.to]), Math.min(WORK_TO, now ?? WORK_TO)].filter((m) => m >= WORK_FROM && m <= Math.min(WORK_TO, now ?? WORK_TO)).sort((p, q) => p - q);
  const quiet: { from: number; to: number }[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const from = marks[i]!;
    const to = marks[i + 1]!;
    if (to - from >= 90 && !busy.some((b) => b.at < to && b.to > from)) quiet.push({ from, to });
  }
  return { nodes, tiers: Math.max(1, tierEnds.length), rows: Math.max(1, rowEnds.length), quiet };
}

/** Whether a run of conversations overlaps anywhere, so it is not back to back. */
export function overlaps(talks: readonly Activity[]): boolean {
  const s = [...talks].sort((p, q) => Date.parse(p.at) - Date.parse(q.at));
  return s.some((a, i) => i > 0 && Date.parse(a.at) < Date.parse(s[i - 1]!.end ?? s[i - 1]!.at));
}

/** Every row of a folded day, back out of its chapters, oldest first. */
export function activityOf(chapters: readonly Chapter[]): Activity[] {
  return chapters.flatMap((c) => (c.kind === 'talk' ? [...c.talks, ...c.during] : [...c.in, ...c.out, ...c.closed].flatMap((g) => g.items))).sort((p, q) => Date.parse(p.at) - Date.parse(q.at));
}
