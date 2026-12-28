/**
 * Why a surface is slow, in seconds: one person loads each surface a few
 * times on the bench's kept hub, with nobody else on it, and the hub sends
 * each answer's own measurement back (LOAD_TRACE). For each surface it
 * prints the whole load's time, each request's time, trips, and parts,
 * the database's own time from its counters, the statements that cost
 * most, and each of the surface's three budgets it misses
 * (surface-budgets.ts), and how much of a caller's wait is the wire and how
 * much is left to tune (floor.ts). It is the inner loop of a speed fix (VAN-0020):
 * trace, change, trace again. The budgets say what to cut next; the
 * 200-person score against the bar says when the fix is done.
 */
import type { BenchHub } from '../hub-process.ts';
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import type { RequestTrace } from '../../../packages/hub/src/load/load.ts';
import { BUDGETS, EVEN } from '../../../packages/hub/src/web/surface-budgets.ts';
import { capacityOf, capacityWords, roomOf, roomWords, type Room } from './floor.ts';
import type { Manifest } from './manifest.ts';
import type { Model } from './model.ts';
import { openChats } from './chat.ts';
import { subjects } from './ready.ts';
import { Client } from './run.ts';
import { SURFACES } from './surfaces.ts';

export interface TraceOptions {
  readonly only?: readonly string[] | undefined;
  /** The item each person's loads open, by its key, in place of their own. */
  readonly item?: string | undefined;
  /** Loads of each surface, each by the next person in turn, after one load that warms the processes. */
  readonly loads: number;
  readonly model: Model;
  readonly log: (line: string) => void;
}

/** One surface, traced: medians over its loads. */
export interface SurfaceTrace {
  readonly surface: string;
  readonly ms: number;
  readonly error?: string;
  readonly requests: readonly { readonly path: string; readonly ms: number; readonly trips: number; readonly sent: number; readonly parts: Readonly<Record<string, number>> }[];
  /** The database's own time a load took, from its own counters; every process's statements while the loads ran. */
  readonly dbOwn: number;
  readonly trips: number;
  readonly own: number;
  /** Where a caller on the wire waits; absent when the model holds no wire. */
  readonly room?: Room;
  readonly statements: readonly { readonly sql: string; readonly perLoad: number; readonly ms: number; readonly rows: number }[];
  /** Every statement the database counted while the loads ran, any process's, most sent first. */
  readonly counted: readonly { readonly sql: string; readonly perLoad: number; readonly ms: number }[];
  readonly over: readonly string[];
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)]! : 0;
};
const r1 = (x: number): number => Math.round(x * 10) / 10;

