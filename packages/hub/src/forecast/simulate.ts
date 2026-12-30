/**
 * Forecasts from measured flow (VAN-3030), by Monte Carlo. Each trial
 * works the open plan through in the lineup's order: an item starts once
 * everything it waits on has finished and a slot in its lane is free, and
 * takes a cycle time drawn from the items like it that finished. Its lane
 * is its line of the lineup, as wide as its start limit (VAN-3182); work
 * in no line queues in its owner's lane for its kind, and never faster
 * than that lane's measured pace allows. An item under
 * way draws from the cycle times longer than its age, less its age. A
 * parent finishes with its last part. A milestone finishes with the last
 * open item toward it. The 50th and 85th percentiles over the trials are
 * the range. The critical path runs through `waits-on` links and parts,
 * with each item's slack, on the median durations. Pure: nothing here
 * writes an item's dates.
 */
import { addDays } from '../tracking/due.ts';
import { percentile, type Flow, type Group } from './flow.ts';
import type { Hold } from './holds.ts';

/** How many trials a forecast runs. */
export const TRIALS = 500;
/** How many cycle times a group needs before a forecast draws from it alone. */
export const MIN_SAMPLES = 5;
/** How many finished runs of a step a forecast needs before it draws from them alone (VAN-0007). */
export const STEP_MIN = 3;

const DAY = 86_400_000;

/** An open item as a forecast reads it. */
export interface PlanItem {
  readonly id: string;
  readonly key: string;
  readonly kind: string;
  /** `user:<id>` or `team:<id>`; null for nobody. */
  readonly owner: string | null;
  readonly class: 'not-started' | 'in-progress';
  /** For an item under way: when it first entered an in-progress state. */
  readonly started?: string;
  /** The ids of the items it waits on; one not in the plan is done. */
  readonly waits: readonly string[];
  /** For an item not started: the day it starts, when that is after today; it waits on the date (VAN-3140). */
  readonly starts?: string | undefined;
  /** What it waits on outside the plan and still open, as people name them: a ticket, a catalog run, or a record; their end is not known. */
  readonly outside: readonly string[];
  /** The ids of its parts. */
  readonly parts: readonly string[];
  /** Its size label and that size's weight, when its kind sizes items (VAN-3058). */
  readonly size?: string | undefined;
  readonly weight?: number | undefined;
  /** For a part of a stamped plan: the id of the item its line of copies began from, the step it runs again (VAN-0007). */
  readonly step?: string | undefined;
  /** Its line in the lineup (VAN-3165): an initiative and its parts, or a kind's work under none, with its start limit. */
  readonly line?: PlanLine | undefined;
}

/** A line of the lineup, as the forecast reads it: the order of its work, and whether it runs (VAN-3182, VAN-3211). */
export interface PlanLine {
  readonly id: string;
  /** Its initiative's key; none for work under no initiative. */
  readonly key?: string;
  /** Whether it runs anything now; one that does not is forecast as if handed out today. */
  readonly running: boolean;
}

export interface PlanMilestone {
  readonly id: string;
  readonly key: string;
  readonly date: string | null;
  /** The ids of the items that link toward it. */
  readonly toward: readonly string[];
}

/** The open plan: its items in the order they are worked (their place), and its milestones. */
export interface Plan {
  /** Today, in the hub's time zone. */
  readonly today: string;
  readonly items: readonly PlanItem[];
  readonly milestones: readonly PlanMilestone[];
}

/** Where an item's cycle times come from: the earlier runs of its step, its owner's finished items, its kind's, or all of them. */
export interface Basis {
  readonly group: 'step' | 'owner' | 'kind' | 'all' | 'parts';
  readonly name: string;
  readonly n: number;
  /** The size its samples share, when the item drew only from items of its size. */
  readonly size?: string | undefined;
  /** The size its samples were scaled to, when too few items of its size finished. */
  readonly scaled?: string | undefined;
}

export interface ItemForecast {
  readonly key: string;
  readonly p50: string;
  readonly p85: string;
  readonly basis: Basis;
  /** How many items its lane works at once: its owner's measured width in its kind. */
  readonly lane: number;
  /** Its line in the lineup, when it has one; its key is hidden from a reader who may not see it. */
  readonly line?: { readonly key?: string; readonly running: boolean };
  readonly waits: readonly string[];
  readonly outside: readonly string[];
  /** Where in the forecast's `holds` the rate for its scope and kind stands (VAN-3055). */
  readonly like?: number;
}

export interface PathStep {
  readonly key: string;
  /** When it finishes on the median durations. */
  readonly finish: string;
  /** How many days it may slip before the milestone does. */
  readonly slack: number;
}

