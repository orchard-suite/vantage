/**
 * One step of a twin's bench (VAN-0018), run inside the twin beside its
 * hub: make the crew, fill to the next stage, or measure the stage the
 * twin holds. Where it stands lives in the twin's own database, so each
 * job does one step and the next picks up from it; between a fill and its
 * measure the twin is saved at that stage (DEV-3005).
 */
import { databasePassword } from '../../../packages/hub/src/db/auth.ts';
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import type { Db } from '../../../packages/hub/src/db/db.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import { FILL_POOL, fillScenario, settled } from '../../scenario/fill.ts';
import { shapeOf, totals, type Census, type Shape } from '../../scenario/shape.ts';
import { remoteHub } from '../hub-process.ts';
import { runBench, type RunOptions, type RunResult } from './run.ts';
import { crewOf, merged, multipleOf, nextStep, stagesOf, type BenchState } from './stages.ts';

export interface StepOptions {
  readonly hub: string;
  readonly databaseUrl: string;
  readonly databaseAuth: 'azure' | 'password';
  readonly stages: readonly string[];
  readonly run: Omit<RunOptions, 'log'>;
  readonly log: (line: string) => void;
  /** The stand-in for the runtime and its gate (scripts/bench/outside.ts), when the twin has one. */
  readonly outside?: string;
}

/** What one step did, printed for the driver. */
export interface StepResult {
  readonly act: 'crew' | 'fill' | 'measure' | 'done';
  /** The stage the twin holds after the step. */
  readonly stage: string;
  /** The twin's events as a multiple of production's. */
  readonly multiple: number;
  readonly events: number;
  readonly seconds: number;
  readonly run?: RunResult;
  /** What the stand-in served while the stage was measured: the gate calls each Timeline read made, and the waits drawn. */
  readonly outside?: OutsideStats;
}

export interface OutsideStats {
  readonly gate: { readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number };
  readonly sessions: number;
  readonly callsPerSession: { readonly p50: number; readonly p95: number; readonly max: number };
  readonly waits: { readonly n: number; readonly p50: number; readonly p95: number; readonly p99: number; readonly max: number };
}

const LEAD = 'person-1@example.com';

export async function step(o: StepOptions): Promise<StepResult> {
  const started = performance.now();
  const db = connectPostgres(o.databaseUrl, silentLogger, { max: FILL_POOL, password: await databasePassword({ DATABASE_AUTH: o.databaseAuth }) });
  try {
    await promote(o.hub, db, o.log);
    let state = await read(db);
    if (!state) {
      // Production's shape is counted only on a twin the bench never wrote to: a census taken after an old fill would count the fill.
      const made = await db.query<{ n: string }>("select count(*) as n from users where lower(email) like 'person-%@example.com' and lower(email) <> $1", [LEAD]);
      if (Number(made[0]?.n ?? 0) > 0) throw new Error(`the twin holds ${made[0]!.n} people an earlier bench made and no record of its stages: copy production again`);
      state = { shape: shapeOf(await censusOf(o.hub)), stage: '', replicas: 0, measured: [] };
      await write(db, state);
      o.log(`step: production holds ${totals(state.shape).items} items and ${totals(state.shape).events} events`);
    }
    const stages = stagesOf(state.shape, o.stages);
    o.log(`step: stages ${stages.map((s) => `${s.name} (+${s.replicas})`).join(', ')}; the twin holds ${state.stage || 'production alone'}`);
    const next = nextStep(state, stages);
    const done = (act: StepResult['act'], s: BenchState, run?: RunResult, outside?: OutsideStats): StepResult => ({ act, stage: s.stage, multiple: multipleOf(s), events: totals(s.shape).events + (s.manifest?.counts.events ?? 0), seconds: Math.round((performance.now() - started) / 1000), ...(run ? { run } : {}), ...(outside ? { outside } : {}) });
    if (next.act === 'done') return done('done', state);
    if (next.act === 'measure') {
      if (o.outside) await reachOutside(db, o.outside, o.log);
      const run = await runBench(remoteHub(o.hub, o.databaseUrl), o.databaseUrl, state.manifest!, { ...o.run, databaseAuth: o.databaseAuth, log: o.log });
      const outside = o.outside ? ((await (await fetch(`${o.outside}/stats`)).json()) as OutsideStats) : undefined;
      state = { ...state, measured: [...state.measured, next.stage] };
      await write(db, state);
      return done('measure', state, run, outside);
    }
    const crew = next.act === 'crew';
    const shape: Shape = crew ? crewOf(state.shape) : state.shape;
    const to = crew ? (stages[0]!.replicas === 0 ? stages[0]!.name : '') : next.to.name;
    const add = crew ? 1 : next.to.replicas - state.replicas;
    await write(db, { ...state, pending: to || 'the crew' });
    // The twin holds real data, so every key a fill makes carries a mark no real key has.
    const mark = `Z${String.fromCharCode(65 + Math.floor(Math.random() * 26), 65 + Math.floor(Math.random() * 26))}`;
    o.log(`step: ${crew ? 'making the crew' : `filling to ${to}`}: ${totals(shape, add).items} items, ${totals(shape, add).events} events, ${totals(shape, add).people} people`);
    const built = await fillScenario(db, shape, add, { log: o.log, mark, first: state.manifest?.people.length ?? 0 });
    // The stage is measured once the twin has drawn and indexed what the fill made.
    await settled(db, o.log);
    state = { shape: state.shape, stage: to, replicas: crew ? 0 : next.to.replicas, measured: [], manifest: merged(state.manifest, built, state.shape, crew ? 0 : next.to.replicas) };
    await write(db, state);
    return done(crew ? 'crew' : 'fill', state);
  } finally {
    await db.close();
  }
}

