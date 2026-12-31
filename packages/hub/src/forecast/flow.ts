/**
 * Flow, measured from item events (VAN-3030). An item's cycle time runs
 * from the first time it entered an in-progress state to the move that
 * left it done; throughput is how many items finished in each week of the
 * window. Both are measured per kind, per owner, per team (the scope that
 * owns the item, VAN-3050), and per agent (an item counts for every agent
 * that claimed it), with the 50th and 85th percentiles. Each cycle time keeps the size of the item that took it,
 * so a forecast can weigh size (VAN-3058). Pure: the hub reads the events,
 * this counts them.
 */
import { middleOf, SIZES } from '../tracking/size-scale.ts';
import type { StateClass } from '@vantage/model';

/** How far back flow is measured, in days, unless a caller names another window. */
export const FLOW_WINDOW_DAYS = 90;

const DAY = 86_400_000;
const WEEK = 7 * DAY;

/** One event of an item's log, as flow reads it: a creation or a move with the class it lands in, or a claim by an agent. */
export interface FlowEvent {
  readonly at: string;
  readonly type: 'created' | 'moved' | 'claimed';
  readonly class?: StateClass;
  readonly agent?: string | null;
}

/** One item that finished in the window, with its events in order. */
export interface ItemLog {
  readonly id: string;
  readonly key: string;
  /** Its kind's prefix. */
  readonly kind: string;
  /** Who answers for it, as `user:<id>` or `team:<id>`; null for nobody. */
  readonly owner: string | null;
  /** The scope that owns it, by id (scopes/owning.ts); absent when no scope does. */
  readonly scope?: string | undefined;
  /** Its size label and that size's weight, when its kind sizes items. */
  readonly size?: string | undefined;
  readonly weight?: number | undefined;
  readonly events: readonly FlowEvent[];
}

/** The weights of a size choice, in order: smallest first. */
const WEIGHTS = [1, 2, 3, 5, 8, 13, 21, 34];

/**
 * The weight of a size: on the scale of agent time, the middle of its band
 * in minutes (VAN-3174); on a kind that names its own sizes, its place
 * among them, on 1, 2, 3, 5, 8, 13. Undefined when the kind has no such
 * choice or the item no size.
 */
export function sizeWeight(labels: unknown, size: string | null | undefined): number | undefined {
  if (!size || !Array.isArray(labels)) return undefined;
  const def = labels.find((l): l is { name: string; type: string; choices?: unknown } => !!l && typeof l === 'object' && (l as { name?: unknown }).name === 'size' && (l as { type?: unknown }).type === 'choice');
  const choices = Array.isArray(def?.choices) ? def.choices : [];
  const i = choices.indexOf(size);
  if (i >= 0 && choices.length === SIZES.length && SIZES.every((x, j) => choices[j] === x)) return middleOf(size);
  return i < 0 ? undefined : WEIGHTS[Math.min(i, WEIGHTS.length - 1)];
}

/** One cycle time with the size of the item that took it. */
export interface Sample {
  readonly cycle: number;
  readonly size?: string | undefined;
  readonly weight?: number | undefined;
}

/** A spread of values: how many, and the 50th and 85th percentiles. */
export interface Spread {
  readonly n: number;
  readonly p50: number;
  readonly p85: number;
}

/** The flow of one group of items: cycle times in days, finished items per week, and the samples a forecast draws from. */
export interface Group {
  readonly done: number;
  /** Null when no item of the group entered an in-progress state before it finished. */
  readonly cycle: Spread | null;
  /** Items finished per week, over every week of the window, empty weeks counted. */
  readonly throughput: Spread;
  /** Each cycle time in days, smallest first. */
  readonly samples: readonly number[];
  /** The same cycle times, each with the size of the item that took it. */
  readonly sized: readonly Sample[];
}

export interface Flow {
  readonly from: string;
  readonly to: string;
  readonly days: number;
  readonly weeks: number;
  readonly all: Group;
  readonly kind: ReadonlyMap<string, Group>;
  readonly owner: ReadonlyMap<string, Group>;
  /** By the scope that owns the work: a team's own history. */
  readonly scope: ReadonlyMap<string, Group>;
  readonly agent: ReadonlyMap<string, Group>;
}

