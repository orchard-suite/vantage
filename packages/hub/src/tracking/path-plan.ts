/**
 * The path to an item's done (VAN-3182), worked out with no read: every
 * step that must finish first, in the lines the lineup lays out
 * (VAN-3165). A line takes its steps in the lineup, as many at once as its
 * start limit, and its started items first; lines run side by side. An item
 * ahead in the line that is skipped now (blocked, held, or asked) does not
 * stand before it. Every wait is followed into the line that holds it. Steps
 * only a person takes, and waits outside the hub, are named apart and take
 * no time, and only for work the item cannot finish without: its own parts,
 * what they wait on, and the started items that fill a line it must run in.
 * An item that is only ahead in a line delays it and blocks nothing, so its
 * question or its gate is not the reader's step. path.ts reads the facts
 * and calls it.
 */
import type { ScheduleTime } from '@vantage/layout';

/** What an item waits on and is not closed: another item, a record or clash to rule (held: it holds work on its ground, VAN-0025), or a ticket or run outside the hub. */
export type PathWait = { readonly kind: 'item'; readonly id: string } | { readonly kind: 'record'; readonly name: string; readonly held?: true } | { readonly kind: 'outside'; readonly name: string };

/** An item as the path reads it. */
export interface PathItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly state: string;
  readonly open: boolean;
  /** Under way or paused: it holds a place in its line's limit. */
  readonly started: boolean;
  readonly size?: string;
  readonly time: ScheduleTime;
  /** The people who hold it by hand, by name. */
  readonly holder?: string;
  /** Who owns it: the one who starts it where nothing else does. */
  readonly owner?: { readonly kind: 'user' | 'team'; readonly id: string };
  readonly asked: boolean;
  /** What it asks is a step someone does, never an answer. */
  readonly step?: boolean;
  /** It stands in a state whose way out is an approval, a check, or a review by someone else (VAN-3152). */
  readonly gate: boolean;
  /** The day it starts, when that is still to come. */
  readonly day?: string;
  readonly waits: readonly PathWait[];
  /** Its open parts with no open part of their own, by id; empty for an item that is itself the work. */
  readonly leaves: readonly string[];
  readonly visible: boolean;
  /** A builder takes it, and the reader may hand it out. */
  readonly takes?: true;
  /** Their press asks someone who may start builders there (VAN-2045). */
  readonly asks?: true;
}

/** One line of work in the lineup: an initiative and its parts, or the work of a kind under none. */
export interface PathLine {
  readonly id: string;
  readonly top?: { readonly key: string; readonly title: string; readonly workspace: string };
  /** For work under no initiative: the name of the kind whose line it is. */
  readonly kind?: string;
  readonly running: boolean;
  /** Its items with no open part, in the lineup. */
  readonly leaves: readonly string[];
}

export interface PathInput {
  readonly target: string;
  readonly items: ReadonlyMap<string, PathItem>;
  readonly lines: readonly PathLine[];
  /** Builders at once over the work, when a limit is set: the most a line runs at a time (VAN-3211). */
  readonly builders?: number;
  /** It starts on a day ahead, so work that has every builder today is not in its way. */
  readonly later?: true;
}

/** Why a step is on the path: the item itself, one of its parts, ahead of a step in its line, started in a step's line, or waited on. */
export type StepWhy = 'target' | 'part' | 'ahead' | 'started' | 'wait';
const RANK: Record<StepWhy, number> = { target: 0, part: 1, wait: 2, started: 3, ahead: 4 };

export interface PathStep {
  readonly id: string;
  readonly why: StepWhy;
  /** For a wait: the step that waits on it. */
  readonly by?: string;
  /** The item cannot finish without it: the item, a part, what they wait on, or a started item that holds the only slots of a line they run in. */
  readonly need: boolean;
  /** Minutes of agent time from now until it ends, likely and late. */
  readonly likely: number;
  readonly late: number;
}

export interface PathLane {
  /** None for an item in no line of the lineup. */
  readonly line?: PathLine;
  readonly steps: readonly PathStep[];
  /** Items ahead of a step in the line that the lineup passes over now, and why. */
  readonly skipped: readonly { readonly id: string; readonly why: string }[];
}