export interface MilestoneForecast {
  readonly key: string;
  readonly date: string | null;
  readonly p50: string | null;
  readonly p85: string | null;
  /** Whether its 85th percentile passes its date. */
  readonly atRisk: boolean;
  /** Open items toward it with no forecast. */
  readonly unforecast: readonly string[];
  /** The chain that sets its finish, first to last. */
  readonly path: readonly PathStep[];
  /** Every item that reaches it, by key, with its slack. */
  readonly slack: readonly PathStep[];
  /** Where in the forecast's `holds` the rate for its scope and kind stands. */
  readonly like?: number;
}

export interface Forecast {
  readonly today: string;
  readonly trials: number;
  /** By item id. */
  readonly items: Readonly<Record<string, ItemForecast>>;
  /** By milestone id. */
  readonly milestones: Readonly<Record<string, MilestoneForecast>>;
  /** Open items with no forecast, by key: nothing like them finished in the window, or they wait on one that has none. */
  readonly unforecast: readonly string[];
  /** How often 85 percent dates held, for each scope and kind where one came due (VAN-3055). */
  readonly holds?: readonly Hold[];
}

/** A seeded generator, so one plan on one day forecasts the same each time. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7);

/**
 * The cycle times an item draws from, and where they come from: its owner's,
 * its kind's, or all finished work. Within that group, an item with a size
 * draws from the items of its size when enough finished, and otherwise from
 * every cycle time scaled by its size's weight over the weight of the item
 * that took it (VAN-3058).
 */
export function basisOf(item: Pick<PlanItem, 'owner' | 'kind' | 'size' | 'weight'>, flow: Flow): { basis: Basis; samples: readonly number[] } | undefined {
  const owner = item.owner ? flow.owner.get(item.owner) : undefined;
  const kind = flow.kind.get(item.kind);
  const picked: [Basis, Group] | undefined =
    owner && owner.samples.length >= MIN_SAMPLES
      ? [{ group: 'owner', name: item.owner!, n: owner.samples.length }, owner]
      : kind && kind.samples.length >= MIN_SAMPLES
        ? [{ group: 'kind', name: item.kind, n: kind.samples.length }, kind]
        : flow.all.samples.length
          ? [{ group: 'all', name: 'all work', n: flow.all.samples.length }, flow.all]
          : undefined;
  if (!picked) return undefined;
  const [basis, g] = picked;
  if (!item.size) return { basis, samples: g.samples };
  const same = g.sized.filter((s) => s.size === item.size).map((s) => s.cycle);
  if (same.length >= MIN_SAMPLES) return { basis: { ...basis, n: same.length, size: item.size }, samples: same };
  if (!item.weight) return { basis, samples: g.samples };
  const scaled = g.sized.map((s) => (s.weight ? Math.round(((s.cycle * item.weight!) / s.weight) * 10) / 10 : s.cycle)).sort((a, b) => a - b);
  return { basis: { ...basis, scaled: item.size }, samples: scaled };
}

/** How many items a lane works at once, measured by Little's law: finished per day times the mean cycle time, at least one. */
export function measuredLane(g: Group | undefined, days: number): number {
  if (!g || !g.samples.length) return 1;
  const mean = g.samples.reduce((s, x) => s + x, 0) / g.samples.length;
  return Math.max(1, Math.round((g.done / days) * mean));
}

/**
 * The fewest days one slot of a measured lane spends on an item: the
 * lane's width over the items it finished per day. A lane rounded up to
 * one slot over cycle times near zero would otherwise finish work faster
 * than it ever has, and a chain of waits would add nothing to its first
 * link. Zero when the lane finished nothing.
 */
export function laneFloor(g: Group | undefined, days: number): number {
  if (!g || !g.done) return 0;
  return measuredLane(g, days) / (g.done / days);
}

