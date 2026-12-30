/**
 * One lane of runs (VAN-5059 point 8): each piece of work a line from its
 * start to its end, colored by how it stands. A stretch an agent worked is
 * tall with its busy minutes in it, a stretch it was only open is thin, and
 * a wait on its person is striped to now. Its big moments (a question, a
 * release, a stop) sit on it. What waits on the person takes the first row,
 * then what works, then what stopped, then what ended; the rest are
 * counted. Today's day, each builder on Builders, and an item's runs place
 * their runs here, so a run reads the same on each, and one drawer draws
 * them. The caller says where an instant falls, in pixels: Today's hours
 * are not all the same width.
 */
import { RULES } from '../style.ts';

/** Minutes in an hour. */
export const HOUR = 60;

/** How a run stands: at work, waiting on its person, stopped before it finished, or done. */
export type LaneRunState = 'working' | 'waiting' | 'stopped' | 'finished';

/** What a big moment on a run was. */
export type RunMomentKind = 'claimed' | 'asked' | 'answered' | 'shipped' | 'stopped';
export interface RunMoment {
  readonly at: string;
  readonly kind: RunMomentKind;
  readonly words: string;
}

/** What a run's line says past its span. */
export interface RunPiece {
  /** Who worked it, when its title is its item's. */
  readonly agent?: string;
  /** Every run in it, by id: one item worked by three sessions is one line. */
  readonly runs?: readonly string[];
  readonly moments?: readonly RunMoment[];
  /** Since when it waits on its person. */
  readonly waits?: string;
  /** When it began, when that was before the window its span is cut to. */
  readonly began?: string;
  /** How it ended, in a word: shipped. */
  readonly ended?: string;
}

/** A run as the lane draws it: its span, as instants, and how it stands. */
export interface LaneRun extends RunPiece {
  readonly id: string;
  /** Its item's title, its agent's name, or its job's template. */
  readonly title: string;
  /** The item it held, by key. */
  readonly key?: string;
  /** Its own page. */
  readonly href?: string;
  readonly state: LaneRunState;
  readonly start: string;
  readonly end: string;
  /** Its busy minutes: each a minute since the epoch and its events. None at all when nobody counted them, and the whole span then reads as worked. */
  readonly busy?: readonly (readonly [minute: number, events: number])[];
  /** How many minutes each of `busy` covers, on a lane of days; one when it does not say. */
  readonly step?: number;
}

/** One stretch of a run's line: worked, only open, or waiting on its person. */
export interface LanePart {
  readonly kind: 'work' | 'quiet' | 'wait';
  readonly left: number;
  readonly width: number;
}

/** One line: its run, where it sits in pixels, its row, its stretches, and what it says to a reader that cannot see it. */
export interface LaneMark {
  readonly run: LaneRun;
  readonly left: number;
  readonly width: number;
  readonly row: number;
  readonly label: string;
  /** Where its title sits, from its own left edge, and the room it may take: before the next line on its row, and clear of every mark on it. */
  readonly words: { readonly left: number; readonly width: number };
  /** Where the word for its end sits, from its own left edge, when nothing else stands there. */
  readonly endWord?: number;
  /** Wide enough to show its title. */
  readonly titled: boolean;
  readonly parts: readonly LanePart[];
  /** Its busy minutes: where each sits, and its height as a share of the busiest. */
  readonly bars: readonly { readonly x: number; readonly h: number }[];
  readonly moments: readonly (RunMoment & { readonly x: number })[];
}

export interface RunLaneLayout {
  readonly marks: readonly LaneMark[];
  /** The rows drawn, at least one. */
  readonly rows: number;
  /** The runs left out past the last row. */
  readonly rest: readonly LaneRun[];
  /** The lane's height in pixels. */
  readonly height: number;
}

const STATE_WORD: Readonly<Record<LaneRunState, string>> = { working: 'working', waiting: 'waits on its person', stopped: 'stopped before it finished', finished: 'done' };
const STATE_ORDER: readonly LaneRunState[] = ['waiting', 'working', 'stopped', 'finished'];
/** Sorts what needs the person first, then what works, then what ended. */
export const byState = (a: LaneRunState, b: LaneRunState): number => STATE_ORDER.indexOf(a) - STATE_ORDER.indexOf(b);

