/**
 * The piece of work running now (VAN-3107): a request, an agent tool call,
 * or a job, carried through the async context so the database, the file
 * store, the render pool, search, and outbound calls each add their time to
 * it without being handed it. A part timed inside another part is the outer
 * part's time, so no millisecond counts twice.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Principal } from '../auth/principal.ts';
import type { Loader } from './loader.ts';
import type { Holding } from '../shared/held.ts';

/** The kinds of work the hub's time is split into; `loops` is the hub's own passes (a timer, a listener, a start-up pass), and `idle` is time spent waiting on purpose (a long poll, a live stream), never counted as the hub's. */
export type Area = 'people' | 'agents' | 'in' | 'jobs' | 'loops' | 'idle';
export const AREAS = ['people', 'agents', 'in', 'jobs', 'loops'] as const satisfies readonly Area[];

/** Where a piece of work's time goes; `own` is what is left, the hub's own code. */
/** `pool` is time a statement waited for a free database connection; `db` is the rest of it. */
export const PARTS = ['db', 'pool', 'files', 'render', 'search', 'outbound'] as const;
export type Part = (typeof PARTS)[number];

export interface PartSum {
  calls: number;
  ms: number;
  rows: number;
}

/** What a part's time went to within one piece of work: a statement's text as the code sends it (its values are parameters), a host, a file store operation, a kind of drawing, or a named step of the hub's own code. */
export interface DetailSum {
  calls: number;
  ms: number;
  rows: number;
}

/** The most distinct details one piece of work keeps; a job with more keeps the first ones, and the rest count under its part alone. */
const DETAILS_HELD = 64;

/** Counts one part as it ends: its time less its wait for a database connection, the rows it answered, what it was, and that wait. */
export type PartSink = (p: Part | 'own', ms: number, rows: number, detail: string | undefined, waited: number) => void;

/**
 * The time at least one part was running. Parts sent side by side overlap,
 * so their sum passes the time they took, and taking the sum from the whole
 * hides the hub's own code behind them; this counts each moment once.
 */
export class Waits {
  private open = 0;
  private since = 0;
  private ms = 0;

  begin(now: number): void {
    if (this.open++ === 0) this.since = now;
  }

  end(now: number): void {
    if (--this.open === 0) this.ms += now - this.since;
  }

  /** Up to `now`, a part still running included. */
  until(now: number): number {
    return this.ms + (this.open > 0 ? now - this.since : 0);
  }
}

export interface Work {
  /** What the work is, as its parts are counted under it: a route (`GET /x`), `tool:<name>`, `job:<kind>`, `loop:<name>`, or `listen:<channel>`. */
  name: string;
  area: Area;
  /** Who asked, as callerOf names it; `hub` for a job. */
  caller: string;
  /** Who the item events it writes count against: a caller that is not a person or an agent, `connector:<id>` for a connector's ingest, or the hub's own `people`, `agents`, and `hub`. */
  source: string;
  /** The organization the work is for, once known: budgets are an organization's. */
  org?: string;
  readonly parts: Record<Part, PartSum>;
  /** When any of its parts ran: what is left of its time is the hub's own. */
  readonly waits: Waits;
  /** Its trips to the database, inside any part (VAN-3123 point 6): what it sends in one turn of the event loop goes in one (db/lanes.ts). */
  trips: number;
  /** What each part's time went to, by the part and the detail with a tab between, so the work's time reads down to the statement. */
  details?: Map<string, DetailSum>;
  /** Set once the work is counted. A part timed after that is not its own (a timer it armed, a stream it left open): it counts as work with no name, unless the work counts as it goes. */
  ended?: boolean;
  /** A loop's work counts each part as it ends, so what a pass starts and does not wait for still counts under its name. */
  live?: PartSink;
  /** The time of loops that ran inside this loop's pass and counted themselves. */
  nested?: number;
  /** The request's loader (loader.ts): each read it asks for once. A pass's unit that reads as a request does has one too (load.ts `reads`); a job has none, so a long job reads afresh. */
  loader?: Loader;
  /** The facts every request shares, as its process holds them (shared/held.ts); set beside the loader. */
  holding?: Holding;
  /** The newest feed position the caller is known to have written: what their browser said they wrote, raised by each event this work writes. A read model a read uses waits for it (VAN-3123). */
  wrote?: number;
  /** Each item the work wrote an event to, and the feed position of its last: a save works their kept facts out before it answers (tracking/item-facts.ts). */
  items?: Map<string, number>;
  /** Told of each item event the work writes, before it is written: the budgets refuse here. */
  readonly onWrite?: (work: Work, createdIn: string | undefined) => void;
}

interface Frame {
  readonly work?: Work;
  /** The part being timed now, when one is. */
  readonly inside?: Part;
  /** How long the part being timed waited for a database connection. */
  waited: number;
  /** The named step of the hub's own code running now: when the parts inside it ran. */
  readonly step?: Waits;
}

const store = new AsyncLocalStorage<Frame>();

export function newWork(name: string, area: Area, caller: string, source: string, onWrite?: Work['onWrite']): Work {
  const parts = Object.fromEntries(PARTS.map((p) => [p, { calls: 0, ms: 0, rows: 0 }])) as Record<Part, PartSum>;
  return { name, area, caller, source, parts, waits: new Waits(), trips: 0, ...(onWrite ? { onWrite } : {}) };
}

export function within<T>(work: Work, fn: () => T): T {
  return store.run({ work, waited: 0 }, fn);
}

export function currentWork(): Work | undefined {
  return store.getStore()?.work;
}

