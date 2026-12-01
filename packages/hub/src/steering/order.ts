/**
 * The order the queue offers steered work in (VAN-3086), as one pure rule
 * over the items an agent may take. A program below its floor goes first;
 * then the lineup of the nearest steering scope, in order; then the rest by
 * rotation, the program served longest ago first. A program at its cap at
 * any steering scope above is skipped for new work. Each item picked counts
 * as served and, when it is new work, as one more in progress, so a list of
 * five reads the way five claims in a row would go.
 */
import { seatKey, type Seat } from './rules.ts';

export interface Candidate {
  readonly id: string;
  /** In progress already: taking it adds nothing in flight, so no cap holds it back. */
  readonly started: boolean;
  /** Held for this agent to resume (VAN-3080): always first, as before. */
  readonly resume: boolean;
  /** Each steering scope above it, nearest first. Empty for an item no scope steers. */
  readonly seats: readonly Seat[];
  /** Its place in its nearest steering scope's lineup, or its own when an item above it is lined up. */
  readonly lineup?: number;
}

/** What one program carries, by seat key. */
export interface ProgramLoad {
  readonly cap?: number;
  readonly floor?: number;
  /** Items in progress or under a live claim now. */
  readonly load: number;
  /** The newest claim on one of its items, as epoch ms; 0 for never. */
  readonly served: number;
}

export interface Steered<T extends Candidate> {
  /** The items to offer, in order, at most the limit. */
  readonly picked: readonly T[];
  /** The items held back now because a program they sit in is at its cap. */
  readonly held: number;
}

/** New work in a program that is at its cap at any steering scope above it. */
function capped(c: Candidate, load: ReadonlyMap<string, number>, programs: ReadonlyMap<string, ProgramLoad>): boolean {
  if (c.started) return false;
  return c.seats.some((s) => {
    if (s.program === undefined) return false;
    const cap = programs.get(seatKey(s))?.cap;
    return cap !== undefined && (load.get(seatKey(s)) ?? 0) >= cap;
  });
}

/** Candidates come oldest first; the answer keeps that order only to break a tie. */
export function steer<T extends Candidate>(candidates: readonly T[], programs: ReadonlyMap<string, ProgramLoad>, limit: number): Steered<T> {
  const load = new Map([...programs].map(([k, p]) => [k, p.load]));
  const served = new Map([...programs].map(([k, p]) => [k, p.served]));
  const held = candidates.filter((c) => !c.resume && capped(c, load, programs)).length;
  const picked: T[] = [];
  let clock = Date.now();
  const take = (c: T): void => {
    picked.push(c);
    clock += 1;
    for (const s of c.seats) {
      const k = seatKey(s);
      if (!c.started) load.set(k, (load.get(k) ?? 0) + 1);
    }
    served.set(c.seats[0] ? seatKey(c.seats[0]) : '', clock);
  };
  const pool = candidates.map((c, i) => ({ c, i }));
  for (const x of pool.filter((x) => x.c.resume)) if (picked.length < limit) take(x.c);
  let rest = pool.filter((x) => !x.c.resume);
  while (picked.length < limit) {
    const open = rest.filter((x) => !capped(x.c, load, programs));
    if (!open.length) break;
    const below = open.filter((x) => {
      const s = x.c.seats[0];
      const p = s?.program !== undefined ? programs.get(seatKey(s)) : undefined;
      return p?.floor !== undefined && (load.get(seatKey(s!)) ?? 0) < p.floor;
    });
    const from = below.length ? below : open;
    const rank = (x: (typeof pool)[number]): readonly number[] => [x.c.lineup ?? Number.POSITIVE_INFINITY, served.get(x.c.seats[0] ? seatKey(x.c.seats[0]) : '') ?? 0, x.i];
    const best = from.reduce((a, b) => {
      const [ra, rb] = [rank(a), rank(b)];
      for (let n = 0; n < ra.length; n++) if (ra[n] !== rb[n]) return ra[n]! < rb[n]! ? a : b;
      return a;
    });
    take(best.c);
    rest = rest.filter((x) => x !== best);
  }
  return { picked, held };
}
