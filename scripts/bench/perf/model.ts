#!/usr/bin/env bun
/**
 * The load model (VAN-0012): one heavy person's day, read from the busiest
 * hub's load ledger (VAN-3107), as numbers only. Its surfaces and how often
 * people and agents use them set the mix; its heaviest person, by their own
 * calls hour by hour, sets how hard each of the bench's people works, and
 * that person's agents, in a busy hour of theirs, how hard theirs do. The model keeps no caller, name,
 * or title.
 *
 *   bun scripts/bench/perf/model.ts --ledger work.json [--gate <host>] [--out scripts/bench/perf/model.json]
 *
 * `--gate` names the runtime's gate as the ledger's calls out name it: its
 * timings become the model's `outside`, the wait the bench's stand-in
 * (scripts/bench/outside.ts) gives each read of a person's mail and
 * calendar, since the bench's hub has no live accounts.
 *
 * The ledger is the answer of `GET /api/v1/admin/load?hours=720`. Writes
 * the model and prints what changed from the one it replaces.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SURFACES } from './surfaces.ts';

interface Pace {
  readonly hours: number;
  readonly calls: number;
  readonly peak: number;
  /** An hour 19 of 20 of theirs are no busier than, on a hub that reads it. */
  readonly busy?: number;
}

interface Ledger {
  readonly view: {
    readonly hours: number;
    readonly hourly: readonly { readonly people: number; readonly agents: number }[];
    readonly areas?: Readonly<Record<string, number>>;
    readonly routes: readonly (Counted & { readonly name: string })[];
    readonly tools: readonly { readonly name: string; readonly calls: number }[];
    readonly callers: readonly { readonly id: string; readonly calls: number; readonly routes: readonly { readonly route: string; readonly calls: number }[] }[];
    /** The heaviest person's pace and their agents', on a hub that reads it (heaviest.ts). */
    readonly heaviest?: { readonly person: Pace; readonly agents: Pace | null } | null;
    readonly outbound?: readonly { readonly name: string; readonly calls: number; readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number }[];
    /** The hub's time of one trip to its database (VAN-3107), on a hub that reads it. */
    readonly database?: { readonly tripMs: number | null };
  };
}

/** A route's calls, and how many of them the hub refused (4xx). */
interface Counted {
  readonly calls: number;
  readonly extra?: number;
}

/** The calls a route answered. A refused one is no load of its surface: a health probe of a page, sent signed out every minute, is refused each time, and there are more of them than people opening the page. */
export const answered = (r: Counted): number => Math.max(0, r.calls - (r.extra ?? 0));

export interface Model {
  readonly made: string;
  /** Hours the ledger covered, and how many of them a person or an agent was served. */
  readonly source: { readonly hours: number; readonly personHours: number; readonly agentHours: number };
  /** The heaviest person's surface loads in an hour they work, and in their busiest hour. */
  readonly person: { readonly perHour: number; readonly peakPerHour: number; readonly burst: number };
  /** That person's agents: calls in an hour they work, and in a busy one, which 19 of 20 are no busier than: one script that reads the whole hub in an hour is no pace 200 people's agents keep. */
  readonly agent: { readonly perHour: number; readonly peakPerHour: number; readonly burst: number };
  /** Each surface's share of a person's or an agent's loads, by surface id. */
  readonly mix: Readonly<Record<string, number>>;
  /** The busiest hub's jobs and loops, in ms of their time an hour: what its people share the database with, beside the bench's own. */
  readonly background?: { readonly jobsMsPerHour: number; readonly loopsMsPerHour: number };
  /** Production's gate, where a person's mail and calendar are read live: each call's wait, and calls per Timeline read. */
  readonly outside?: { readonly gate: { readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number }; readonly perDayRead: number };
  /** The busiest hub's time of one trip to its database, which the bench's relay (scripts/bench/relay.ts) adds to its own. */
  readonly database?: { readonly tripMs: number };
  /** The wire between a caller and the busiest hub, as scripts/bench/wire.ts measured it: one round trip with nothing for the hub to do, and what opening a connection costs once. */
  readonly wire?: { readonly tripMs: number; readonly p95Ms: number; readonly connectMs: number };
  /** Saves the ledger never saw, each given the smallest share of its side so the bench still sends it. */
  readonly unseen?: readonly string[];
}

/** A served hour: more than a second of a person's (or an agent's) work in it. */
const SERVED_MS = 1000;

