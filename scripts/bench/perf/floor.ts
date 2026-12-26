/**
 * How much of a wait can still be tuned, and how much is the wire
 * (VAN-0012). A person or an agent waits for the wire to the hub and back,
 * and for the hub. The wire is the distance and the network between them:
 * nothing Vantage does makes one round trip shorter, so one round trip, one
 * trip to the database, and a millisecond of the hub's own is the floor of
 * any answer. Everything past the floor is Vantage's to tune: more rounds
 * than one, more trips to the database than one, slow statements, waits
 * for a connection, and its own code.
 *
 * The wire is measured by `scripts/bench/wire.ts` and kept in the load
 * model, so the trace, the witness, and the browser run all split a wait
 * the same way.
 */
import { DEPLOYED } from '../../../packages/hub/src/web/surface-budgets.ts';
import type { Model } from './model.ts';
import { surface } from './surfaces.ts';

/** The least of its own time the hub needs to answer: reading the request, checking who asks, and writing the answer. */
export const HUB_FLOOR_MS = 1;

export type Wire = NonNullable<Model['wire']>;

export interface Room {
  /** What the caller waits, the wire included. */
  readonly waitMs: number;
  /** One round trip on the wire: the part nobody can tune. */
  readonly wireMs: number;
  /** The least the wait can be. */
  readonly floorMs: number;
  /** The wait past the floor: what is left to tune. */
  readonly oursMs: number;
  /** Of what is ours, about what the trips to the database past the first cost in travel alone; null where trips were not counted. */
  readonly tripsMs: number | null;
  /** Less is left to tune than one round trip on the wire takes: tuning it further is not felt. */
  readonly done: boolean;
}

const r1 = (x: number): number => Math.round(x * 10) / 10;

/** Splits a wait of `rounds` round trips one after another and `hubMs` in the hub. */
export function roomOf(x: { readonly hubMs: number; readonly rounds?: number; readonly trips: number | null }, wire: Wire, dbTripMs: number): Room {
  const waitMs = (x.rounds ?? 1) * wire.tripMs + x.hubMs;
  const floorMs = wire.tripMs + dbTripMs + HUB_FLOOR_MS;
  const oursMs = Math.max(0, waitMs - floorMs);
  return { waitMs: r1(waitMs), wireMs: wire.tripMs, floorMs: r1(floorMs), oursMs: r1(oursMs), tripsMs: x.trips === null ? null : r1(Math.max(0, x.trips - 1) * dbTripMs), done: oursMs < wire.tripMs };
}

/** A room in words, for a line of the trace and the witness. */
export function roomWords(r: Room): string {
  const share = r.waitMs ? Math.round((r.oursMs / r.waitMs) * 100) : 0;
  const trips = r.tripsMs === null ? '' : `, about ${r.tripsMs} ms of it travel to the database`;
  return `a caller waits ${r.waitMs} ms: ${r.wireMs} ms is the wire, and ${r.oursMs} ms (${share}%) is ours to tune${trips}; the floor is ${r.floorMs} ms${r.done ? '; tuned out' : ''}`;
}

/** One request of a page load that went to the hub, in ms from the load's start, with the hub's own word on how long it took (its Server-Timing). */
export interface Sent {
  readonly path: string;
  readonly start: number;
  readonly end: number;
  readonly hub: number;
}

/** Where a page's whole time went, along the chain of requests that decided it; the parts add up to the whole. */
export interface PageSplit {
  readonly ms: number;
  /** Round trips on the wire one after another. */
  readonly rounds: number;
  readonly wire: number;
  readonly hub: number;
  /** What is neither: reading an answer, scripts, drawing, and requests waiting their turn in the browser. */
  readonly browser: number;
  /** The chain, first to last. */
  readonly chain: readonly string[];
}

/** A browser acts on the end of a page's text a moment before it says the request ended. */
const SLACK_MS = 10;

