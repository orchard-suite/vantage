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

/** The kinds of work the hub's time is split into; `idle` is time spent waiting on purpose (a long poll, a live stream), never counted as the hub's. */
export type Area = 'people' | 'agents' | 'in' | 'jobs' | 'idle';
export const AREAS = ['people', 'agents', 'in', 'jobs'] as const satisfies readonly Area[];

/** Where a piece of work's time goes; `own` is what is left, the hub's own code. */
/** `pool` is time a statement waited for a free database connection; `db` is the rest of it. */
export const PARTS = ['db', 'pool', 'files', 'render', 'search', 'outbound'] as const;
export type Part = (typeof PARTS)[number];

export interface PartSum {
  calls: number;
  ms: number;
  rows: number;
}

/** One statement's text as the code sends it (its values are parameters), and its time within one piece of work. */
export interface StatementSum {
  calls: number;
  ms: number;
}

/** The most distinct statements one piece of work keeps; a job that sends more keeps the first ones. */
const STATEMENTS_HELD = 64;

export interface Work {
  /** What the work is, as its parts are counted under it: a route (`GET /x`), `tool:<name>`, or `job:<kind>`. */
  name: string;
  area: Area;
  /** Who asked, as callerOf names it; `hub` for a job. */
  caller: string;
  /** Who the item events it writes count against: a caller that is not a person or an agent, `connector:<id>` for a connector's ingest, or the hub's own `people`, `agents`, and `hub`. */
  source: string;
  /** The organization the work is for, once known: budgets are an organization's. */
  org?: string;
  readonly parts: Record<Part, PartSum>;
  /** Each statement the work sent, by its text, so a slow piece of work names the statements that made it slow. */
  statements?: Map<string, StatementSum>;
  /** The request's loader (loader.ts): each read it asks for once. A job has none, so a long job reads afresh. */
  loader?: Loader;
  /** The newest feed position the caller is known to have written: what their browser said they wrote, raised by each event this work writes. A read model a read uses waits for it (VAN-3123). */
  wrote?: number;
  /** Told of each item event the work writes, before it is written: the budgets refuse here. */
  readonly onWrite?: (work: Work, createdIn: string | undefined) => void;
}

interface Frame {
  readonly work: Work;
  /** The part being timed now, when one is. */
  readonly inside?: Part;
}

const store = new AsyncLocalStorage<Frame>();

export function newWork(name: string, area: Area, caller: string, source: string, onWrite?: Work['onWrite']): Work {
  const parts = Object.fromEntries(PARTS.map((p) => [p, { calls: 0, ms: 0, rows: 0 }])) as Record<Part, PartSum>;
  return { name, area, caller, source, parts, ...(onWrite ? { onWrite } : {}) };
}

export function within<T>(work: Work, fn: () => T): T {
  return store.run({ work }, fn);
}

export function currentWork(): Work | undefined {
  return store.getStore()?.work;
}

/**
 * Times `fn` as part `p` of the work running now, and answers its result.
 * Inside another part it only runs: the outer part already counts it.
 * `rows` reads how many rows a result holds, for the database, and
 * `statement` names the statement it sent.
 */
/** A statement of the work running now waited this long for a database connection: that time is the pool's, not the database's. */
export function waitedForPool(ms: number): void {
  const frame = store.getStore();
  if (frame?.inside !== 'db') return;
  const { db, pool } = frame.work.parts;
  pool.calls++;
  pool.ms += ms;
  db.ms -= ms;
}

export async function timed<T>(p: Part, fn: () => Promise<T>, outside?: (ms: number) => void, rows?: (out: T) => number, statement?: string): Promise<T> {
  const frame = store.getStore();
  if (frame?.inside) return fn();
  const started = performance.now();
  const settle = (out: T | undefined): void => {
    const ms = performance.now() - started;
    if (!frame) return outside?.(ms);
    const sum = frame.work.parts[p];
    sum.calls++;
    sum.ms += ms;
    if (out !== undefined && rows) sum.rows += rows(out);
    if (statement) {
      const held = (frame.work.statements ??= new Map());
      const s = held.get(statement) ?? (held.size < STATEMENTS_HELD ? { calls: 0, ms: 0 } : undefined);
      if (s) {
        s.calls++;
        s.ms += ms;
        held.set(statement, s);
      }
    }
  };
  try {
    const out = await (frame ? store.run({ work: frame.work, inside: p }, fn) : fn());
    settle(out);
    return out;
  } catch (err) {
    settle(undefined);
    throw err;
  }
}

/** Tells the work running now that it writes an item event, in `createdIn` when the event makes an item there. */
export function wrote(createdIn?: string): void {
  const work = currentWork();
  work?.onWrite?.(work, createdIn);
}

/** The work running now wrote an event at this feed position. */
export function wroteAt(position: number): void {
  const work = currentWork();
  if (work && position > (work.wrote ?? 0)) work.wrote = position;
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