export function modelOf(l: Ledger, gateHost?: string): Model {
  const heaviest = l.view.heaviest;
  if (!heaviest) throw new Error("the ledger names no heaviest person: read it from a hub on a release that keeps one (GET /api/v1/admin/load's view.heaviest)");
  const calls = new Map<string, number>();
  for (const r of l.view.routes) calls.set(r.name, (calls.get(r.name) ?? 0) + answered(r));
  for (const t of l.view.tools) calls.set(`tool ${t.name}`, (calls.get(`tool ${t.name}`) ?? 0) + t.calls);
  // A signed-out visit is no one's load either: where the root sends it to sign in, it is a redirect, not a refusal.
  const refused = new Map(l.view.routes.map((r) => [r.name, r.extra ?? 0]));
  for (const r of l.view.callers.find((c) => c.id === 'anonymous')?.routes ?? []) calls.set(r.route, Math.max(0, (calls.get(r.route) ?? 0) - Math.max(0, r.calls - (refused.get(r.route) ?? 0))));
  // A route two surfaces name (a note and a claim are both one tool) is split evenly between them.
  const naming = new Map<string, number>();
  for (const s of SURFACES) for (const r of s.routes) naming.set(r, (naming.get(r) ?? 0) + 1);
  const count = (names: readonly string[]): number => names.reduce((n, name) => n + (calls.get(name) ?? 0) / (naming.get(name) ?? 1), 0);
  const people = SURFACES.filter((s) => s.who === 'person');
  const agents = SURFACES.filter((s) => s.who === 'agent');
  const personLoads = people.reduce((n, s) => n + count(s.routes), 0);
  const agentLoads = agents.reduce((n, s) => n + count(s.routes), 0);
  // A caller's calls are every request it sent; a surface load is the requests a surface names. The hub's own ratio turns one into the other.
  const callsOf = (kinds: readonly string[]): number => l.view.callers.filter((c) => kinds.some((k) => c.id.startsWith(`${k}:`))).reduce((n, c) => n + c.calls, 0);
  const paceOf = (p: Pace | null, loads: number, allCalls: number): Model['person'] => {
    if (!p || !p.hours) return { perHour: 0, peakPerHour: 0, burst: 1 };
    const ratio = allCalls ? Math.min(1, loads / allCalls) : 1;
    const perHour = (p.calls / p.hours) * ratio;
    return { perHour: Math.round(perHour), peakPerHour: Math.round(p.peak * ratio), burst: perHour ? Math.max(1, Math.round((p.peak * ratio * 10) / perHour) / 10) : 1 };
  };
  const trip = l.view.database?.tripMs;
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
  const areas = l.view.areas;
  return {
    made: new Date().toISOString().slice(0, 10),
    source: { hours: l.view.hours, personHours: l.view.hourly.filter((h) => h.people > SERVED_MS).length, agentHours: l.view.hourly.filter((h) => h.agents > SERVED_MS).length },
    person: paceOf(heaviest.person, personLoads, callsOf(['person'])),
    agent: paceOf(heaviest.agents && { ...heaviest.agents, peak: heaviest.agents.busy ?? heaviest.agents.peak }, agentLoads, callsOf(['agent', 'agent-of'])),
    mix: Object.fromEntries([...share(people, personLoads), ...share(agents, agentLoads)]),
    ...(areas ? { background: { jobsMsPerHour: Math.round((areas['jobs'] ?? 0) / l.view.hours), loopsMsPerHour: Math.round((areas['loops'] ?? 0) / l.view.hours) } } : {}),
    ...(gateHost ? { outside: outsideOf(l, gateHost) } : {}),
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
  if (after.background) moved('Jobs and loops, ms of their time an hour', (before.background?.jobsMsPerHour ?? 0) + (before.background?.loopsMsPerHour ?? 0), after.background.jobsMsPerHour + after.background.loopsMsPerHour);
  if (after.outside) moved('The gate, p95 of one call in ms', before.outside?.gate.p95 ?? 0, after.outside.gate.p95);
  if (after.database && after.database.tripMs !== before.database?.tripMs) out.push(`One trip to the database: ${before.database?.tripMs ?? 'unread'} ms to ${after.database.tripMs} ms`);
  for (const id of after.unseen ?? []) out.push(`${id}: no calls in the ledger, given the smallest share of its side`);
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
  if (!args.includes('--ledger')) throw new Error("give --ledger <file>: the busiest hub's ledger");
  const ledger = JSON.parse(readFileSync(args[args.indexOf('--ledger') + 1]!, 'utf8')) as Ledger;
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1]! : MODEL_FILE;
  const before = existsSync(out) ? (JSON.parse(readFileSync(out, 'utf8')) as Model) : undefined;
  const made = modelOf(ledger, args.includes('--gate') ? args[args.indexOf('--gate') + 1] : undefined);
  // A ledger from before the hub read its trip time keeps the one the model holds; the wire is never in a ledger, so what wire.ts wrote stays.
  // A hub from before it read a busy hour gives only the agents' most in one, which one script can set, so the pace the model holds stays.
  const paced = before && ledger.view.heaviest?.agents && ledger.view.heaviest.agents.busy === undefined;
  if (paced) console.log("The ledger reads no busy hour, so the agents' pace is the one the model held.");
  const model: Model = { ...made, ...(paced ? { agent: before.agent } : {}), ...(!made.database && before?.database ? { database: before.database } : {}), ...(before?.wire ? { wire: before.wire } : {}) };
  writeFileSync(out, `${JSON.stringify(model, null, 1)}\n`);
  for (const line of changes(before, model)) console.log(line);
}