/** A run in words: what it is, its item, and how it stands. */
export const laneLabel = (r: LaneRun): string => `${r.title}${r.key ? ` on ${r.key}` : ''}, ${r.ended && r.state === 'finished' ? r.ended : STATE_WORD[r.state]}`;

/** The moments a line marks: one it was claimed or answered at is in its card alone. */
const MARKED: ReadonlySet<RunMomentKind> = new Set(['asked', 'shipped', 'stopped']);
const MINUTE = 60_000;

/** Busy minutes chained into the stretches an agent worked, each from its first minute to its last. */
export function workedStretches(busy: NonNullable<LaneRun['busy']>, step = 1): (readonly [from: number, to: number])[] {
  const out: [number, number][] = [];
  for (const [m] of busy) {
    const last = out.at(-1);
    if (last && m - last[1] <= Math.max(RULES.roadmap.runLane.breakAfter, step)) last[1] = m;
    else out.push([m, m]);
  }
  return out;
}

/** A run's stretches: its busy minutes chained when they are close, thin between them, and striped from when it began to wait. */
function partsOf(r: LaneRun, left: number, right: number, x: (at: string) => number): LanePart[] {
  const k = RULES.roadmap.runLane;
  const px = (ms: number): number => Math.min(right, Math.max(left, x(new Date(ms).toISOString())));
  const waits = r.state === 'waiting' ? Math.min(right, Math.max(left, x(r.waits ?? r.start))) : right;
  const out: LanePart[] = [];
  const add = (kind: LanePart['kind'], a: number, b: number): void => {
    if (b > a) out.push({ kind, left: a, width: b - a });
  };
  if (!r.busy) add('work', left, waits);
  else {
    const step = r.step ?? 1;
    const runs = workedStretches(r.busy, step);
    let at = left;
    for (const [a, b] of runs) {
      const from = Math.min(waits, Math.max(at, px(a * MINUTE)));
      const to = Math.min(waits, Math.max(from + k.gap, px((b + step) * MINUTE)));
      add('quiet', at, from);
      add('work', from, to);
      at = Math.max(at, to);
    }
    add('quiet', at, waits);
  }
  add('wait', waits, right);
  return out;
}

/** Each busy minute's bar, the busiest the tallest; minutes too close to draw apart share one. */
function barsOf(r: LaneRun, left: number, right: number, x: (at: string) => number): { x: number; h: number }[] {
  const step = RULES.roadmap.runLane.bar;
  const most = Math.max(1, ...(r.busy ?? []).map(([, n]) => n));
  const out: { x: number; h: number }[] = [];
  for (const [m, n] of r.busy ?? []) {
    const at = x(new Date(m * MINUTE).toISOString());
    if (at < left || at > right - 1) continue;
    const last = out.at(-1);
    if (last && at - last.x < step) out[out.length - 1] = { x: last.x, h: Math.max(last.h, n / most) };
    else out.push({ x: at, h: n / most });
  }
  return out;
}

/** The marks a line draws, in pixels: of two of one kind that would cover each other, the later. */
function marksOn(r: LaneRun, left: number, right: number, x: (at: string) => number): (RunMoment & { x: number })[] {
  const all = (r.moments ?? []).filter((m) => MARKED.has(m.kind)).map((m) => ({ ...m, x: x(m.at) })).filter((m) => m.x >= left && m.x <= right + 1);
  return all.filter((m, i) => !all.some((o, j) => j > i && o.kind === m.kind && o.x - m.x < RULES.roadmap.runLane.mark));
}

