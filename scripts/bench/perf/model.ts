#!/usr/bin/env bun
/**
 * The load model (VAN-0012): one heavy person's day, read from hubs' load
 * ledgers (VAN-3107), as numbers only. The busiest hub sets which surfaces
 * people and agents use and how often; a hub with one heavy user sets how
 * hard that one person works. The model keeps no caller, name, or title.
 *
 *   bun scripts/bench/perf/model.ts --ledger work.json [--ledger home.json] [--gate <host>] [--out scripts/bench/perf/model.json]
 *
 * `--gate` names the runtime's gate as the first ledger's calls out name it:
 * its timings become the model's `outside`, the wait the bench's stand-in
 * (scripts/bench/outside.ts) gives each read of a person's mail and
 * calendar, since the bench's hub has no live accounts.
 *
 * Each ledger is the answer of `GET /api/v1/admin/load?hours=720`. Writes
 * the model and prints what changed from the one it replaces.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SURFACES } from './surfaces.ts';

interface Ledger {
  readonly view: {
    readonly hours: number;
    readonly hourly: readonly { readonly people: number; readonly agents: number }[];
    readonly routes: readonly { readonly name: string; readonly calls: number }[];
    readonly tools: readonly { readonly name: string; readonly calls: number }[];
    readonly callers: readonly { readonly id: string; readonly routes: readonly { readonly route: string; readonly calls: number }[] }[];
    readonly outbound?: readonly { readonly name: string; readonly calls: number; readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number }[];
    /** The hub's time of one trip to its database (VAN-3107), on a hub that reads it. */
    readonly database?: { readonly tripMs: number | null };
  };
}

export interface Model {
  readonly made: string;
  /** Hours each ledger covered, and how many of them a person or an agent was served. */
  readonly sources: readonly { readonly hours: number; readonly personHours: number; readonly agentHours: number }[];
  /** A heavy person's surface loads in an hour they work, and in the busiest hour. */
  readonly person: { readonly perHour: number; readonly peakPerHour: number; readonly burst: number };
  /** One person's agents: calls in an hour they work, and in the busiest hour. */
  readonly agent: { readonly perHour: number; readonly peakPerHour: number; readonly burst: number };
  /** Each surface's share of a person's or an agent's loads, by surface id. */
  readonly mix: Readonly<Record<string, number>>;
  /** Production's gate, where a person's mail and calendar are read live: each call's wait, and calls per Timeline read. */
  readonly outside?: { readonly gate: { readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number }; readonly perDayRead: number };
  /** The busiest hub's time of one trip to its database, which the bench's relay (scripts/bench/relay.ts) adds to its own. */
  readonly database?: { readonly tripMs: number };
  /** Saves the ledgers never saw, each given the smallest share of its side so the bench still sends it. */
  readonly unseen?: readonly string[];
}

/** A served hour: more than a second of a person's (or an agent's) work in it. */
const SERVED_MS = 1000;

export function modelOf(ledgers: readonly Ledger[], gateHost?: string): Model {
  const calls = new Map<string, number>();
  const sources = ledgers.map((l) => {
    for (const r of l.view.routes) calls.set(r.name, (calls.get(r.name) ?? 0) + r.calls);
    for (const t of l.view.tools) calls.set(`tool ${t.name}`, (calls.get(`tool ${t.name}`) ?? 0) + t.calls);
    // A probe or a signed-out visit is no one's load: the root's redirects to sign in are most of its calls.
    for (const r of l.view.callers.find((c) => c.id === 'anonymous')?.routes ?? []) calls.set(r.route, (calls.get(r.route) ?? 0) - r.calls);
    return { hours: l.view.hours, personHours: l.view.hourly.filter((h) => h.people > SERVED_MS).length, agentHours: l.view.hourly.filter((h) => h.agents > SERVED_MS).length };
  });
  // A route two surfaces name (a note and a claim are both one tool) is split evenly between them.
  const naming = new Map<string, number>();
  for (const s of SURFACES) for (const r of s.routes) naming.set(r, (naming.get(r) ?? 0) + 1);
  const count = (names: readonly string[]): number => names.reduce((n, name) => n + (calls.get(name) ?? 0) / (naming.get(name) ?? 1), 0);
  const people = SURFACES.filter((s) => s.who === 'person');
  const agents = SURFACES.filter((s) => s.who === 'agent');
  const personLoads = people.reduce((n, s) => n + count(s.routes), 0);
  const agentLoads = agents.reduce((n, s) => n + count(s.routes), 0);
  const personHours = sources.reduce((n, s) => n + s.personHours, 0) || 1;
  const agentHours = sources.reduce((n, s) => n + s.agentHours, 0) || 1;
  // How much busier the busiest hour is than a usual working hour, by the time spent serving.
  const burstOf = (pick: (h: { people: number; agents: number }) => number): number => {
    const served = ledgers.flatMap((l) => l.view.hourly.map(pick)).filter((ms) => ms > SERVED_MS).sort((a, b) => a - b);
    const median = served[Math.floor(served.length / 2)] ?? 1;
    const p95 = served[Math.min(served.length - 1, Math.floor(served.length * 0.95))] ?? median;
    return Math.max(1, Math.round((p95 / median) * 10) / 10);
  };
  // The busiest hub's ledger is the first; its trip time is what the bench's relay matches.
  const trip = ledgers[0]!.view.database?.tripMs;
  const personBurst = burstOf((h) => h.people);
  const agentBurst = burstOf((h) => h.agents);
  const unseen: string[] = [];
  const share = (group: typeof people, total: number): [string, number][] => {
    const of = group.map((s): [string, number] => [s.id, total ? Math.round((count(s.routes) / total) * 10_000) / 10_000 : 0]);
    const least = Math.min(...of.map(([, n]) => n).filter((n) => n > 0));
    return of.map(([id, n], i) => {
      const s = group[i]!;
      if (n > 0 || !s.writes || s.paced || !s.routes.length || !Number.isFinite(least)) return [id, n];
      unseen.push(id);
      return [id, least];
    });
  };
  return {
    made: new Date().toISOString().slice(0, 10),
    sources,
    person: { perHour: Math.round(personLoads / personHours), peakPerHour: Math.round((personLoads / personHours) * personBurst), burst: personBurst },
    agent: { perHour: Math.round(agentLoads / agentHours), peakPerHour: Math.round((agentLoads / agentHours) * agentBurst), burst: agentBurst },
    mix: Object.fromEntries([...share(people, personLoads), ...share(agents, agentLoads)]),
    ...(gateHost ? { outside: outsideOf(ledgers[0]!, gateHost) } : {}),
    ...(trip !== null && trip !== undefined ? { database: { tripMs: Math.round(trip * 100) / 100 } } : {}),
    ...(unseen.length ? { unseen } : {}),
  };
}

