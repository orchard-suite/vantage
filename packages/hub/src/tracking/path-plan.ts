/**
 * The path to an item's done (VAN-3182), worked out with no read: every
 * step that must finish first, in the lines the one order lays out
 * (VAN-3165). A line takes its steps in the lineup, as many at once as its
 * start limit, and its started items first; lines run side by side. An item
 * ahead in the line that is skipped now (blocked, held, or asked) does not
 * stand before it. Every wait is followed into the line that holds it. Steps
 * only a person takes, and waits outside the hub, are named apart and take
 * no time. path.ts reads the facts and calls it.
 */
import type { ScheduleTime } from '@vantage/layout';

/** What an item waits on and is not closed: another item, a record to rule, or a ticket or run outside the hub. */
export type PathWait = { readonly kind: 'item'; readonly id: string } | { readonly kind: 'record'; readonly name: string } | { readonly kind: 'outside'; readonly name: string };

/** An item as the path reads it. */
export interface PathItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly state: string;
  readonly open: boolean;
  /** Under way or at rest: it holds a place in its line's limit. */
  readonly started: boolean;
  readonly size?: string;
  readonly time: ScheduleTime;
  /** The people who hold it by hand, by name. */
  readonly holder?: string;
  readonly asked: boolean;
  /** The day it starts, when that is still to come. */
  readonly day?: string;
  readonly waits: readonly PathWait[];
  /** Its open parts with no open part of their own, by id; empty for an item that is itself the work. */
  readonly leaves: readonly string[];
  readonly visible: boolean;
}

/** One line of work in the one order: an initiative and its parts, or the work of a kind under none. */
export interface PathLine {
  readonly id: string;
  readonly top?: { readonly key: string; readonly title: string; readonly workspace: string };
  readonly running: boolean;
  /** How many it starts at a time; 0 for no limit. */
  readonly limit: number;
  /** Its items with no open part, in the lineup. */
  readonly leaves: readonly string[];
}

export interface PathInput {
  readonly target: string;
  readonly items: ReadonlyMap<string, PathItem>;
  readonly lines: readonly PathLine[];
}

/** Why a step is on the path. */
export type StepWhy = 'target' | 'ahead' | 'started' | 'wait';

export interface PathStep {
  readonly id: string;
  readonly why: StepWhy;
  /** Minutes of agent time from now until it ends, likely and late. */
  readonly likely: number;
  readonly late: number;
}

export interface PathLane {
  /** None for an item in no line of the one order. */
  readonly line?: PathLine;
  readonly steps: readonly PathStep[];
  /** Items ahead of a step in the line that the lineup passes over now, and why. */
  readonly skipped: readonly { readonly id: string; readonly why: string }[];
}

/** A step only a person takes, before the lanes it holds can move. */
export type PersonStep =
  | { readonly kind: 'handout'; readonly line: PathLine }
  | { readonly kind: 'question'; readonly id: string }
  | { readonly kind: 'record'; readonly name: string; readonly for: string }
  | { readonly kind: 'held'; readonly id: string; readonly by: string }
  | { readonly kind: 'day'; readonly id: string; readonly day: string };

/** An act that would start the item sooner. The path takes none. */
export type FastAct = { readonly kind: 'handout'; readonly line: PathLine } | { readonly kind: 'first'; readonly id: string; readonly line: PathLine; readonly ahead: number };

export interface Path {
  readonly done: boolean;
  readonly lanes: readonly PathLane[];
  readonly person: readonly PersonStep[];
  readonly outside: readonly { readonly name: string; readonly for: string }[];
  /** When the item is done, from now, in agent time. */
  readonly likely: number;
  readonly late: number;
  /** All the work on the path, likely, in agent time. */
  readonly work: number;
  /** The steps that set its finish, first to last. */
  readonly chain: readonly string[];
  readonly fast: readonly FastAct[];
  /** Steps with no size, drawn at a default time. */
  readonly unsized: readonly string[];
}