/** Where words of `want` pixels sit on a line with room for `room`: the first stretch between its marks that holds them, else the widest. */
function wordsAt(marks: readonly { readonly x: number }[], left: number, want: number, room: number): { left: number; width: number } {
  const half = RULES.roadmap.runLane.mark / 2;
  const open: { left: number; width: number }[] = [];
  let from = 0;
  for (const m of [...marks].sort((a, b) => a.x - b.x)) {
    open.push({ left: from, width: Math.min(room, m.x - left - half) - from });
    from = m.x - left + half;
  }
  open.push({ left: from, width: room - from });
  return open.find((s) => s.width >= want) ?? open.reduce((a, b) => (b.width > a.width ? b : a));
}

/** The room a line's title and its item take, whole. */
export const wordsWide = (r: LaneRun): number => RULES.roadmap.runLane.ends + (r.title.length + (r.key ? r.key.length + 1 : 0) + (r.began ? 2 : 0)) * RULES.roadmap.runLane.char;

/** The room a line's words ask for: its title and its item, up to a limit. */
const wordsRoom = (r: LaneRun): number => Math.min(RULES.roadmap.runLane.words, wordsWide(r));

/** Places runs on one lane: `x` turns an instant into pixels; `rows` caps the rows drawn; `width` is where the lane ends, which no words pass. */
export function runLane(runs: readonly LaneRun[], x: (at: string) => number, rows: number = RULES.roadmap.runLane.rows, width = Infinity): RunLaneLayout {
  const k = RULES.roadmap.runLane;
  const taken: { l: number; r: number }[][] = [];
  const placed: (Omit<LaneMark, 'words' | 'endWord' | 'titled'> & { until: number })[] = [];
  const rest: LaneRun[] = [];
  for (const run of [...runs].sort((p, q) => byState(p.state, q.state) || p.start.localeCompare(q.start) || p.id.localeCompare(q.id))) {
    const left = x(run.start);
    const right = Math.max(left + k.min, x(run.end));
    // A line holds the room its words and the word for its end take, so no other line covers them.
    const moments = marksOn(run, left, right, x);
    const words = wordsAt(moments, left, wordsRoom(run), Infinity);
    const until = Math.max(right + (run.ended ? run.ended.length * k.char + k.mark : 0), left + words.left + wordsRoom(run));
    let row = taken.findIndex((t) => t.every((s) => s.l >= until + k.gap || s.r + k.gap <= left));
    if (row < 0) row = taken.length;
    if (row >= rows) {
      rest.push(run);
      continue;
    }
    (taken[row] ??= []).push({ l: left, r: until });
    placed.push({ run, left, width: right - left, row, until, label: laneLabel(run), parts: partsOf(run, left, right, x), bars: barsOf(run, left, right, x), moments });
  }
  const marks = placed.map(({ until, ...m }): LaneMark => {
    const next = Math.min(width, ...placed.filter((o) => o.row === m.row && o.left > m.left).map((o) => o.left - k.gap));
    const titled = until - m.left > k.title / 2;
    const words = wordsAt(m.moments, m.left, wordsRoom(m.run), next - m.left);
    const end = m.width + (m.moments.some((o) => o.x > m.left + m.width - k.mark) ? k.mark - k.pad : k.pad);
    const clear = !titled || words.left + Math.min(words.width, wordsWide(m.run)) <= end;
    return { ...m, words, titled, ...(m.run.ended && m.run.state === 'finished' && clear ? { endWord: end } : {}) };
  });
  const drawn = Math.max(1, Math.min(taken.length, rows));
  return { marks, rows: drawn, rest, height: drawn * k.row + k.pad };
}

/** A straight scale from `from` to `to` across `width` pixels, for a lane whose hours are all alike. */
export function laneScale(from: string, to: string, width: number): (at: string) => number {
  const a = Date.parse(from);
  const span = Math.max(1, Date.parse(to) - a);
  return (at) => Math.min(width, Math.max(0, ((Date.parse(at) - a) / span) * width));
}

/** Minutes as a person reads them: 45 m, 2 h 05 m. */
export function minutesText(m: number): string {
  const n = Math.max(0, Math.round(m));
  if (n < HOUR) return `${n} m`;
  const h = Math.floor(n / HOUR);
  const r = n % HOUR;
  return r ? `${h} h ${String(r).padStart(2, '0')} m` : `${h} h`;
}
