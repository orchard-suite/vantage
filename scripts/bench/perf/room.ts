/**
 * What a level of people used of the machine, and what ran out first
 * (VAN-0012, "Room above 200"). Four things can run out: the database's
 * processor, the connections the hub may hold to it, the trips between
 * them, and the hub's own processes. Each is read while the people work,
 * past the seconds they take to arrive: the database's processor from its
 * container's own counters, against the cores it is held to; the busy
 * connections from Postgres, against the hub's whole number; each of the
 * hub's processes from the system, against one core, since each answers on
 * one thread.
 *
 * The bench has limits of its own, and a level that met one of them timed
 * the bench. So its own process, its relay, its stand-in, and the machine
 * under them are read the same way, and a load no hub answered (a
 * connection refused or dropped) is counted apart from one the hub failed.
 */
import { spawnSync } from 'node:child_process';
import { cpus } from 'node:os';
import type { Db } from '../../../packages/hub/src/db/db.ts';
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';

/** How the error of a load no hub answered starts: its connection was refused or dropped. */
export const UNANSWERED = 'no answer: ';

/** What a run watches: where its Postgres and its processes are, and what each may use. */
export interface Watched {
  /** The container its Postgres runs in, and the cores that is held to. */
  readonly container: string;
  readonly dbCores: number;
  /** The hub's own database on the server itself, past the relay. */
  readonly straight: string;
  /** The same server through the relay, as the hub reaches it, and what the relay is set to add to a trip, in ms. */
  readonly relayed: string;
  readonly delayMs: number;
  /** The connections the whole hub may hold. */
  readonly connections: number;
  /** The hub's processes, by name. */
  readonly hub: Readonly<Record<string, number>>;
  /** The bench's own processes, by name. */
  readonly bench: Readonly<Record<string, number>>;
}

/** One statement's share of the database's time over the level. */
export interface Heavy {
  readonly share: number;
  readonly calls: number;
  readonly meanMs: number;
  readonly query: string;
}

export interface Used {
  readonly seconds: number;
  /** Cores the database used, of those it is held to, and the share of its periods the limit held it back in. */
  readonly db: { readonly cores: number; readonly of: number; readonly held: number };
  /** Connections busy in the database, looked at each second, of those the hub may hold. */
  readonly connections: { readonly mean: number; readonly most: number; readonly of: number };
  /** Each process's share of one core. */
  readonly hub: Readonly<Record<string, number>>;
  readonly bench: Readonly<Record<string, number>>;
  /** The longest the bench's own work held a timer up, in ms, and the share of the machine's cores in use. */
  readonly lateMs: number;
  readonly machine: number;
  /** Cores in use by neither the hub, its database, nor the bench: other programs, and Docker's own work. */
  readonly others: number;
  /** What the relay added to a trivial statement while the people worked, in ms at the middle: more than it is set to add is a relay that cannot keep up. */
  readonly relayMs: number;
  readonly relaySetMs: number;
  /** The statements the database spent the most time on, the most first. */
  readonly heavy: readonly Heavy[];
}

/** A level's use beside what its people asked and got. */
export interface Room extends Used {
  readonly level: number;
  /** Loads a second the people would send if no answer kept them waiting, and those that came back whole. */
  readonly asked: number;
  readonly got: number;
  /** The share of the loads sent that failed: the hub turned them away, or refused what they asked. */
  readonly failed: number;
  /** Loads no hub answered. */
  readonly lost: number;
  /** Of a request's time on average, in ms: the whole, its wait for a connection, its time at the database, and the part of that spent on trips. */
  readonly request: { readonly ms: number; readonly pool: number; readonly db: number; readonly trips: number };
  /** What ran out, the first one first; empty when nothing did. */
  readonly out: readonly string[];
  /** The bench's own limits this level met; empty when its times are the hub's own. */
  readonly benchOut: readonly string[];
}

/** A thing used to this share of what there is has run out: past it, work waits in line. */
const OUT = 0.9;
/** A request that waits this share of its time for a connection is short of them. */
const WAITS = 0.25;
/** The bench's timers held up longer than this time the bench beside the hub. */
const LATE_MS = 250;
/** A relay that adds this much more to a trip than it was set to, in ms, holds the hub up itself. */
const RELAY_SLACK_MS = 1;

const TICK_MS = 50;
const r2 = (x: number): number => Math.round(x * 100) / 100;

/** A process's time on the processor as `ps` writes it (`[days-][hours:]minutes:seconds`), in seconds. */
export function secondsOf(time: string): number {
  const [clock = '0', days = '0'] = time.trim().split('-').reverse();
  return Number(days) * 86_400 + clock.split(':').reduce((n, part) => n * 60 + Number(part), 0);
}