/** Why the lineup passes over an item now, or nothing when it would take it in its turn (next.ts). */
export function skipWhy(it: PathItem): string | undefined {
  if (it.holder) return `held by ${it.holder}`;
  if (it.waits.length) return 'waits on another item, a record, or a ticket';
  if (it.asked) return 'waits on the answer to its question';
  if (it.day) return `starts ${it.day}`;
  return undefined;
}

/** The path to the target's done. */
export function pathOf(input: PathInput): Path {
  const { items } = input;
  const target = items.get(input.target);
  const none: Path = { done: true, lanes: [], person: [], outside: [], likely: 0, late: 0, work: 0, chain: [], fast: [], unsized: [] };
  if (!target || !target.open) return none;
  const lineOf = new Map<string, PathLine>();
  for (const l of input.lines) for (const id of l.leaves) lineOf.set(id, l);

  const why = new Map<string, StepWhy>();
  const skipped = new Map<string, Map<string, string>>();
  const person: PersonStep[] = [];
  const personSeen = new Set<string>();
  const outside: { name: string; for: string }[] = [];
  const followed = new Set<string>();
  const resolved = new Set<string>();
  const step = (id: string, w: StepWhy): void => {
    if (!why.has(id)) why.set(id, w);
  };
  const say = (s: PersonStep, key: string): void => {
    if (personSeen.has(key)) return;
    personSeen.add(key);
    person.push(s);
  };
  /** Its own gates and waits; the lines its waits stand in are resolved too. */
  const follow = (id: string): void => {
    if (followed.has(id)) return;
    followed.add(id);
    const it = items.get(id);
    if (!it) return;
    if (it.asked) say({ kind: 'question', id }, `q:${id}`);
    if (it.holder && !it.started) say({ kind: 'held', id, by: it.holder }, `h:${id}`);
    if (it.day) say({ kind: 'day', id, day: it.day }, `d:${id}`);
    for (const w of it.waits) {
      if (w.kind === 'item') resolve(w.id, 'wait');
      else if (w.kind === 'record') say({ kind: 'record', name: w.name, for: id }, `r:${w.name}:${id}`);
      else outside.push({ name: w.name, for: id });
    }
  };
  /** An item that must be done: itself, or each of its open leaves, with what stands before each in its line. */
  const resolve = (id: string, w: StepWhy): void => {
    if (resolved.has(id)) return;
    resolved.add(id);
    const it = items.get(id);
    if (!it || !it.open) return;
    if (it.leaves.length) {
      for (const leaf of it.leaves) resolve(leaf, w);
      return;
    }
    step(id, w);
    follow(id);
    const line = lineOf.get(id);
    if (!line) return;
    const at = line.leaves.indexOf(id);
    line.leaves.forEach((other, i) => {
      if (other === id) return;
      const o = items.get(other);
      if (!o) return;
      if (o.started) {
        step(other, 'started');
        follow(other);
      } else if (i < at) {
        const why = skipWhy(o);
        if (why) (skipped.get(line.id) ?? skipped.set(line.id, new Map()).get(line.id)!).set(other, why);
        else {
          step(other, 'ahead');
          follow(other);
        }
      }
    });
  };
  resolve(input.target, 'target');

  // Lanes, each in its line's order: started items first, then the lineup.
  const byLine = new Map<string, { line?: PathLine; ids: string[] }>();
  for (const id of why.keys()) {
    const line = lineOf.get(id);
    const k = line ? line.id : `none:${id}`;
    (byLine.get(k) ?? byLine.set(k, { ...(line ? { line } : {}), ids: [] }).get(k)!).ids.push(id);
  }
  for (const g of byLine.values()) {
    const order = g.line?.leaves ?? [];
    g.ids.sort((a, b) => Number(items.get(b)!.started) - Number(items.get(a)!.started) || order.indexOf(a) - order.indexOf(b));
  }
  for (const g of byLine.values()) if (g.line && !g.line.running && g.ids.some((id) => !items.get(id)!.started)) say({ kind: 'handout', line: g.line }, `l:${g.line.id}`);

  // When each step ends, from now: a lane's slots take its steps in order, and a step waits on what it waits on.
  const ends = new Map<string, { likely: number; late: number; prev?: string }>();
  const endOf = (id: string): { likely: number; late: number; from?: string } => {
    const it = items.get(id);
    if (!it || !it.open) return { likely: 0, late: 0 };
    if (it.leaves.length) {
      let best: { likely: number; late: number; from?: string } = { likely: 0, late: 0 };
      for (const l of it.leaves) {
        const e = endOf(l);
        if (e.likely >= best.likely) best = { likely: e.likely, late: Math.max(best.late, e.late), from: e.from ?? l };
        else best = { ...best, late: Math.max(best.late, e.late) };
      }
      return best;
    }
    const e = ends.get(id);
    return e ? { likely: e.likely, late: e.late, from: id } : { likely: 0, late: 0 };
  };
  const rounds = why.size + 2;
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    for (const g of byLine.values()) {
      const width = g.line && g.line.limit > 0 ? g.line.limit : g.ids.length;
      const slots: { likely: number; late: number; last?: string }[] = Array.from({ length: Math.max(1, width) }, () => ({ likely: 0, late: 0 }));
      for (const id of g.ids) {
        const it = items.get(id)!;
        let dep = { likely: 0, late: 0, from: undefined as string | undefined };
        for (const w of it.waits)
          if (w.kind === 'item') {
            const e = endOf(w.id);
            if (e.likely > dep.likely) dep = { likely: e.likely, late: Math.max(dep.late, e.late), from: e.from };
            else dep = { ...dep, late: Math.max(dep.late, e.late) };
          }
        const slot = slots.reduce((a, b) => (b.likely < a.likely ? b : a));
        const startLikely = Math.max(slot.likely, dep.likely);
        const startLate = Math.max(slot.late, dep.late);
        const next = { likely: startLikely + it.time.likely, late: startLate + it.time.late, ...((dep.likely > slot.likely ? dep.from : slot.last) ? { prev: (dep.likely > slot.likely ? dep.from : slot.last)! } : {}) };
        const was = ends.get(id);
        if (!was || was.likely !== next.likely || was.late !== next.late) moved = true;
        ends.set(id, next);
        slot.likely = next.likely;
        slot.late = next.late;
        slot.last = id;
      }
    }
    if (!moved) break;
  }

  const fin = endOf(input.target);
  const chain: string[] = [];
  for (let at: string | undefined = fin.from, guard = 0; at && guard <= why.size; at = ends.get(at)?.prev, guard++) chain.unshift(at);

  const lanes: PathLane[] = [...byLine.values()].map((g) => ({
    ...(g.line ? { line: g.line } : {}),
    steps: g.ids.map((id) => ({ id, why: why.get(id)!, likely: ends.get(id)?.likely ?? 0, late: ends.get(id)?.late ?? 0 })),
    skipped: g.line ? [...(skipped.get(g.line.id) ?? new Map<string, string>())].map(([id, w]) => ({ id, why: w })) : [],
  }));
  lanes.sort((a, b) => Number(b.steps.some((s) => s.why === 'target')) - Number(a.steps.some((s) => s.why === 'target')));

  const fast: FastAct[] = person.flatMap((s) => (s.kind === 'handout' ? [{ kind: 'handout' as const, line: s.line }] : []));
  for (const l of lanes) {
    if (!l.line) continue;
    for (const s of l.steps) {
      if (s.why !== 'target' && s.why !== 'wait') continue;
      const ahead = l.steps.filter((x) => x.why === 'ahead' && l.line!.leaves.indexOf(x.id) < l.line!.leaves.indexOf(s.id)).length;
      if (ahead) fast.push({ kind: 'first', id: s.id, line: l.line, ahead });
    }
  }

  const all = [...why.keys()];
  return {
    done: false,
    lanes,
    person,
    outside,
    likely: fin.likely,
    late: fin.late,
    work: all.reduce((n, id) => n + items.get(id)!.time.likely, 0),
    chain,
    fast,
    unsized: all.filter((id) => !items.get(id)!.size),
  };
}