/** The nearest-rank percentile of values sorted smallest first: the smallest value with at least p percent of the values at or below it. */
export function percentile(sorted: readonly number[], p: number): number {
  if (!sorted.length) return 0;
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(sorted.length, rank) - 1]!;
}

export function spreadOf(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  return { n: sorted.length, p50: percentile(sorted, 50), p85: percentile(sorted, 85) };
}

/** When an item started and finished: its first entry into an in-progress state, and when it became done. A done item that moves on to a surer done state, as its proof certifies it, was finished already, so the earliest of its last run of done moves counts. Undefined unless its last move left it done. */
export function cycleOf(events: readonly FlowEvent[]): { start?: string; end: string } | undefined {
  let start: string | undefined;
  let end: string | undefined;
  let last: StateClass | undefined;
  for (const e of events) {
    if (e.type === 'claimed' || !e.class) continue;
    if (e.class === 'in-progress' && start === undefined) start = e.at;
    if (e.class === 'done') end = last === 'done' && end !== undefined && end < e.at ? end : e.at;
    last = e.class;
  }
  if (last !== 'done' || end === undefined) return undefined;
  return start !== undefined && start <= end ? { start, end } : { end };
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

interface Tally {
  done: number;
  cycles: Sample[];
  weeks: number[];
}

/** Measures flow over the window that ends on `today` (an ISO instant), from the logs of the items that finished. */
export function measureFlow(logs: readonly ItemLog[], today: string, days = FLOW_WINDOW_DAYS): Flow {
  const to = Date.parse(today);
  const from = to - days * DAY;
  const weeks = Math.max(1, Math.floor(days / 7));
  const tallies = { all: new Map<string, Tally>(), kind: new Map<string, Tally>(), owner: new Map<string, Tally>(), scope: new Map<string, Tally>(), agent: new Map<string, Tally>() };
  const tally = (m: Map<string, Tally>, key: string): Tally => {
    let t = m.get(key);
    if (!t) m.set(key, (t = { done: 0, cycles: [], weeks: Array.from({ length: weeks }, () => 0) }));
    return t;
  };
  for (const log of logs) {
    const c = cycleOf(log.events);
    if (!c) continue;
    const end = Date.parse(c.end);
    if (end <= from || end > to) continue;
    const week = Math.min(weeks - 1, Math.floor((to - end) / WEEK));
    const cycle = c.start !== undefined ? round1((end - Date.parse(c.start)) / DAY) : undefined;
    const agents = [...new Set(log.events.flatMap((e) => (e.type === 'claimed' && e.agent ? [e.agent] : [])))];
    const groups = [tally(tallies.all, ''), tally(tallies.kind, log.kind), ...(log.owner ? [tally(tallies.owner, log.owner)] : []), ...(log.scope ? [tally(tallies.scope, log.scope)] : []), ...agents.map((a) => tally(tallies.agent, a))];
    for (const t of groups) {
      t.done += 1;
      t.weeks[week]! += 1;
      if (cycle !== undefined) t.cycles.push({ cycle, ...(log.size ? { size: log.size } : {}), ...(log.weight ? { weight: log.weight } : {}) });
    }
  }
  const group = (t: Tally | undefined): Group => {
    const sized = [...(t?.cycles ?? [])].sort((a, b) => a.cycle - b.cycle);
    const samples = sized.map((s) => s.cycle);
    return { done: t?.done ?? 0, cycle: samples.length ? spreadOf(samples) : null, throughput: spreadOf(t?.weeks ?? Array.from({ length: weeks }, () => 0)), samples, sized };
  };
  const groups = (m: Map<string, Tally>): Map<string, Group> => new Map([...m].map(([k, t]) => [k, group(t)]));
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), days, weeks, all: group(tallies.all.get('')), kind: groups(tallies.kind), owner: groups(tallies.owner), scope: groups(tallies.scope), agent: groups(tallies.agent) };
}

/** A group's flow in one line: `12 done; cycle 50% 3.5 days, 85% 9 days; 1 to 3 a week`. */
export function groupText(g: Group): string {
  const cycle = g.cycle ? `cycle 50% ${g.cycle.p50} days, 85% ${g.cycle.p85} days (from ${g.cycle.n})` : 'no cycle time measured';
  return `${g.done} done; ${cycle}; ${g.throughput.p50} a week at the 50th percentile, ${g.throughput.p85} at the 85th`;
}