/**
 * Counts the trips of one way to the database, as the database layer
 * sends them (db/lanes.ts): a statement the work running now sends joins
 * the trip open, one it sent in this turn of the event loop and has not
 * had every answer to, and starts a trip when none is. A transaction is
 * a way of its own, on its own connection.
 */
export function tripper(): <T>(fn: () => Promise<T>) => Promise<T> {
  const open = new WeakMap<Work, { n: number }>();
  return async (fn) => {
    const work = store.getStore()?.work;
    if (!work || (work.ended && !work.live)) return fn();
    let trip = open.get(work);
    if (!trip) {
      const t = (trip = { n: 0 });
      open.set(work, t);
      work.trips++;
      setImmediate(() => open.get(work) === t && open.delete(work));
    }
    trip.n++;
    try {
      return await fn();
    } finally {
      if (--trip.n === 0 && open.get(work) === trip) open.delete(work);
    }
  };
}

/** A statement of the work running now waited this long for a database connection: that time is the pool's, not the database's. */
export function waitedForPool(ms: number): void {
  const frame = store.getStore();
  if (frame?.inside === 'db') frame.waited += ms;
}

function hold(work: Work, p: Part | 'own', detail: string, ms: number, rows: number): void {
  const held = (work.details ??= new Map());
  const key = `${p}\t${detail}`;
  const s = held.get(key) ?? (held.size < DETAILS_HELD ? { calls: 0, ms: 0, rows: 0 } : undefined);
  if (!s) return;
  s.calls++;
  s.ms += ms;
  s.rows += rows;
  held.set(key, s);
}

/**
 * Times `fn` as part `p` of the work running now, and answers its result.
 * Inside another part it only runs: the outer part already counts it.
 * `rows` reads how many rows a result holds, for the database, and
 * `detail` says what it was: the statement it sent, the host it called.
 * With no work running, or one already counted, `outside` counts it.
 */
export async function timed<T>(p: Part, fn: () => Promise<T>, outside?: PartSink, rows?: (out: T) => number, detail?: string): Promise<T> {
  const frame = store.getStore();
  if (frame?.inside) return fn();
  const work = frame?.work;
  const mine: Frame = { ...(work ? { work } : {}), inside: p, waited: 0, ...(frame?.step ? { step: frame.step } : {}) };
  const started = performance.now();
  work?.waits.begin(started);
  frame?.step?.begin(started);
  const settle = (out: T | undefined): void => {
    const now = performance.now();
    work?.waits.end(now);
    frame?.step?.end(now);
    const waited = mine.waited;
    const ms = Math.max(0, now - started - waited);
    const n = out !== undefined && rows ? rows(out) : 0;
    if (!work || (work.ended && !work.live)) return outside?.(p, ms, n, detail, waited);
    const sum = work.parts[p];
    sum.calls++;
    sum.ms += ms;
    sum.rows += n;
    if (waited) {
      work.parts.pool.calls++;
      work.parts.pool.ms += waited;
    }
    if (detail) hold(work, p, detail, ms, n);
    work.live?.(p, ms, n, detail, waited);
  };
  try {
    const out = await store.run(mine, fn);
    settle(out);
    return out;
  } catch (err) {
    settle(undefined);
    throw err;
  }
}

/**
 * Times `fn` as a named step of the hub's own code in the work running
 * now: its time less the parts timed inside it. Inside a part or another
 * step, or with no work running, it only runs.
 */
export async function step<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const frame = store.getStore();
  const work = frame?.work;
  if (!work || work.ended || frame.inside || frame.step) return fn();
  const waits = new Waits();
  const mine = { work, waited: 0, step: waits };
  const started = performance.now();
  try {
    return await store.run(mine, fn);
  } finally {
    const now = performance.now();
    const own = Math.max(0, now - started - waits.until(now));
    hold(work, 'own', name, own, 0);
    work.live?.('own', own, 0, name, 0);
  }
}

/** Tells the work running now that it writes an item event, in `createdIn` when the event makes an item there. */
export function wrote(createdIn?: string): void {
  const work = currentWork();
  work?.onWrite?.(work, createdIn);
}

/** The work running now wrote an event to this item at this feed position. */
export function wroteAt(position: number, itemId: string): void {
  const work = currentWork();
  if (!work) return;
  if (position > (work.wrote ?? 0)) work.wrote = position;
  (work.items ??= new Map()).set(itemId, Math.max(position, work.items.get(itemId) ?? 0));
}

/**
 * The name a caller is counted under: `person:<user id>`, `agent:<agent id>`
 * (or `agent-of:<user id>` for an agent that names none), `token:<id>` for
 * an automation token, `client:<id>` for a connector's own client,
 * `pool:<id>` for the connector pool, `module:<id>` for a module's app, or
 * `anonymous`. The Health room turns each into a name a person reads.
 */
export function callerOf(p: Principal | undefined): string {
  if (!p) return 'anonymous';
  if (p.connector) return `${p.connector.pool ? 'pool' : 'client'}:${p.connector.clientId}`;
  if (p.module) return `module:${p.module.clientId}`;
  if (p.agent) return `agent:${p.agent.id}`;
  if (p.surface === 'mcp') return `agent-of:${p.userId}`;
  if (p.token?.kind === 'automation') return `token:${p.token.id}`;
  return `person:${p.userId}`;
}

/** Whether a caller is a person: never refused by a budget on calls, and writing under their own source. */
export function isPerson(caller: string): boolean {
  return caller.startsWith('person:') || caller === 'anonymous';
}

/** The source a request's writes count against: people, agents, or the caller itself. */
export function sourceOf(caller: string): string {
  if (isPerson(caller)) return 'people';
  if (caller.startsWith('agent:') || caller.startsWith('agent-of:')) return 'agents';
  return caller;
}
