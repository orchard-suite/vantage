/**
 * What the shape of the graph says of a claim (VAN-3221): which reasons
 * are out of date, how many roads that share nothing hold it up, where its
 * chains end, and what is left of it when something it rests on is false.
 * It is all worked out from the lines, and none of it is a score.
 */
import type { Line } from './lines.ts';
import type { Why } from './moved.ts';
import { HUB_KINDS } from './source.ts';

export interface GraphLine extends Line {
  /** Why what it rests on is not as it was judged; absent while it is. */
  readonly why?: Why;
}

export interface Graph {
  /** The lines of each claim, by its id. */
  readonly lines: ReadonlyMap<string, readonly GraphLine[]>;
  /** What each thing holds inside it: a page its sections. */
  readonly parts: ReadonlyMap<string, readonly string[]>;
  /** The page each section is in. */
  readonly pageOf: ReadonlyMap<string, string>;
  /** False when there was more than one read weighs. */
  readonly whole: boolean;
}

/** The thing of the hub a line rests on, which may rest on something in turn. */
export const under = (l: Line): string | undefined => (l.source !== null && HUB_KINDS.includes(l.source_kind!) ? l.source : undefined);

/** How a claim went out of date: the line that moved, and the claims between, from the one asked about down to the one that holds the line. */
export interface Stale {
  readonly line: GraphLine;
  readonly path: readonly string[];
}

/** Every claim out of date, with the nearest reason that moved. It passes up only by a line that rests on what moved. */
export function staleOf(g: Graph): Map<string, Stale> {
  const out = new Map<string, Stale>();
  const up = new Map<string, string[]>();
  const over = (id: string, claim: string): void => void (up.get(id) ?? up.set(id, []).get(id)!).push(claim);
  for (const [claim, lines] of g.lines) for (const l of lines) if (under(l) && under(l) !== claim) over(under(l)!, claim);
  for (const [home, parts] of g.parts) for (const p of parts) over(p, home);
  let edge: string[] = [];
  for (const [claim, lines] of g.lines) {
    const line = lines.find((l) => l.why);
    if (line) edge.push(claim), out.set(claim, { line, path: [claim] });
  }
  while (edge.length) {
    const next: string[] = [];
    for (const id of edge)
      for (const claim of up.get(id) ?? []) {
        if (out.has(claim)) continue;
        const from = out.get(id)!;
        out.set(claim, { line: from.line, path: [claim, ...from.path] });
        next.push(claim);
      }
    edge = next;
  }
  return out;
}

/** Whether a line still holds as it was judged, all the way down. */
export const outOfDate = (l: GraphLine, stale: ReadonlyMap<string, Stale>): boolean => l.why !== undefined || (under(l) !== undefined && stale.has(under(l)!));

/** What a line is known by: two lines that share one of these are one road. Words with no source are their writer's, so all of one holder's are one. */
function marks(l: Line, g: Graph): string[] {
  const by = l.by_who ? [`by:${l.by_who.trim().toLowerCase()}`] : [];
  if (l.slot === 'said') return [`said:${l.holder_id}`];
  if (l.source === null) return by.length ? by : [`own:${l.holder_id}`];
  const id = l.source_kind === 'web' ? l.source.replace(/#.*$/, '').replace(/\/$/, '') : (g.pageOf.get(l.source) ?? l.source);
  // A watched entity is one of its source's, and only the key says which.
  return [...by, l.source_kind === 'entity' ? `entity:${id}:${l.part}` : `${under(l) ? 'hub' : l.source_kind}:${id}`];
}

/** Everything a line leans on, its own marks and those of all that is under it; `round` when the chain comes back to the claim it holds up. */
function grounds(g: Graph, l: GraphLine): { marks: Set<string>; round: boolean } {
  const out = new Set(marks(l, g));
  const seen = new Set<string>();
  const queue = under(l) ? [under(l)!] : [];
  while (queue.length) {
    const id = queue.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const x of g.lines.get(id) ?? []) {
      for (const m of marks(x, g)) out.add(m);
      if (under(x)) queue.push(under(x)!);
    }
    queue.push(...(g.parts.get(id) ?? []));
  }
  return { marks: out, round: seen.has(l.claim) };
}

/** Lines of a claim that share a source or an author somewhere below: one road to it, however many they are. */
export interface Road {
  readonly lines: readonly GraphLine[];
  /** What two of its lines share, as `kind:id`; absent for a road of one line. */
  readonly shared?: string;
}