/**
 * Readies a measure of what people wait on outside the hub: a personal
 * live template switched on, so every person's Timeline opens a session at
 * the stand-in, and the stand-in's count started again. A twin whose
 * production already switched one on keeps it.
 */
export async function reachOutside(db: Db, outside: string, log: (line: string) => void): Promise<void> {
  const on = await db.query<{ n: string }>('select count(*) as n from tool_switches where is_on');
  if (Number(on[0]?.n ?? 0) === 0) {
    await db.query("insert into tool_switches (org_id, template, version, is_on, set_by) select org_id, 'bench-outside', 1, true, id from users where lower(email) = $1", [LEAD]);
    log('step: switched the stand-in template on, so each Timeline reads mail and calendar');
  }
  // The stand-in deploys with this job, so it may still be starting.
  for (let i = 0; ; i++) {
    const res = await fetch(`${outside}/stats`, { method: 'DELETE' }).catch(() => undefined);
    if (res?.ok) return;
    if (i === 60) throw new Error(`the stand-in at ${outside} did not answer in five minutes; is it deployed with the bench?`);
    await Bun.sleep(5000);
  }
}

async function read(db: Db): Promise<BenchState | undefined> {
  await db.exec('create schema if not exists bench; create table if not exists bench.state (id int primary key, state jsonb not null)');
  const rows = await db.query<{ state: BenchState }>('select state from bench.state where id = 1');
  return rows[0]?.state;
}

async function write(db: Db, state: BenchState): Promise<void> {
  await db.query('insert into bench.state (id, state) values (1, $1) on conflict (id) do update set state = excluded.state', [JSON.stringify(state)]);
}

/** Signs the bench's lead in to the twin, then makes them its admin in the twin's own database: the twin is a copy, and nothing of production's changes. */
async function promote(hub: string, db: Db, log: (line: string) => void): Promise<void> {
  await call(hub, 'GET', '/me');
  const rows = await db.query<{ id: string }>("update users set system_role = 'platform' where lower(email) = $1 returning id", [LEAD]);
  if (!rows.length) throw new Error(`${LEAD} signed in but has no row in the twin's database; is the database the twin's?`);
  // Each web process remembers a sign-in for a while, so the new role
  // shows only once every process has read it again: five answers in a row.
  for (let seen = 0, i = 0; seen < 5; i++) {
    if (i === 60) throw new Error(`the twin did not see ${LEAD} as its admin within ten minutes`);
    seen = (await call<{ system?: string }>(hub, 'GET', '/me')).system === 'platform' ? seen + 1 : 0;
    if (seen < 5) await Bun.sleep(seen ? 200 : 10_000);
  }
  log(`step: ${LEAD} is the twin's admin`);
}

/** The twin's newest census, counted now when it has none. */
async function censusOf(hub: string): Promise<Census> {
  const get = async (): Promise<Census | null> => (await call<{ view: { census: Census | null } }>(hub, 'GET', '/admin/load?hours=1')).view.census;
  const had = await get();
  if (had) return had;
  await call(hub, 'POST', '/admin/load/census');
  for (let i = 0; i < 60; i++) {
    await Bun.sleep(10_000);
    const got = await get();
    if (got) return got;
  }
  throw new Error('the twin did not count itself within ten minutes');
}

/** One call to the twin as the lead, signed in by the proxy's headers. */
async function call<T = unknown>(hub: string, method: string, path: string): Promise<T> {
  const res = await fetch(`${hub}/api/v1${path}`, { method, headers: { 'x-forwarded-user': LEAD, 'x-forwarded-email': LEAD, origin: hub, accept: 'application/json' } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}