/**
 * Walks back from the answer that ended last: each request waited on the
 * one that ended last before it began. An answer the browser had in its
 * cache is not in `sent`, so what it took is the browser's time.
 */
export function splitOf(sent: readonly Sent[], wireMs: number): PageSplit {
  const chain: Sent[] = [];
  let at = sent.reduce<Sent | undefined>((a, b) => (!a || b.end > a.end ? b : a), undefined);
  const ms = at?.end ?? 0;
  while (at) {
    chain.unshift(at);
    const { start } = at;
    at = sent.filter((x) => x.end <= start + SLACK_MS && x.end < at!.end && x.start < start).reduce<Sent | undefined>((a, b) => (!a || b.end > a.end ? b : a), undefined);
  }
  const wire = chain.length * wireMs;
  const hub = chain.reduce((n, x) => n + Math.max(0, Math.min(x.hub, x.end - x.start - wireMs)), 0);
  return { ms: Math.round(ms), rounds: chain.length, wire: Math.round(wire), hub: Math.round(hub), browser: Math.round(ms - wire - hub), chain: chain.map((x) => x.path) };
}

/** The hub's own time from an answer's Server-Timing header, in ms; null where it sent none. */
export function hubMsOf(header: string | null | undefined): number | null {
  const m = /(?:^|,)\s*hub;dur=([\d.]+)/.exec(header ?? '');
  return m ? Number(m[1]) : null;
}

/** The people at once the bar is held at (VAN-0021). */
const PEOPLE = 200;
/** Under this share of people's and agents' loads, an average says little about the hub. */
const ENOUGH = 0.9;

/** What the hub could answer with every core busy, from what each load costs its database and its own code. The database's cost is its time on a statement, waits for a core of its own included, so a database already short of cores reads lower than it could answer. */
export interface Capacity {
  /** The share of people's and agents' loads the surfaces weighed make up. */
  readonly covered: number;
  /** Loads a second 200 people and their agents ask in their busiest hour. */
  readonly asked: number;
  /** Loads a second with every core of the database busy, and with every web process busy. */
  readonly dbMost: number;
  readonly ownMost: number;
}

/** Weighs each surface by how often people and agents ask for it. Null when they cover too little of what is asked. */
export function capacityOf(costs: readonly { readonly surface: string; readonly dbOwn: number; readonly own: number }[], model: Model): Capacity | null {
  const perHour = (id: string): number => (model.mix[id] ?? 0) * (surface(id).who === 'person' ? model.person.peakPerHour : model.agent.peakPerHour);
  const all = model.person.peakPerHour + model.agent.peakPerHour;
  const seen = costs.reduce((n, t) => n + perHour(t.surface), 0);
  if (!all || seen / all < ENOUGH) return null;
  const average = (part: 'dbOwn' | 'own'): number => costs.reduce((n, t) => n + t[part] * perHour(t.surface), 0) / seen;
  return { covered: Math.min(1, seen / all), asked: r1((all * PEOPLE) / 3600), dbMost: Math.round((DEPLOYED.dbCores * 1000) / average('dbOwn')), ownMost: Math.round((DEPLOYED.webs * 1000) / average('own')) };
}

/** A capacity in words; `costs` says whose costs it was worked out from. */
export function capacityWords(c: Capacity, costs: string): string {
  const first = c.dbMost < c.ownMost ? 'the database' : "Vantage's own code";
  const most = Math.min(c.dbMost, c.ownMost);
  const asks = c.asked > most ? `${r1(c.asked / most)} times that` : `${Math.round((c.asked / most) * 100)}% of that`;
  return `At ${costs}, the hub could answer about ${most} loads a second with every core busy, and ${first} runs out first (the database at ${c.dbMost}, Vantage's own code at ${c.ownMost}). ${PEOPLE} people and their agents ask ${c.asked} in their busiest hour, ${asks}. It weighs ${Math.round(c.covered * 100)}% of what they ask.`;
}