/** The items in the order a trial works them: each after what it waits on and its parts, then under way first, then in their place. */
function workOrder(items: readonly PlanItem[], deps: ReadonlyMap<string, readonly string[]>): PlanItem[] {
  const priority = new Map(items.map((x, i) => [x.id, (x.class === 'in-progress' ? 0 : 1) * items.length + i]));
  const left = new Map(items.map((x) => [x.id, (deps.get(x.id) ?? []).length]));
  const after = new Map<string, string[]>();
  for (const x of items) for (const d of deps.get(x.id) ?? []) (after.get(d) ?? after.set(d, []).get(d)!).push(x.id);
  const byId = new Map(items.map((x) => [x.id, x]));
  const ready = new MinHeap((id: string) => priority.get(id)!);
  for (const x of items) if (left.get(x.id) === 0) ready.push(x.id);
  // Items in priority order, for the first one left when a loop of waits leaves none ready.
  const byPriority = [...items].sort((a, b) => priority.get(a.id)! - priority.get(b.id)!);
  let next = 0;
  const out: PlanItem[] = [];
  const done = new Set<string>();
  while (out.length < items.length) {
    if (!ready.size) {
      // A loop of waits: the first item left in priority order goes next, as if its waits were not there.
      while (done.has(byPriority[next]!.id)) next++;
      ready.push(byPriority[next]!.id);
    }
    const id = ready.pop()!;
    if (done.has(id)) continue;
    done.add(id);
    out.push(byId.get(id)!);
    for (const n of after.get(id) ?? []) {
      left.set(n, left.get(n)! - 1);
      if (left.get(n) === 0 && !done.has(n)) ready.push(n);
    }
  }
  return out;
}

/** A binary heap that pops the entry with the lowest rank first. */
class MinHeap<T> {
  private readonly xs: T[] = [];
  constructor(private readonly rank: (x: T) => number) {}
  get size(): number {
    return this.xs.length;
  }
  push(x: T): void {
    const xs = this.xs;
    xs.push(x);
    for (let i = xs.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (this.rank(xs[up]!) <= this.rank(xs[i]!)) break;
      [xs[up], xs[i]] = [xs[i]!, xs[up]!];
      i = up;
    }
  }
  pop(): T | undefined {
    const xs = this.xs;
    const top = xs[0];
    const last = xs.pop();
    if (xs.length && last !== undefined) {
      xs[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < xs.length && this.rank(xs[l]!) < this.rank(xs[m]!)) m = l;
        if (r < xs.length && this.rank(xs[r]!) < this.rank(xs[m]!)) m = r;
        if (m === i) break;
        [xs[m], xs[i]] = [xs[i]!, xs[m]!];
        i = m;
      }
    }
    return top;
  }
}

export interface SimulateOptions {
  readonly trials?: number;
  /** How many items each owner's lane works at once, where the estate states it; every other lane is measured. */
  readonly capacity?: ReadonlyMap<string, number>;
  /** Each step's finished runs, by the id its line of copies began from, with that item's key (VAN-0007). */
  readonly steps?: ReadonlyMap<string, { readonly key: string; readonly samples: readonly number[] }>;
}

/** A part of a stamped plan draws from its own step's runs when enough finished; else it forecasts as any item does. */
function stepBasis(item: Pick<PlanItem, 'step'>, steps: SimulateOptions['steps']): { basis: Basis; samples: readonly number[] } | undefined {
  const s = item.step ? steps?.get(item.step) : undefined;
  return s && s.samples.length >= STEP_MIN ? { basis: { group: 'step', name: s.key, n: s.samples.length }, samples: s.samples } : undefined;
}