/** Each process's time on the processor so far, in seconds. */
function processSeconds(pids: readonly number[]): Map<number, number> {
  const ps = spawnSync('ps', ['-o', 'pid=,time=', '-p', pids.join(',')], { encoding: 'utf8' });
  return new Map(ps.stdout.trim().split('\n').map((l) => l.trim().split(/\s+/)).map(([pid, time]) => [Number(pid), secondsOf(time ?? '0')]));
}

interface Counters {
  readonly usage: number;
  readonly periods: number;
  readonly held: number;
}

/** The container's own processor counters, in microseconds and periods. */
function containerCounters(container: string): Counters {
  const cat = spawnSync('docker', ['exec', container, 'cat', '/sys/fs/cgroup/cpu.stat'], { encoding: 'utf8' });
  const read = (name: string): number => Number(new RegExp(`^${name} (\\d+)$`, 'm').exec(cat.stdout ?? '')?.[1] ?? NaN);
  return { usage: read('usage_usec'), periods: read('nr_periods'), held: read('nr_throttled') };
}

const machineTimes = (): { busy: number; all: number } =>
  cpus().reduce((n, c) => {
    const all = Object.values(c.times).reduce((a, b) => a + b, 0);
    return { busy: n.busy + all - c.times.idle, all: n.all + all };
  }, { busy: 0, all: 0 });

type Statements = Map<string, { calls: number; ms: number; query: string }>;

async function statements(db: Db): Promise<Statements> {
  const rows = await db.query<{ id: string; calls: string; ms: number; query: string }>("select queryid::text as id, sum(calls)::text as calls, sum(total_exec_time)::float8 as ms, min(query) as query from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database()) and toplevel group by queryid");
  return new Map(rows.map((r) => [r.id, { calls: Number(r.calls), ms: r.ms, query: r.query }]));
}

/** Two limits this close are one: which reads higher changes from run to run. */
const TOGETHER = 0.08;

/** Watches from now until the answer is called. */
export async function watch(w: Watched): Promise<() => Promise<Used>> {
  const db = connectPostgres(w.straight, silentLogger, { max: 1 });
  const through = connectPostgres(w.relayed, silentLogger, { max: 1 });
  const pids = [...Object.values(w.hub), ...Object.values(w.bench)];
  const before = { statements: await statements(db), container: containerCounters(w.container), processes: processSeconds(pids), machine: machineTimes(), at: performance.now() };
  let late = 0;
  let last = performance.now();
  const lag = setInterval(() => {
    const now = performance.now();
    late = Math.max(late, now - last - TICK_MS);
    last = now;
  }, TICK_MS);
  const busy: number[] = [];
  let asking = Promise.resolve();
  const added: number[] = [];
  const timed = async (on: Db): Promise<number> => {
    const t0 = performance.now();
    await on.query('select 1');
    return performance.now() - t0;
  };
  const look = setInterval(() => {
    const looked = db.query<{ n: number }>("select count(*)::int as n from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend' and state <> 'idle'").then((r) => void busy.push(r[0]!.n), () => {});
    asking = looked.then(async () => {
      const straight = await timed(db);
      added.push((await timed(through)) - straight);
    }).catch(() => undefined);
  }, 1000);
  return async () => {
    clearInterval(lag);
    clearInterval(look);
    const seconds = (performance.now() - before.at) / 1000;
    const container = containerCounters(w.container);
    const processes = processSeconds(pids);
    const machine = machineTimes();
    await asking;
    const after = await statements(db);
    await db.close();
    await through.close();
    const ran = [...after].map(([id, a]) => ({ query: a.query.replace(/\s+/g, ' ').trim().slice(0, 400), calls: a.calls - (before.statements.get(id)?.calls ?? 0), ms: a.ms - (before.statements.get(id)?.ms ?? 0) })).filter((x) => x.calls > 0);
    const spent = ran.reduce((n, x) => n + x.ms, 0);
    const shares = (of: Readonly<Record<string, number>>): Record<string, number> => Object.fromEntries(Object.entries(of).map(([name, pid]) => [name, r2(((processes.get(pid) ?? NaN) - (before.processes.get(pid) ?? NaN)) / seconds)]));
    const dbCores = r2((container.usage - before.container.usage) / 1e6 / seconds);
    const hub = shares(w.hub);
    const bench = shares(w.bench);
    const busyShare = (machine.busy - before.machine.busy) / (machine.all - before.machine.all);
    return {
      seconds: Math.round(seconds),
      db: { cores: dbCores, of: w.dbCores, held: r2((container.held - before.container.held) / Math.max(1, container.periods - before.container.periods)) },
      connections: { mean: r2(busy.reduce((a, b) => a + b, 0) / Math.max(1, busy.length)), most: Math.max(0, ...busy), of: w.connections },
      hub,
      bench,
      lateMs: Math.round(late),
      relayMs: r2([...added].sort((a, b) => a - b)[Math.floor(added.length / 2)] ?? NaN),
      relaySetMs: w.delayMs,
      machine: r2(busyShare),
      others: r2(busyShare * cpus().length - dbCores - [...Object.values(hub), ...Object.values(bench)].reduce((a, b) => a + b, 0)),
      heavy: ran.sort((a, b) => b.ms - a.ms).slice(0, 10).map((x) => ({ share: r2(x.ms / Math.max(1, spent)), calls: x.calls, meanMs: r2(x.ms / x.calls), query: x.query })),
    };
  };
}