/** The roads that hold a claim up, of the lines given. A chain that comes back to the claim is none. */
export function roadsOf(g: Graph, lines: readonly GraphLine[]): Road[] {
  let roads: { lines: GraphLine[]; marks: Set<string>; shared?: string }[] = [];
  for (const line of lines) {
    const at = grounds(g, line);
    if (at.round) continue;
    const mine = { lines: [line], marks: at.marks, shared: undefined as string | undefined };
    const apart: typeof roads = [];
    for (const r of roads) {
      const shared = [...r.marks].find((m) => mine.marks.has(m));
      if (shared === undefined) apart.push(r);
      else {
        mine.lines.unshift(...r.lines);
        for (const m of r.marks) mine.marks.add(m);
        mine.shared = r.shared ?? shared;
      }
    }
    roads = [...apart, mine.shared === undefined ? { lines: mine.lines, marks: mine.marks } : { ...mine, shared: mine.shared }];
  }
  return roads.map((r) => ({ lines: r.lines, ...(r.shared ? { shared: r.shared } : {}) }));
}

/** Where the chains under a claim end. */
export type End = 'axiom' | 'observation' | 'assumption' | 'said' | 'words' | 'web' | 'code' | 'entity' | 'standard' | 'bare';

/** How many ends of each kind the lines come down to; `bare` is a thing of the hub that says nothing it rests on. */
export function endsOf(g: Graph, lines: readonly GraphLine[]): Map<End, number> {
  const ends = new Map<string, End>();
  const seen = new Set<string>();
  const queue = [...lines];
  while (queue.length) {
    const l = queue.pop()!;
    const key = `${l.holder_id}\0${l.slot}\0${l.place}\0${l.n}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const id = under(l);
    if (id) {
      const below = [...(g.lines.get(id) ?? []), ...(g.parts.get(id) ?? []).flatMap((x) => g.lines.get(x) ?? [])];
      if (below.length) queue.push(...below);
      else ends.set(id, 'bare');
    } else if (l.slot === 'said') ends.set(key, 'said');
    else if (l.leaf) ends.set(key, l.leaf as End);
    else if (l.source !== null) ends.set(`${l.source_kind}:${l.source}:${l.part ?? ''}`, l.source_kind as End);
    else ends.set(key, 'words');
  }
  const out = new Map<End, number>();
  for (const e of ends.values()) out.set(e, (out.get(e) ?? 0) + 1);
  return out;
}

/** What becomes of a claim when something it rests on is false. */
export interface Fate {
  readonly claim: string;
  /** Falls: no reason is left. Weaker: others still hold it up. Asks: an approval rests on it, and its owner looks again. */
  readonly fate: 'falls' | 'weaker' | 'asks';
  /** The lines that are lost. */
  readonly lost: readonly GraphLine[];
  /** The roads left. */
  readonly left: number;
}

/** What breaks when these are false, of the claims given. A claim falls only when no line of it is left, and what falls takes the lines that rest on it. */
export function breaksWith(g: Graph, wrong: ReadonlySet<string>, claims: readonly string[]): Fate[] {
  const fallen = new Set(wrong);
  const lostOf = (id: string): GraphLine[] => (g.lines.get(id) ?? []).filter((l) => l.source !== null && fallen.has(l.source));
  for (let moved = true; moved; ) {
    moved = false;
    for (const id of claims) {
      if (fallen.has(id)) continue;
      const lines = (g.lines.get(id) ?? []).filter((l) => l.slot !== 'pin');
      const lost = lostOf(id).filter((l) => l.slot !== 'pin');
      if (lost.length && lost.length === lines.length) fallen.add(id), (moved = true);
    }
  }
  return claims.flatMap((claim): Fate[] => {
    const lost = wrong.has(claim) ? [] : lostOf(claim);
    if (!lost.length) return [];
    if (fallen.has(claim)) return [{ claim, fate: 'falls', lost, left: 0 }];
    if (lost.every((l) => l.slot === 'pin')) return [{ claim, fate: 'asks', lost, left: 0 }];
    return [{ claim, fate: 'weaker', lost, left: roadsOf(g, g.lines.get(claim)!.filter((l) => l.slot !== 'pin' && !lost.includes(l))).length }];
  });
}
