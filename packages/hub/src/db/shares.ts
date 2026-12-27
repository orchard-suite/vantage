/**
 * How the hub's database connections are split among its callers (VAN-3123
 * point 5). The whole hub has one number of connections, worked out from
 * its database's cores, and each process works its own share out from that
 * number and the most processes of each role the hub may run. So the sum
 * the database sees never grows with the processes: a process added takes
 * its share from the others, never from the database. Each process of a
 * role takes the same share, rounded down, so the hub may hold up to one
 * connection a process fewer than its parts; on a database too small for
 * every process's least, each takes its least and the hub says so.
 *
 * A web process splits its share among four kinds of caller: people's
 * pages, agents' calls, check-ins and sources (`in`), and background work
 * (the hub's own loops). Each of the first three has a floor, connections
 * only it may use, and borrows what is free up to the floors of the
 * others; background work in a web process never holds more than one. A
 * worker runs background work alone, on a small fixed share, so a job
 * never takes a connection a person's page is owed.
 */
import type { Area } from '../load/work.ts';

export const KINDS = ['people', 'agents', 'in', 'background'] as const;
export type Kind = (typeof KINDS)[number];

export const ROLES = ['web', 'worker'] as const;
export type Role = (typeof ROLES)[number];

/**
 * Connections the database answers well for each of its cores. A trip to
 * the database spends most of its time on the wire, where a held connection
 * does no work, so a core keeps busy only with several in flight: on the
 * speed bench at 200 people, with every surface loaded, eight for each core
 * left the fewest surfaces past the bar, and three left the most.
 */
export const PER_CORE = 8;

/** Each part of the hub's connections. `shared` is the web processes' room that people, agents, and check-ins borrow. */
const PARTS = { people: 0.3, agents: 0.15, in: 0.15, shared: 0.15, worker: 0.25 } as const;

/** The fewest connections a worker holds: its passes and its jobs take turns on it. */
const WORKER_LEAST = 1;

/** One process's connections, and how its callers share them. */
export interface Share {
  readonly max: number;
  /** Connections only that kind may use. */
  readonly floors: Readonly<Record<Kind, number>>;
  /** The most that kind may hold at once. */
  readonly ceilings: Readonly<Record<Kind, number>>;
}

/** The kind of caller a piece of work is: a wait on purpose (a long poll, a live stream) is a person's. */
export function kindOf(area: Area | undefined): Kind {
  if (area === 'people' || area === 'idle') return 'people';
  if (area === 'agents' || area === 'in') return area;
  return 'background';
}

const zero = (): Record<Kind, number> => ({ people: 0, agents: 0, in: 0, background: 0 });

/** One role's connections in one process, before any are shared. */
function partOf(total: number, processes: Readonly<Record<Role, number>>, role: Role): { floors: Record<Kind, number>; room: number; background: number } {
  const each = (part: number, least: number): number => Math.max(least, Math.floor((total * part) / Math.max(1, processes[role])));
  const floors = zero();
  if (role === 'web') {
    floors.people = each(PARTS.people, 1);
    floors.agents = each(PARTS.agents, 1);
    floors.in = each(PARTS.in, 1);
    return { floors, room: each(PARTS.shared, 1), background: 1 };
  }
  floors.background = each(PARTS.worker, WORKER_LEAST);
  return { floors, room: 0, background: floors.background };
}

/**
 * The share of a process that plays `roles` (one, or both when a web runs
 * its worker itself), on a database of `cores`, in a hub that
 * runs at most `processes` of each role.
 */
export function shareOf(cores: number, processes: Readonly<Record<Role, number>>, roles: readonly Role[]): Share {
  const total = cores * PER_CORE;
  const floors = zero();
  let room = 0;
  let background = 0;
  for (const role of roles) {
    const p = partOf(total, processes, role);
    for (const k of KINDS) floors[k] += p.floors[k];
    room += p.room;
    background += p.background;
  }
  const max = KINDS.reduce((s, k) => s + floors[k], room);
  const ceilings = zero();
  for (const k of KINDS) ceilings[k] = k === 'background' ? Math.max(background, floors.background) : max - KINDS.reduce((s, j) => (j === k ? s : s + floors[j]), 0);
  return { max, floors, ceilings };
}

/** What the database sees from the whole hub at its most: each role's share, times the most processes of it. */
export function hubTotal(cores: number, processes: Readonly<Record<Role, number>>): number {
  return ROLES.reduce((s, r) => s + (processes[r] > 0 ? processes[r] * shareOf(cores, processes, [r]).max : 0), 0);
}