/** A step only a person takes, before the lanes it holds can move. */
export type PersonStep =
  | { readonly kind: 'handout'; readonly line: PathLine }
  | { readonly kind: 'question'; readonly id: string; /** It is a step someone does. */ readonly step?: true }
  | { readonly kind: 'record'; readonly name: string; readonly for: string; readonly held?: true }
  | { readonly kind: 'held'; readonly id: string; readonly by: string }
  | { readonly kind: 'day'; readonly id: string; readonly day: string }
  | { readonly kind: 'gate'; readonly id: string };

/** An act past the person steps that would start a step sooner: place it first in its line. The path takes none. */
export interface FastAct {
  readonly id: string;
  readonly line: PathLine;
  /** How many steps ahead of it in its line it would pass. */
  readonly ahead: number;
}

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
  /** Steps it needs with no size, drawn at a default time. */
  readonly unsized: readonly string[];
}

/**
 * What the target cannot finish without: its open leaves, everything they
 * wait on, and, when started work takes every builder, that work and what
 * it waits on. An item only ahead in a line is not here: no line holds a
 * start, and only builders at once and spend do (VAN-3211).
 */
export function neededOf(target: string, items: ReadonlyMap<string, PathItem>, builders?: number): Set<string> {
  const need = new Set<string>();
  const seen = new Set<string>();
  const walk = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const it = items.get(id);
    if (!it || !it.open) return;
    if (it.leaves.length) return it.leaves.forEach(walk);
    need.add(id);
    for (const w of it.waits) if (w.kind === 'item') walk(w.id);
  };
  walk(target);
  const started = [...items].filter(([, it]) => it.open && it.started && !it.leaves.length).map(([id]) => id);
  if (builders !== undefined && started.length >= builders && [...need].some((id) => !items.get(id)!.started)) started.forEach(walk);
  return need;
}