/** The gate's timings in the busiest hub's ledger, and how many gate calls one Timeline read made there. */
function outsideOf(l: Ledger, host: string): NonNullable<Model['outside']> {
  const g = l.view.outbound?.find((o) => o.name === host || o.name.startsWith(`${host}.`));
  if (!g) throw new Error(`the ledger's calls out name no ${host}; they name ${(l.view.outbound ?? []).map((o) => o.name.split('.')[0]).join(', ')}`);
  const reads = l.view.routes.find((r) => r.name === 'GET /api/v1/day')?.calls ?? 0;
  return { gate: { p50: g.p50, p95: g.p95, p99: g.p99, max: g.max }, perDayRead: reads ? Math.round((g.calls / reads) * 10) / 10 : 0 };
}

/** What moved between two models, a line each, for the run's page. */
export function changes(before: Model | undefined, after: Model): string[] {
  if (!before) return ['No model before this one.'];
  const out: string[] = [];
  const moved = (what: string, a: number, b: number): void => void (Math.abs(b - a) > Math.max(1, a * 0.1) && out.push(`${what}: ${a} to ${b}`));
  moved('A heavy person, loads in a busy hour', before.person.peakPerHour, after.person.peakPerHour);
  moved("A person's agents, calls in a busy hour", before.agent.peakPerHour, after.agent.peakPerHour);
  if (after.outside) moved('The gate, p95 of one call in ms', before.outside?.gate.p95 ?? 0, after.outside.gate.p95);
  if (after.database && after.database.tripMs !== before.database?.tripMs) out.push(`One trip to the database: ${before.database?.tripMs ?? 'unread'} ms to ${after.database.tripMs} ms`);
  for (const id of after.unseen ?? []) out.push(`${id}: no calls in the ledgers, given the smallest share of its side`);
  for (const [id, share] of Object.entries(after.mix)) {
    const was = before.mix[id];
    if (was === undefined) out.push(`${id}: new, ${(share * 100).toFixed(1)}% of loads`);
    else if (Math.abs(share - was) > 0.02) out.push(`${id}: ${(was * 100).toFixed(1)}% to ${(share * 100).toFixed(1)}% of loads`);
  }
  return out.length ? out : ['Nothing moved by more than a tenth.'];
}

export const MODEL_FILE = join(import.meta.dir, 'model.json');

if (import.meta.main) {
  const args = process.argv.slice(2);
  const ledgers = args.flatMap((a, i) => (a === '--ledger' ? [JSON.parse(readFileSync(args[i + 1]!, 'utf8')) as Ledger] : []));
  if (!ledgers.length) throw new Error('give --ledger <file> at least once');
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1]! : MODEL_FILE;
  const before = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as Model) : undefined;
  const made = modelOf(ledgers, args.includes('--gate') ? args[args.indexOf('--gate') + 1] : undefined);
  // A ledger from before the hub read its trip time keeps the one the model holds.
  const model: Model = made.database || !before?.database ? made : { ...made, database: before.database };
  writeFileSync(out, `${JSON.stringify(model, null, 1)}\n`);
  for (const line of changes(before, model)) console.log(line);
}
