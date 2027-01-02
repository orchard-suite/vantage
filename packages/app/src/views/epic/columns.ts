/**
 * Which epics a picture of the plan gives a column of their own, and which
 * stand together as a count (VAN-3181). Nothing leaves the picture: an
 * epic with no column of its own is in the count between its neighbors.
 * What links to the epic in view keeps its column longest.
 */
import type { Plan } from './plan.ts';

export interface One {
  readonly k: string;
}
export interface Run {
  readonly run: readonly string[];
  readonly label?: string;
  /** What it counts is on the epic's way. */
  readonly on?: true;
}
export type Column = One | Run;
export const isRun = (c: Column): c is Run => 'run' in c;
export const keysOf = (c: Column): readonly string[] => (isRun(c) ? c.run : [c.k]);

/** The room a column needs in the program's picture. */
export function roomOf(p: Plan, c: Column): number {
  if (isRun(c)) return p.sum(c.run) > 60 ? 76 : 46;
  const n = p.node(c.k).name.length;
  return Math.max(c.k === p.here ? 74 : 54, p.wordy(c.k) + 10, n > 60 ? 140 : n > 20 ? 104 : 0);
}

/** What comes right before the epic and right after it, and the others of its program that work in the same areas. */
export function nearColumns(p: Plan, w: number): Column[] {
  const { g, here } = p;
  const a = [...g.afterOf(here)].sort((x, y) => Number(g.held(here, x)) - Number(g.held(here, y)) || g.byPlan(x, y));
  const b = [...g.beforeOf(here)].sort((x, y) => Number(g.held(y, here)) - Number(g.held(x, here)) || g.byPlan(x, y));
  const [before, after]: [string[], string[]] = [[], []];
  const room = Math.max(3, Math.floor((w - 180) / 150));
  while (a.length + b.length + 1 > room) {
    if (a.length > b.length) before.push(a.shift()!);
    else after.push(b.pop()!);
  }
  const shown = [...a, here, ...b];
  const seen = new Set([...shown, ...before, ...after]);
  const areas = p.areasOf(shown.filter((k) => !p.away(k)));
  const near = p.mine.filter((k) => !seen.has(k) && p.parts(k).some((x) => x.area && areas.has(x.area)));
  return [
    ...(before.length ? [{ run: before, label: 'more before it', on: true as const }] : []),
    ...[...g.inOrder(a), here, ...g.inOrder(b)].map((k) => ({ k })),
    ...(after.length ? [{ run: after, label: 'more wait on it', on: true as const }] : []),
    ...(near.length ? [{ run: near, label: 'others in these areas' }] : []),
  ];
}

/** The whole program in the order it runs, with the epics of other programs on the way at its ends. */
export function programColumns(p: Plan, w: number): Column[] {
  const { g, here } = p;
  // The ones of a program stand together.
  const together = (ks: readonly string[]): string[] => {
    const order = g.inOrder(ks);
    const last = new Map(order.map((k, i) => [p.node(k).space, i]));
    return order.sort((a, b) => last.get(p.node(a).space)! - last.get(p.node(b).space)!);
  };
  const all = [...together(p.foreign.filter((k) => g.up.has(k))), ...p.mine, ...together(p.foreign.filter((k) => g.down.has(k)))];
  const h = all.indexOf(here);
  const [before, after] = [g.longest('before'), g.longest('after')];
  const far = (k: string): number => {
    if (k === here) return -1;
    if (g.held(here, k) || g.held(k, here)) return 0;
    if (g.afterOf(here).includes(k) || g.beforeOf(here).includes(k)) return 1;
    const on = Math.max(before.indexOf(k), after.indexOf(k));
    const off = Math.abs(all.indexOf(k) - h);
    return on >= 0 ? 10 + on : g.path.has(k) ? 300 + off : 600 + off;
  };
  const folds = [...all].sort((a, b) => far(b) - far(a));
  const gone = new Set<string>();
  const make = (): Column[] => {
    const runs: (One | { run: string[] })[] = [];
    for (const k of all) {
      const l = runs.at(-1);
      if (!gone.has(k)) runs.push({ k });
      else if (l && 'run' in l && p.node(l.run[0]!).space === p.node(k).space) l.run.push(k);
      else runs.push({ run: [k] });
    }
    return runs.map((c): Column => {
      if (!isRun(c)) return c;
      const first = c.run[0]!;
      if (c.run.length === 1 && roomOf(p, { k: first }) < 75) return { k: first };
      return p.away(first) ? { ...c, label: `in ${p.node(first).program}` } : c;
    });
  };
  let out = make();
  while (out.reduce((n, c) => n + roomOf(p, c), 0) > w && gone.size < folds.length - 1) {
    gone.add(folds[gone.size]!);
    out = make();
  }
  return out;
}

/** The program down a phone's screen: what is linked keeps a row, then what stands nearest. */
export function phoneColumns(p: Plan): Column[] {
  const { g, here } = p;
  const all = [...g.inOrder(p.foreign.filter((k) => g.up.has(k))), ...p.mine, ...g.inOrder(p.foreign.filter((k) => g.down.has(k)))];
  const h = all.indexOf(here);
  const trunk = trunkOf(p);
  const kept = all.length <= 9 ? all : [...all].sort((a, b) => Number(trunk.has(b)) - Number(trunk.has(a)) || Number(g.path.has(b)) - Number(g.path.has(a)) || Math.abs(all.indexOf(a) - h) - Math.abs(all.indexOf(b) - h)).slice(0, 7);
  const keep = new Set(kept);
  const runs: (One | { run: string[] })[] = [];
  for (const k of all) {
    const l = runs.at(-1);
    if (keep.has(k)) runs.push({ k });
    else if (l && 'run' in l) l.run.push(k);
    else runs.push({ run: [k] });
  }
  return runs.map((c) => ('run' in c && c.run.length === 1 ? { k: c.run[0]! } : c));
}

/** The longest way through the epic in view, the one a picture draws whole. */
export const trunkOf = (p: Plan): Set<string> => new Set([p.here, ...p.g.longest('before'), ...p.g.longest('after')]);