/** Why the lineup passes over an item now, or nothing when it would take it in its turn (next.ts). */
export function skipWhy(it: PathItem): string | undefined {
  if (it.holder) return `held by ${it.holder}`;
  if (it.waits.length) return 'waits on another item, a record, or a ticket';
  if (it.asked) return it.step ? 'waits for a person to do its step' : 'waits on the answer to its question';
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
  const need = neededOf(input.target, items, input.later ? undefined : input.builders);

  const why = new Map<string, StepWhy>();
  const by = new Map<string, string>();
  const skipped = new Map<string, Map<string, string>>();
  const person: PersonStep[] = [];
  const personSeen = new Set<string>();
  const outside: { name: string; for: string }[] = [];
  const followed = new Set<string>();
  const resolved = new Set<string>();
  // A step keeps its strongest why: an item the target needs done is never only ahead of another.
  const step = (id: string, w: StepWhy): void => {
    const had = why.get(id);
    if (had === undefined || RANK[w] < RANK[had]) why.set(id, w);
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
    for (const w of it.waits) if (w.kind === 'item') resolve(w.id, 'wait', id);
    // What only delays the item is no step of the reader's.
    if (!need.has(id)) return;
    if (it.asked) say({ kind: 'question', id, ...(it.step ? { step: true as const } : {}) }, `q:${id}`);
    if (it.holder && !it.started) say({ kind: 'held', id, by: it.holder }, `h:${id}`);
    if (it.day) say({ kind: 'day', id, day: it.day }, `d:${id}`);
    if (it.gate) say({ kind: 'gate', id }, `g:${id}`);
    for (const w of it.waits) {
      if (w.kind === 'item') continue;
      if (w.kind === 'record') say({ kind: 'record', name: w.name, for: id, ...(w.held ? { held: true as const } : {}) }, `r:${w.name}:${id}`);
      else outside.push({ name: w.name, for: id });
    }
  };
  /** An item that must be done: itself, or each of its open leaves, with what stands before each in its line. */
  const resolve = (id: string, w: StepWhy, waiter?: string): void => {
    // Reached before as what another step waits on: the target's own part is its work, never something that stands before it.
    if (resolved.has(id)) return why.has(id) ? step(id, w) : undefined;
    resolved.add(id);
    const it = items.get(id);
    if (!it || !it.open) return;
    if (it.leaves.length) {
      for (const leaf of it.leaves) resolve(leaf, w === 'target' ? 'part' : w, waiter);
      return;
    }
    step(id, w);
    if (waiter && !by.has(id)) by.set(id, waiter);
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
  for (const g of byLine.values()) if (g.line && !g.line.running && g.ids.some((id) => need.has(id) && !items.get(id)!.started)) say({ kind: 'handout', line: g.line }, `l:${g.line.id}`);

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
  // A lane takes, each time a slot frees, the first step in its order that may start soonest: the lineup passes over a step
  // that still waits, so a free step behind it goes first. Waits across lanes settle over a few rounds.
  const rounds = Math.min(why.size + 2, 64);
  for (let r = 0; r < rounds; r++) {
    let moved = false;
    for (const g of byLine.values()) {
      const width = input.builders ?? g.ids.length;
      const slots: { likely: number; late: number; last?: string }[] = Array.from({ length: Math.max(1, width) }, () => ({ likely: 0, late: 0 }));
      const left = [...g.ids];
      const ran: string[] = [];
      while (left.length) {
        const slot = slots.reduce((a, b) => (b.likely < a.likely ? b : a));
        let pick = 0;
        let best = { at: Infinity, late: 0, from: undefined as string | undefined };
        left.forEach((id, i) => {
          let dep = { likely: 0, late: 0, from: undefined as string | undefined };
          for (const w of items.get(id)!.waits)
            if (w.kind === 'item') {
              const e = endOf(w.id);
              dep = e.likely > dep.likely ? { likely: e.likely, late: Math.max(dep.late, e.late), from: e.from } : { ...dep, late: Math.max(dep.late, e.late) };
            }
          const at = Math.max(slot.likely, dep.likely);
          if (at < best.at) {
            pick = i;
            best = { at, late: Math.max(slot.late, dep.late), from: dep.likely > slot.likely ? dep.from : slot.last };
          }
        });
        const id = left.splice(pick, 1)[0]!;
        const it = items.get(id)!;
        const next = { likely: best.at + it.time.likely, late: best.late + it.time.late, ...(best.from ? { prev: best.from } : {}) };
        const was = ends.get(id);
        if (!was || was.likely !== next.likely || was.late !== next.late) moved = true;
        ends.set(id, next);
        slot.likely = next.likely;
        slot.late = next.late;
        slot.last = id;
        ran.push(id);
      }
      g.ids = ran;
    }
    if (!moved) break;
  }

  const fin = endOf(input.target);
  const chain: string[] = [];
  for (let at: string | undefined = fin.from, guard = 0; at && guard <= why.size; at = ends.get(at)?.prev, guard++) chain.unshift(at);

  const lanes: PathLane[] = [...byLine.values()].map((g) => ({
    ...(g.line ? { line: g.line } : {}),
    steps: g.ids.map((id) => ({ id, why: why.get(id)!, need: need.has(id), ...(by.has(id) ? { by: by.get(id)! } : {}), likely: ends.get(id)?.likely ?? 0, late: ends.get(id)?.late ?? 0 })),
    // A step the lineup passes over now still runs once its wait ends: it is a step, not passed over.
    skipped: g.line ? [...(skipped.get(g.line.id) ?? new Map<string, string>())].filter(([id]) => !why.has(id)).map(([id, w]) => ({ id, why: w })) : [],
  }));
  const own = (l: PathLane): number => Number(l.steps.some((s) => s.why === 'target' || s.why === 'part'));
  lanes.sort((a, b) => own(b) - own(a));

  const fast: FastAct[] = [];
  for (const l of lanes) {
    if (!l.line) continue;
    for (const s of l.steps) {
      if (s.why !== 'target' && s.why !== 'part' && s.why !== 'wait') continue;
      const ahead = l.steps.filter((x) => x.why === 'ahead' && l.line!.leaves.indexOf(x.id) < l.line!.leaves.indexOf(s.id)).length;
      if (ahead) fast.push({ id: s.id, line: l.line, ahead });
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
    unsized: all.filter((id) => need.has(id) && !items.get(id)!.size),
  };
}