export async function traceSurfaces(hub: BenchHub, server: string, m: Manifest, o: TraceOptions): Promise<SurfaceTrace[]> {
  const chosen = SURFACES.filter((s) => !o.only || o.only.includes(s.id));
  if (!chosen.length) throw new Error(`no surface is named ${o.only?.join(', ')}; the surfaces are in scripts/bench/perf/surfaces.ts`);
  // A few people in turn, so no answer one process held for a person a moment ago answers their next load.
  const found = await subjects(hub, m, m.people.slice(0, Math.max(1, Math.min(o.loads, m.people.length))));
  const people = o.item ? found.map((p) => ({ ...p, subject: { ...p.subject, item: o.item! } })) : found;
  const chats = chosen.some((s) => s.chat) ? await openChats(hub, m.lead, people.map((p) => p.subject.email), o.log) : undefined;
  const clients = people.map((p, i) => new Client(p.subject, hub.urls[i % hub.urls.length]!, hub.url, p.token, p.sessionToken, chats?.doors[i]));
  // Straight to the run's own database, past the relay: the counters live where the extension was made.
  const database = new URL(hub.databaseUrl).pathname.slice(1);
  const pg = connectPostgres(Object.assign(new URL(server), { pathname: `/${database}` }).toString(), silentLogger, { max: 1 });
  const out: SurfaceTrace[] = [];
  try {
    for (const s of chosen) {
      await clients[0]!.load(s);
      await pg.exec('select pg_stat_statements_reset()');
      const loads: { ms: number; error?: string; traces: { path: string; trace: RequestTrace }[] }[] = [];
      for (let i = 0; i < o.loads; i++) {
        const c = clients[i % clients.length]!;
        c.traces = [];
        const r = await c.load(s);
        loads.push({ ...r, traces: c.traces });
        c.traces = undefined;
      }
      const counted = await pg.query<{ query: string; calls: string; total: number; rows: string }>(
        `select query, calls::text, total_exec_time as total, rows::text from pg_stat_statements
          where dbid = (select oid from pg_database where datname = $1) and query not ilike '%pg_stat_statements%'`,
        [database],
      );
      const dbOwn = counted.reduce((sum, x) => sum + x.total, 0) / o.loads;
      // The requests of one load, in the order it sent them; each is the median of its place across the loads.
      const first = loads[0]!.traces;
      const requests = first.map((t, i) => {
        const at = loads.map((l) => l.traces[i]?.trace).filter((x): x is RequestTrace => x !== undefined);
        const parts: Record<string, number> = {};
        for (const k of new Set(at.flatMap((x) => Object.keys(x.parts)))) parts[k] = r1(median(at.map((x) => x.parts[k] ?? 0)));
        return { path: t.path, ms: r1(median(at.map((x) => x.ms))), trips: median(at.map((x) => x.trips)), sent: median(at.map((x) => x.sent)), parts };
      });
      const byStatement = new Map<string, { calls: number; ms: number; rows: number }>();
      for (const l of loads) for (const t of l.traces) for (const st of t.trace.statements) {
        const x = byStatement.get(st.sql) ?? byStatement.set(st.sql, { calls: 0, ms: 0, rows: 0 }).get(st.sql)!;
        x.calls += st.calls;
        x.ms += st.ms;
        x.rows += st.rows;
      }
      const statements = [...byStatement]
        .sort((a, b) => b[1].ms - a[1].ms)
        .slice(0, 8)
        .map(([sql, x]) => ({ sql, perLoad: r1(x.calls / o.loads), ms: r1(x.ms / o.loads), rows: Math.round(x.rows / o.loads) }));
      const all = [...counted].sort((a, b) => Number(b.calls) - Number(a.calls)).map((x) => ({ sql: x.query.replace(/\s+/g, ' ').trim(), perLoad: r1(Number(x.calls) / o.loads), ms: r1(x.total / o.loads) }));
      const trips = requests.reduce((n, x) => n + x.trips, 0);
      const own = r1(requests.reduce((n, x) => n + (x.parts['own'] ?? 0), 0));
      // A budget is one request's (surface-budgets.ts): the load's costliest request is held to its trips and its own time; the database's counters cannot tell requests apart, so the whole load is held to its time there.
      const b = BUDGETS[s.id] ?? { trips: Infinity, ...EVEN };
      const most = requests.reduce((x, y) => (y.trips > x.trips ? y : x), requests[0] ?? { path: '', trips: 0, ms: 0, parts: {} });
      const mostOwn = Math.max(0, ...requests.map((x) => x.parts['own'] ?? 0));
      const over = [
        ...(most.trips > b.trips ? [`${most.path} makes ${most.trips} trips, over ${b.trips}`] : []),
        ...(dbOwn > b.dbMs ? [`the load spends ${r1(dbOwn)} ms in the database itself, over ${b.dbMs} ms`] : []),
        ...(mostOwn > b.ownMs ? [`a request spends ${mostOwn} ms of Vantage's own, over ${b.ownMs} ms`] : []),
      ];
      const error = loads.find((l) => l.error)?.error;
      const ms = median(loads.map((l) => l.ms));
      const { wire, database: db } = o.model;
      const room = wire && db ? roomOf({ hubMs: ms, rounds: s.steps(people[0]!.subject).length, trips }, wire, db.tripMs) : undefined;
      out.push({ surface: s.id, ms: Math.round(ms), ...(error ? { error } : {}), ...(room ? { room } : {}), requests, dbOwn: r1(dbOwn), trips, own, statements, counted: all, over });
      o.log(`trace: ${s.id} ${Math.round(ms)} ms`);
    }
  } finally {
    await pg.close();
    await chats?.close();
  }
  return out;
}

/** The trace as a person or an agent reads it: a few lines a surface, the costliest statements cut short. */
export function printTraces(traces: readonly SurfaceTrace[], model: Model): void {
  console.log("\nA request's parts add up the statements it sent at once, so its db can pass its time; own is what no part holds.");
  for (const t of traces) {
    console.log(`\n${t.surface}: ${t.ms} ms a load, ${t.trips} trips, ${t.dbOwn} ms in the database itself (every process while it loaded), ${t.own} ms of Vantage's own${t.over.length ? `\n  over: ${t.over.join('; ')}` : '\n  inside its budgets'}${t.error ? `\n  failed: ${t.error.slice(0, 160)}` : ''}`);
    if (t.room) console.log(`  ${roomWords(t.room)}`);
    for (const r of t.requests) console.log(`  ${r.path.padEnd(52)} ${String(r.ms).padStart(8)} ms ${String(r.trips).padStart(4)} trips ${String(r.sent).padStart(4)} statements  ${Object.entries(r.parts).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    for (const s of t.statements) console.log(`    ${String(s.ms).padStart(8)} ms ${String(s.perLoad).padStart(5)}x ${String(s.rows).padStart(6)} rows  ${s.sql.slice(0, 140)}`);
  }
  const capacity = capacityOf(traces, model);
  if (capacity) console.log(`\n${capacityWords(capacity, "one person's costs here")}`);
}