/**
 * What ran out, the most used first, and limits met together as one. A wait for a connection is a limit of
 * its own only while the database has processor to spare: with none, a
 * connection is held by a statement waiting for a core, and more of them
 * would only make that line longer. Held mostly by travel, they are short
 * because of the trips.
 */
export function ranOut(u: Used, request: Room['request']): string[] {
  const out: { what: string; used: number }[] = [];
  const db = u.db.cores / u.db.of;
  if (db >= OUT) out.push({ what: "the database's processor", used: db });
  const most = (web: boolean): number => Math.max(0, ...Object.entries(u.hub).filter(([name]) => name.startsWith('web') === web).map(([, share]) => share));
  if (most(true) >= OUT) out.push({ what: "Vantage's own web processes", used: most(true) });
  if (most(false) >= OUT) out.push({ what: "Vantage's own worker", used: most(false) });
  if (db < OUT && request.ms > 0 && request.pool / request.ms >= WAITS) out.push({ what: request.trips >= request.db / 2 ? 'trips to the database, which hold its connections' : 'connections to the database', used: request.pool / request.ms });
  const lines: { what: string; used: number }[] = [];
  for (const x of out.sort((a, b) => b.used - a.used)) {
    const last = lines.at(-1);
    if (last && last.used - x.used <= TOGETHER) last.what += ` and ${x.what}`;
    else lines.push(x);
  }
  return lines.map((x) => x.what);
}

/** The bench's own limits a level met. */
export function benchOut(u: Used, lost: number): string[] {
  return [
    ...Object.entries(u.bench).filter(([, share]) => share >= OUT).map(([name, share]) => `${name} used ${Math.round(share * 100)}% of a core`),
    ...(u.lateMs > LATE_MS ? [`its own work held a timer up by ${u.lateMs} ms`] : []),
    ...(u.machine >= OUT ? [`the machine's cores were ${Math.round(u.machine * 100)}% busy`] : []),
    ...(u.relayMs > u.relaySetMs + RELAY_SLACK_MS ? [`its relay added ${u.relayMs} ms to a trip, and is set to add ${u.relaySetMs}`] : []),
    ...(lost ? [`${lost} loads no hub answered`] : []),
  ];
}

const pc = (x: number): string => `${Math.round(x * 100)}%`;

/** A level's room in words, a line each. */
export function roomLines(r: Room): string[] {
  const shares = (of: Readonly<Record<string, number>>): string => Object.entries(of).map(([name, x]) => `${name} ${pc(x)}`).join(', ');
  return [
    `room at ${r.level}: ${r.out.length ? `${r.out[0]} ran out first${r.out.length > 1 ? `, then ${r.out.slice(1).join(', then ')}` : ''}` : 'nothing ran out'}; its people asked ${r.asked} loads a second and got ${r.got}; ${pc(r.failed)} of the loads they sent failed`,
    `  the database used ${r.db.cores} of ${r.db.of} cores, held back in ${pc(r.db.held)} of its periods; ${r.connections.mean} of the hub's ${r.connections.of} connections busy, ${r.connections.most} at most`,
    `  a request took ${r.request.ms} ms: ${r.request.pool} waiting for a connection, ${r.request.db} at the database, ${r.request.trips} of that on trips`,
    `  of one core each: ${shares(r.hub)}`,
    `  the bench: ${shares(r.bench)}, a timer ${r.lateMs} ms late at most, ${r.relayMs} ms added to a trip, the machine ${pc(r.machine)} busy, ${r.others} of its cores with other programs; ${r.benchOut.length ? `ITS OWN LIMIT WAS MET, so these times are not the hub's alone: ${r.benchOut.join('; ')}` : 'none of its own limits was met'}`,
    ...r.heavy.slice(0, 3).map((h) => `  ${pc(h.share)} of the database's time: ${h.calls} calls at ${h.meanMs} ms: ${h.query.slice(0, 140)}`),
  ];
}