/** Forecasts every open item and milestone of the plan from the measured flow. */
export function simulate(plan: Plan, flow: Flow, opts: SimulateOptions = {}): Forecast {
  const trials = opts.trials ?? TRIALS;
  const inPlan = new Map(plan.items.map((x) => [x.id, x]));
  const deps = new Map(plan.items.map((x) => [x.id, [...new Set([...x.waits, ...x.parts])].filter((d) => inPlan.has(d) && d !== x.id)]));
  const order = workOrder(plan.items, deps);
  const today = Date.parse(plan.today);
  const bases = new Map<string, { basis: Basis; samples: readonly number[] }>();
  const unforecast = new Set<string>();
  for (const x of order) {
    const openParts = x.parts.filter((p) => inPlan.has(p));
    if ((deps.get(x.id) ?? []).some((d) => unforecast.has(d))) unforecast.add(x.id);
    else if (openParts.length) bases.set(x.id, { basis: { group: 'parts', name: `${openParts.length} open part${openParts.length === 1 ? '' : 's'}`, n: openParts.length }, samples: [] });
    else {
      const b = stepBasis(x, opts.steps) ?? basisOf(x, flow);
      if (b) bases.set(x.id, b);
      else unforecast.add(x.id);
    }
  }
  const laneGroup = (owner: string | null): Group | undefined => (owner ? flow.owner.get(owner) : flow.all);
  const stated = (owner: string | null): number | undefined => opts.capacity?.get(owner ?? '');
  // Each lane's width and floor are measured once, not once an item a trial.
  const widths = new Map<string, number>();
  const laneOf = (owner: string | null): number => widths.get(owner ?? '') ?? widths.set(owner ?? '', stated(owner) ?? measuredLane(laneGroup(owner), flow.days)).get(owner ?? '')!;
  // A stated lane is taken as stated; a measured one finishes no faster than it was measured to.
  const floorOf = (owner: string | null): number => (stated(owner) === undefined ? laneFloor(laneGroup(owner), flow.days) : 0);
  // Each item draws from its own stream, so a change to one item leaves every other item's draws as they were.
  const pickOf = (id: string): ((xs: readonly number[]) => number) => {
    const rand = seeded(hash(`${plan.today}:${id}`));
    return (xs) => xs[Math.floor(rand() * xs.length)]!;
  };
  // What a trial reads of each item, worked out once: its waits, its lane, its floor, and the cycle times it draws from.
  const floors = new Map<string, number>();
  const steps = order
    .filter((x) => !unforecast.has(x.id))
    .map((x) => {
      const b = bases.get(x.id)!;
      // Work queues in its owner's lane for its kind, so one owner's work in two programs never shares one lane. A line of the
      // lineup orders the work and holds none back (VAN-3211): only builders at once and spend hold a start.
      const lane = `${x.owner ?? ''}|${x.kind}`;
      // An item older than every measured cycle is drawn as if it starts again.
      const age = x.class === 'in-progress' && x.started ? Math.max(0, (today - Date.parse(x.started)) / DAY) : 0;
      const longer = x.class === 'in-progress' ? b.samples.filter((v) => v >= age) : [];
      const floor = floors.get(lane) ?? floors.set(lane, floorOf(x.owner)).get(lane)!;
      // An item waits on the day it starts as on anything else it waits on (VAN-3140).
      const opens = x.starts && x.class === 'not-started' ? Math.max(0, (Date.parse(x.starts) - today) / DAY) : 0;
      return { x, opens, deps: deps.get(x.id) ?? [], parts: b.basis.group === 'parts', lane, width: laneOf(x.owner), floor, samples: b.samples, age, longer, pick: pickOf(x.id), finishes: new Float64Array(trials), durations: new Float64Array(trials) };
    });
  // A trial runs over plain arrays: each item, its waits, and its lane by number.
  const at = new Map(steps.map((st, i) => [st.x.id, i]));
  const depsAt = steps.map((st) => st.deps.flatMap((d) => (at.has(d) ? [at.get(d)!] : [])));
  const laneKeys = [...new Set(steps.map((st) => st.lane))];
  const laneAt = steps.map((st) => laneKeys.indexOf(st.lane));
  const laneWidths = laneKeys.map((k) => steps.find((st) => st.lane === k)!.width);
  const towardAt = plan.milestones.map((m) => m.toward.filter((id) => at.has(id)).map((id) => at.get(id)!));
  const milestoneFinish = new Map<string, number[]>();
  const finish = new Float64Array(steps.length);
  for (let t = 0; t < trials; t++) {
    finish.fill(0);
    const lanes = laneWidths.map((w) => new Float64Array(w));
    for (let n = 0; n < steps.length; n++) {
      const st = steps[n]!;
      let earliest = st.opens;
      for (const d of depsAt[n]!) earliest = Math.max(earliest, finish[d]!);
      let end: number;
      let took: number;
      if (st.parts) {
        end = earliest;
        took = 0;
      } else {
        const slots = lanes[laneAt[n]!]!;
        let slot = 0;
        for (let i = 1; i < slots.length; i++) if (slots[i]! < slots[slot]!) slot = i;
        if (st.x.class === 'in-progress') {
          took = st.longer.length ? st.pick(st.longer) - st.age : st.pick(st.samples);
          end = earliest + took;
          slots[slot] = Math.max(slots[slot]!, end);
        } else {
          took = Math.max(st.pick(st.samples), st.floor);
          end = Math.max(earliest, slots[slot]!) + took;
          slots[slot] = end;
        }
      }
      finish[n] = end;
      st.finishes[t] = end;
      st.durations[t] = took;
    }
    plan.milestones.forEach((m, i) => {
      const open = towardAt[i]!;
      if (!open.length) return;
      let last = -Infinity;
      for (const n of open) last = Math.max(last, finish[n]!);
      (milestoneFinish.get(m.id) ?? milestoneFinish.set(m.id, []).get(m.id)!).push(last);
    });
  }
  const finishes = new Map(steps.map((st) => [st.x.id, st.finishes]));
  const durations = new Map(steps.map((st) => [st.x.id, st.durations]));
  const sortedOf = (xs: ArrayLike<number>): number[] => Array.from(Float64Array.from(xs).sort());
  const dayAt = (x: number): string => addDays(plan.today, Math.ceil(x - 1e-9));
  const range = (xs: ArrayLike<number>): { p50: string; p85: string } => {
    const sorted = sortedOf(xs);
    return { p50: dayAt(percentile(sorted, 50)), p85: dayAt(percentile(sorted, 85)) };
  };
  const items: Record<string, ItemForecast> = {};
  const keyOf = (id: string): string => inPlan.get(id)?.key ?? id;
  for (const x of plan.items) {
    const f = finishes.get(x.id);
    if (!f) continue;
    items[x.id] = { key: x.key, ...range(f), basis: bases.get(x.id)!.basis, lane: laneOf(x.owner), ...(x.line ? { line: { ...(x.line.key ? { key: x.line.key } : {}), running: x.line.running } } : {}), waits: x.waits.filter((w) => inPlan.has(w)).map(keyOf), outside: x.outside };
  }
  const median = (id: string): number => percentile(sortedOf(durations.get(id) ?? [0]), 50);
  const milestones: Record<string, MilestoneForecast> = {};
  for (const m of plan.milestones) {
    const f = milestoneFinish.get(m.id);
    const r = f ? range(f) : undefined;
    const cpm = criticalPath(m.toward.filter((id) => inPlan.has(id) && !unforecast.has(id)), deps, median, keyOf, dayAt);
    milestones[m.id] = { key: m.key, date: m.date, p50: r?.p50 ?? null, p85: r?.p85 ?? null, atRisk: !!(r && m.date && r.p85 > m.date), unforecast: m.toward.filter((id) => unforecast.has(id)).map(keyOf), ...cpm };
  }
  return { today: plan.today, trials, items, milestones, unforecast: plan.items.filter((x) => unforecast.has(x.id)).map((x) => x.key) };
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

/**
 * The critical path to a milestone and every item's slack, by the
 * critical path method on median durations: each item's earliest finish
 * comes after everything it waits on, the milestone finishes with the
 * last, and an item's slack is how far its finish may move before the
 * milestone's does. Lanes are left out: the path is the chain of waits.
 */
export function criticalPath(toward: readonly string[], deps: ReadonlyMap<string, readonly string[]>, duration: (id: string) => number, keyOf: (id: string) => string, dayAt: (x: number) => string): { path: PathStep[]; slack: PathStep[] } {
  const nodes = new Set<string>();
  const visit = (id: string): void => {
    if (nodes.has(id)) return;
    nodes.add(id);
    for (const d of deps.get(id) ?? []) visit(d);
  };
  toward.forEach(visit);
  if (!nodes.size) return { path: [], slack: [] };
  const ef = new Map<string, number>();
  const finishOf = (id: string, seen = new Set<string>()): number => {
    const hit = ef.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return 0;
    seen.add(id);
    const start = Math.max(0, ...(deps.get(id) ?? []).filter((d) => nodes.has(d)).map((d) => finishOf(d, seen)));
    const v = start + duration(id);
    ef.set(id, v);
    return v;
  };
  for (const id of nodes) finishOf(id);
  const end = Math.max(...toward.map((id) => ef.get(id) ?? 0));
  const after = new Map<string, string[]>();
  for (const id of nodes) for (const d of deps.get(id) ?? []) if (nodes.has(d)) after.set(d, [...(after.get(d) ?? []), id]);
  const lf = new Map<string, number>();
  const latestOf = (id: string, seen = new Set<string>()): number => {
    const hit = lf.get(id);
    if (hit !== undefined) return hit;
    if (seen.has(id)) return end;
    seen.add(id);
    const next = after.get(id) ?? [];
    const v = next.length ? Math.min(...next.map((n) => latestOf(n, seen) - duration(n)), ...(toward.includes(id) ? [end] : [])) : end;
    lf.set(id, v);
    return v;
  };
  const step = (id: string): PathStep => ({ key: keyOf(id), finish: dayAt(ef.get(id)!), slack: Math.max(0, round1(latestOf(id) - ef.get(id)!)) });
  const slack = [...nodes].map(step).sort((a, b) => a.slack - b.slack || a.finish.localeCompare(b.finish) || a.key.localeCompare(b.key));
  const path: string[] = [];
  let at = [...toward].sort((a, b) => ef.get(b)! - ef.get(a)!)[0];
  while (at !== undefined && !path.includes(at)) {
    path.unshift(at);
    const start = ef.get(at)! - duration(at);
    at = (deps.get(at) ?? []).filter((d) => nodes.has(d) && Math.abs(ef.get(d)! - start) < 1e-6 && ef.get(d)! > 0).sort((a, b) => ef.get(b)! - ef.get(a)!)[0];
  }
  return { path: path.map(step), slack };
}
