#!/usr/bin/env bun
/**
 * How fast the hub is on this machine, in one command and one number. It is
 * where Vantage's speed is measured (VAN-0012, VAN-0020): no copy of a hub
 * in use is made anywhere, and the busiest hub's own load ledger is the
 * witness (witness.ts).
 *
 *   bun scripts/bench/speed.ts [--only today,inbox] [--seconds 40] [--people 200 | 1,10,200]
 *     [--tier 1x | 10m | 10x] [--shape <file>] [--json out.json] [--delay <ms>]
 *   bun scripts/bench/speed.ts --trace --only board [--loads 5]
 *   bun scripts/bench/speed.ts --browser [--only today,inbox] [--loads 5] [--wire <ms>]
 *
 * `--trace` is the inner loop of a fix (perf/trace.ts): one person loads
 * each surface named a few times, and it prints why each is slow (each
 * request's trips and parts, the database's own time, the statements that
 * cost most, and each budget it misses) in about half a minute. Trace,
 * change, trace again; load 200 people only once one person is inside
 * every budget.
 *
 * `--browser` times each page a person opens whole, in Chromium, as one
 * person on the idle hub (browser.ts), until every panel holds its data,
 * and says what of it was the wire, the hub, and the browser. Each request
 * is held for one round trip on the wire the load model keeps
 * (wire.ts); `--wire` sets another, such as an office's, and `--wire 0`
 * none.
 *
 * It starts a Postgres of its own in Docker, held to the busiest hub's
 * database cores (DEPLOYED in surface-budgets.ts), builds a hub of made-up
 * data to the shape the first time, and keeps it. The shape is the
 * estate's own when the counts reader wrote one to
 * ~/.config/vantage/speed-shape.json (scripts/scenario/counts.ts, from the
 * busiest hub's census: counts and spreads, never a name), else the
 * made-up perf/shape.json; `--shape` names another. `--tier` picks the
 * size, one of three (VAN-0016): 1x is the shape as counted and the
 * default, 10m enough times it for ten million events, and 10x ten times
 * it. Each tier keeps a hub of its own, so moving between tiers fills
 * none again, and every run starts from a fresh copy of its tier's kept
 * hub, so two runs read the same rows. A tier takes its hub's size twice
 * on Docker's disk, the kept hub and the run's copy (about 1.8 KB an
 * event, so some 40 GB for 10m), and a run stops before a fill or a copy
 * the disk has no room for. The hub runs from this
 * checkout's code in the deployed shape (two web processes and a worker),
 * with the stand-in for mail and calendar beside it (outside.ts), so a
 * Timeline waits as a person's does; the stand-in is the estate's catalog
 * too, so the catalog push loads the database as it does on the busiest
 * hub. A run of several levels ends with the hub's jobs and loops beside
 * the busiest hub's. It loads the surfaces with 200
 * people and their agents (or each level `--people` names), prints each
 * against the bar, and prints last the one line a climb scores: the worst
 * p99, in ms.
 *
 * The hub reaches its Postgres through a relay (relay.ts) that holds each
 * trip as long as a trip to the busiest hub's database takes past one
 * here, so a page that makes many trips is as slow here as there. It
 * prints the delay it added and what a trivial statement takes through
 * it, beside the busiest hub's; `--delay` sets the delay instead, and
 * `--delay 0` runs without one. The database keeps its own statistics,
 * so the hub's Health room shows the database's own time. The hub's own
 * processes are not held to the deployed 2 cores each, since macOS has no
 * such limit: Vantage's own time here reads low beside the witness's.
 *
 * A failed load is often a fast one, so a surface with a failed load
 * counts at its slowest load. Everything a run starts it stops, and one run
 * works on a machine at a time. A new shape builds its tier's hub again.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, homedir } from 'node:os';
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { CATCH_UP_MS, lags, type Lag } from '../../packages/hub/src/models/model.ts';
import { MODELS } from '../../packages/hub/src/models/models.ts';
import { factsWaiting } from '../../packages/hub/src/tracking/item-facts.ts';
import type { Db } from '../../packages/hub/src/db/db.ts';
import { DEPLOYED } from '../../packages/hub/src/web/surface-budgets.ts';
import { FILL_POOL, fillScenario, settled } from '../../packages/hub/src/scenario/fill.ts';
import { totals, type Shape } from '../../packages/hub/src/scenario/shape.ts';
import { timePages } from './browser.ts';
import { startHub, type BenchHub } from './hub-process.ts';
import { manifestOf, type Manifest } from './perf/manifest.ts';
import { MODEL_FILE, type Model } from './perf/model.ts';
import { runBench, STORE_MS, subjects } from './perf/run.ts';
import { printTraces, traceSurfaces } from './perf/trace.ts';
import { delayFor, startRelayProcess, tripMs, type Relay } from './relay.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => (args.includes(`--${name}`) ? (args[args.indexOf(`--${name}`) + 1] ?? fallback) : fallback);
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);

const DIR = join(homedir(), '.cache', 'vantage', 'speed');
/** The sizes a run measures (VAN-0016): the shape as counted, the ten million event goal, and ten times the shape. There is no 100x. */
const TIERS = ['1x', '10m', '10x'] as const;
type Tier = (typeof TIERS)[number];
const TIER = opt('tier', '1x') as Tier;
if (!TIERS.includes(TIER)) {
  console.error(`--tier is one of ${TIERS.join(', ')}, not ${TIER} (VAN-0016)`);
  process.exit(2);
}
/** The Postgres the hub is tested on (.github/workflows/test.yml), as a container and a volume of this name. */
const IMAGE = 'postgres:17';
const CONTAINER = 'vantage-speed-pg';
/** The hub a run loads, and the tier's kept copy it is made from again each run: rows, files, and what it was built from. */
const RUN = 'vantage_speed';
const FILES = join(DIR, 'files');
const KEPT = `vantage_speed_kept_${TIER}`;
const FILES_KEPT = join(DIR, `files-kept-${TIER}`);
const BUILT = join(DIR, `built-${TIER}.json`);
/** The deployed shape (deploy/helm/vantage/values.yaml): two web processes and a worker, each with its share of the database's connections (db/shares.ts), on a database of the busiest hub's cores. */
const ENV = { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn', DB_CORES: String(DEPLOYED.dbCores), DB_PROCESSES: `web=${DEPLOYED.webs},worker=1` };
/** Building and ripening the kept hub is not measured: the hub sizes its pools for this machine's cores, so setup runs as fast as it can. */
const SETUP = { ...ENV, DB_CORES: String(Math.max(DEPLOYED.dbCores, cpus().length)) };
/** The estate's own shape, when the counts reader wrote one; else the made-up one beside the bench. */
const ESTATE_SHAPE = join(homedir(), '.config', 'vantage', 'speed-shape.json');
/** The lead the fill makes, who switches the stand-in on. */
const LEAD = 'person-1@example.com';
const OUTSIDE_TOKEN = 'bench-outside-stand-in';
/** Half seconds a run waits for its hub's read models before it stops and says which is behind. */
const CAUGHT_UP_TRIES = 240;

interface Kept {
  /** What the kept hub was built from: the shape's own text. */
  readonly key: string;
  readonly manifest: Manifest;
}

const freePort = async (): Promise<number> => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port;
  await probe.stop(true);
  if (port === undefined) throw new Error('no free port');
  return port;
};

/** The container this run started, by its id, so it stops that one and no other. */
let container: string | undefined;
let standIn: Subprocess | undefined;
let relay: Relay | undefined;
let hubs: BenchHub[] = [];
const stopAll = async (): Promise<void> => {
  for (const h of hubs) h.kill();
  relay?.stop();
  standIn?.kill('SIGTERM');
  await standIn?.exited;
  if (container) spawnSync('docker', ['stop', container]);
};

/**
 * Starts this bench's own Postgres on a free port; its rows live in a volume of their own, kept between runs.
 * It is held to the busiest hub's database cores. JIT is off, as on that server, so a plan takes the time here
 * that it takes there, and it keeps pg_stat_statements as that server does.
 */
async function postgres(): Promise<string> {
  mkdirSync(DIR, { recursive: true });
  const have = Number(spawnSync('docker', ['info', '--format', '{{.NCPU}}'], { encoding: 'utf8' }).stdout?.trim() || 0);
  if (have < DEPLOYED.dbCores) throw new Error(`Docker has ${have} cores and the busiest hub's database ${DEPLOYED.dbCores}; give Docker at least ${DEPLOYED.dbCores}`);
  const port = await freePort();
  const run = spawnSync('docker', ['run', '-d', '--rm', '--name', CONTAINER, '--cpus', String(DEPLOYED.dbCores), '-p', `127.0.0.1:${port}:5432`, '-v', `${CONTAINER}:/var/lib/postgresql/data`, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '--shm-size=1g', IMAGE, '-c', 'max_connections=200', '-c', 'shared_buffers=1GB', '-c', 'jit=off', '-c', 'shared_preload_libraries=pg_stat_statements', '-c', 'pg_stat_statements.track=top'], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(/already in use/.test(run.stderr) ? 'another speed run is working on this machine; wait for it to end' : `Postgres did not start; is Docker running?\n${run.stderr || run.error}`);
  container = run.stdout.trim();
  const url = `postgres://postgres@127.0.0.1:${port}/postgres`;
  for (let i = 0; ; i++) {
    const db = connectPostgres(url, silentLogger, { max: 1 });
    const up = await db.query('select 1').then(() => true, () => false);
    await db.close();
    if (up) return url;
    if (i === 150) throw new Error(`Postgres did not answer; see docker logs ${CONTAINER}`);
    await Bun.sleep(200);
  }
}

/** About what one event of a filled hub takes on disk, with its share of the items, indexes, and read models: twelve million events filled about 20 GB. Each copy checks its exact size again. */
const BYTES_PER_EVENT = 1_800;
const gb = (bytes: number): string => (bytes / 1e9).toFixed(1);

/** The bytes free where this bench's Postgres writes: Docker's own disk, which does not grow on its own. */
function freeBytes(): number {
  const df = spawnSync('docker', ['exec', container!, 'df', '-B1', '--output=avail', '/var/lib/postgresql/data'], { encoding: 'utf8' });
  return Number(df.stdout?.trim().split('\n').pop());
}

/** Stops before a write that would fill Docker's disk: Postgres then fails with an error that does not say so, and cannot start again until room is made. */
function room(need: number, what: string): void {
  const free = freeBytes();
  if (Number.isFinite(free) && free < need * 1.1) throw new Error(`${what} needs about ${gb(need)} GB of Docker's disk, and it has ${gb(free)} GB free; give Docker more disk (Docker Desktop, Settings, Resources), or remove volumes nothing needs`);
}

const sizeOf = async (admin: Db, name: string): Promise<number> => Number((await admin.query<{ n: string }>('select pg_database_size($1)::text as n', [name]))[0]!.n);

/** Builds the kept hub from the shape, once: its database and its files. */
async function build(server: string, shape: Shape, key: string, scale: number): Promise<Kept> {
  log(`build: this shape at ${scale} times has no kept hub yet; building one, once`);
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  for (const name of [RUN, KEPT]) await admin.exec(`drop database if exists ${name} with (force)`);
  const events = totals(shape, scale).events;
  room(2 * events * BYTES_PER_EVENT, `A hub of ${events.toLocaleString('en-US')} events and its kept copy`);
  for (const dir of [FILES, FILES_KEPT]) rmSync(dir, { recursive: true, force: true });
  const hub = await startHub(server, SETUP, undefined, { webs: 2, database: RUN, files: FILES });
  hubs.push(hub);
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: FILL_POOL });
  let kept: Kept;
  try {
    const built = await fillScenario(db, shape, scale, { log });
    log(`build: ${built.counts.items} items, ${built.counts.events} events, ${built.counts.documents} documents filled in ${Math.round(built.seconds)} s`);
    await settled(db, log);
    kept = { key, manifest: manifestOf(built, shape, scale) };
  } finally {
    await db.close();
    await hub.stop();
  }
  // A stopped hub's sessions end a moment after its processes do, and a template copy refuses while one is left.
  await admin.query('select pg_terminate_backend(pid, 10000) from pg_stat_activity where datname = $1', [RUN]);
  room(await sizeOf(admin, RUN), 'The kept copy of the filled hub');
  await admin.exec(`create database ${KEPT} template ${RUN}`);
  await admin.close();
  cpSync(FILES, FILES_KEPT, { recursive: true });
  writeFileSync(BUILT, JSON.stringify(kept, null, 1));
  log('build: kept');
  return kept;
}

/** Whether this Postgres still holds the kept hub: its volume may have been removed since. */
async function holds(server: string): Promise<boolean> {
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  const rows = await admin.query<{ n: number }>('select count(*)::int as n from pg_database where datname = $1', [KEPT]);
  await admin.close();
  return rows[0]!.n > 0;
}

/**
 * Brings the kept hub to this code: its migrations run, and every read model
 * is built at its version and caught up with the feed, with no facts left to
 * work out. A run copies it, so no run measures a model's first build. When
 * the kept hub is already there, this costs one start of the hub.
 */
async function ripen(server: string): Promise<void> {
  const hub = await startHub(server, SETUP, undefined, { webs: 2, database: KEPT, files: FILES_KEPT });
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
  try {
    for (let n = 0; ; n++) {
      const marks = new Map((await db.query<{ name: string; version: number }>('select name, version from feed_bookmarks')).map((r) => [r.name, Number(r.version)]));
      const built = MODELS.every((m) => marks.get(m.name) === m.version);
      const behind = built ? (await lags(db, MODELS)).reduce((sum, l) => sum + l.behind, 0) : undefined;
      const waiting = built ? (await factsWaiting(db)).marks : undefined;
      if (behind === 0 && waiting === 0) return;
      if (n % 30 === 0) log(built ? `kept: read models ${behind} positions behind, ${waiting} facts marks waiting` : 'kept: building the read models this code keeps');
      await Bun.sleep(1_000);
    }
  } finally {
    await db.close();
    await hub.stop();
  }
}

/** Puts the run's hub back to the kept one, rows and files. */
async function fresh(server: string): Promise<void> {
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  await admin.exec(`drop database if exists ${RUN} with (force)`);
  // A stopped hub's sessions end a moment after its processes do, and a template copy refuses while one is left.
  await admin.query('select pg_terminate_backend(pid, 10000) from pg_stat_activity where datname = $1', [KEPT]);
  room(await sizeOf(admin, KEPT), 'A fresh copy of the kept hub');
  await admin.exec(`create database ${RUN} template ${KEPT}`);
  await admin.close();
  const run = connectPostgres(Object.assign(new URL(server), { pathname: `/${RUN}` }).toString(), silentLogger, { max: 1 });
  await run.exec('create extension if not exists pg_stat_statements');
  await run.close();
  rmSync(FILES, { recursive: true, force: true });
  cpSync(FILES_KEPT, FILES, { recursive: true });
}

/** How many times the shape a tier fills (VAN-0016). */
function scaleOf(shape: Shape, tier: Tier): number {
  if (tier === '1x') return 1;
  if (tier === '10x') return 10;
  return Math.max(1, Math.ceil(10e6 / Math.max(1, totals(shape).events)));
}

/** Switches the stand-in's template on, so each Timeline reads mail and calendar, and waits for the stand-in to answer. */
async function reachOutside(db: Db, outside: string): Promise<void> {
  const on = await db.query<{ n: string }>('select count(*) as n from tool_switches where is_on');
  if (Number(on[0]?.n ?? 0) === 0) await db.query("insert into tool_switches (org_id, template, version, is_on, set_by) select org_id, 'bench-outside', 1, true, id from users where lower(email) = $1", [LEAD]);
  for (let i = 0; ; i++) {
    const res = await fetch(`${outside}/stats`, { method: 'DELETE' }).catch(() => undefined);
    if (res?.ok) return;
    if (i === 100) throw new Error(`the stand-in at ${outside} did not answer`);
    await Bun.sleep(100);
  }
}

/** The read models that have not folded the whole feed, how far each is behind, and for how many seconds. */
async function lagging(url: string): Promise<Lag[]> {
  const db = connectPostgres(url, silentLogger, { max: 1 });
  try {
    return (await lags(db, MODELS)).filter((l) => l.behind > 0);
  } finally {
    await db.close();
  }
}

/** A person who just saved waits for the read models to reach their save, up to CATCH_UP_MS a page, so a run that starts with one behind times that wait and not the page. */
async function caughtUp(url: string): Promise<void> {
  for (let i = 0; ; i++) {
    const behind = await lagging(url);
    if (!behind.length) return;
    if (i === CAUGHT_UP_TRIES) throw new Error(`the run's hub never caught up: ${behind.map((l) => `${l.model} ${l.behind} positions behind`).join(', ')}`);
    await Bun.sleep(500);
  }
}

async function main(): Promise<number> {
  const model = JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model;
  const levels = opt('people', '200').split(',').map(Number);
  const shapeFile = args.includes('--shape') ? opt('shape', '') : existsSync(ESTATE_SHAPE) ? ESTATE_SHAPE : join(import.meta.dir, 'perf', 'shape.json');
  const shapeText = readFileSync(shapeFile, 'utf8');
  const shape = JSON.parse(shapeText) as Shape;
  const scale = scaleOf(shape, TIER);
  log(`shape: ${shapeFile}, counted ${shape.counted}, tier ${TIER}, at ${scale} times`);
  const key = createHash('sha256').update(`${scale}\n${shapeText}`).digest('hex');
  const server = await postgres();
  const was = existsSync(BUILT) ? (JSON.parse(readFileSync(BUILT, 'utf8')) as Kept) : undefined;
  const kept = was?.key === key && existsSync(FILES_KEPT) && (await holds(server)) ? was : await build(server, shape, key, scale);
  await ripen(server);
  await fresh(server);

  const outsidePort = await freePort();
  const outside = `http://127.0.0.1:${outsidePort}`;
  standIn = Bun.spawn([process.execPath, join(import.meta.dir, 'outside.ts'), '--port', String(outsidePort)], { env: { ...process.env, OUTSIDE_TOKEN }, stdout: 'ignore', stderr: 'ignore' });
  const asked = args.includes('--delay') ? Number(opt('delay', '0')) : undefined;
  const d = asked === undefined ? await delayFor(server) : { delayMs: asked, directMs: await tripMs(server), busiestMs: NaN };
  relay = await startRelayProcess(server, d.delayMs);
  log(`relay: ${d.delayMs} ms added to each trip; a trivial statement takes ${(await tripMs(relay.url)).toFixed(2)} ms through it, ${d.directMs.toFixed(2)} ms straight${Number.isNaN(d.busiestMs) ? '' : `, ${d.busiestMs} ms on the busiest hub`}`);
  const tracing = args.includes('--trace');
  const hub = await startHub(relay.url, { ...ENV, ...(tracing ? { LOAD_TRACE: '1' } : {}), OUTSIDE_TOKEN, LOAD_STORE_MS: String(STORE_MS), JOB_RUNNER: JSON.stringify({ events: `${outside}/v1/events`, token: 'env:OUTSIDE_TOKEN', gate: outside }), CATALOG_PUSH: JSON.stringify({ url: `${outside}/catalog`, token: 'env:OUTSIDE_TOKEN' }) }, undefined, { webs: 2, database: RUN, files: FILES, straight: server });
  hubs.push(hub);
  const straight = Object.assign(new URL(server), { pathname: `/${RUN}` }).toString();
  try {
    const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
    await reachOutside(db, outside).finally(() => db.close());
    await caughtUp(straight);
    if (tracing) {
      const traces = await traceSurfaces(hub, server, kept.manifest, { only: args.includes('--only') ? opt('only', '').split(',') : undefined, loads: Number(opt('loads', '5')), model, log });
      printTraces(traces, model);
      if (args.includes('--json')) writeFileSync(opt('json', 'trace.json'), JSON.stringify(traces, null, 1));
      console.log(JSON.stringify({ value: Math.max(...traces.map((t) => t.ms)), over: traces.reduce((n, t) => n + t.over.length, 0) }));
      return 0;
    }
    if (args.includes('--browser')) {
      const wireMs = Number(opt('wire', String(model.wire?.tripMs ?? 0)));
      log(`wire: each request held ${wireMs} ms, one round trip`);
      const [one] = await subjects(hub, kept.manifest, kept.manifest.people.slice(0, 1));
      const pages = await timePages(hub.url, one!.subject, { only: args.includes('--only') ? opt('only', '').split(',') : undefined, loads: Number(opt('loads', '5')), wireMs, log });
      if (args.includes('--json')) writeFileSync(opt('json', 'browser.json'), JSON.stringify(pages, null, 1));
      console.log(JSON.stringify({ value: Math.max(...pages.map((p) => p.p95)), over: pages.filter((p) => p.p95 > p.budget.p99 || p.error).length }));
      return 0;
    }
    const result = await runBench(hub, server, kept.manifest, {
      levels,
      seconds: Number(opt('seconds', '40')),
      only: args.includes('--only') ? opt('only', '').split(',') : undefined,
      statements: false,
      redrawsPerMinute: 1,
      background: levels.length > 1,
      log,
    });
    // What the stand-in served: each Timeline's calls to mail and calendar, the waits it drew, and the catalog push's calls.
    const seen = (await (await fetch(`${outside}/stats`)).json()) as { sessions: number; callsPerSession: { p50: number; p95: number; max: number }; waits: { n: number; p50: number; p95: number; p99: number; max: number }; catalog: number };
    log(`the stand-in: ${seen.sessions} Timeline reads at ${seen.callsPerSession.p50} calls each (p95 ${seen.callsPerSession.p95}), waits p50/p95/p99 ${seen.waits.p50}/${seen.waits.p95}/${seen.waits.p99} ms, ${seen.catalog} catalog push calls`);
    if (args.includes('--json')) writeFileSync(opt('json', 'speed.json'), JSON.stringify({ ...result, outside: seen }, null, 1));
    // A failed load is often a fast one, so a surface with a failed load counts at its slowest load.
    const worst = (t: (typeof result.timings)[number]): number => (t.errors > 0 ? t.max : t.p99);
    const failed = result.timings.filter((t) => t.errors > 0);
    if (failed.length) console.error(`failed loads: ${failed.map((t) => `${t.surface} ${t.errors} of ${t.n} (${t.error?.slice(0, 80)})`).join('; ')}`);
    const at = (t: (typeof result.timings)[number]): string => (levels.length > 1 ? `${t.surface}.${t.level}` : t.surface);
    const metrics = Object.fromEntries(result.timings.flatMap((t) => [[`${at(t)}.p50`, t.p50], [`${at(t)}.p95`, t.p95], [`${at(t)}.p99`, t.p99]]));
    console.log(JSON.stringify({ value: Math.max(...result.timings.map(worst)), metrics: { ...metrics, failed: failed.reduce((n, t) => n + t.errors, 0) } }));
    return 0;
  } finally {
    // A worker folds the feed a few times a second, so one a moment behind is keeping up; past the longest a page waits, it is not.
    const behind = (await lagging(straight).catch(() => [])).filter((l) => l.seconds * 1000 > CATCH_UP_MS);
    log(behind.length ? `read models behind at the end: ${behind.map((l) => `${l.model} ${Math.round(l.seconds)} s`).join(', ')}; a page read after a save waited up to ${CATCH_UP_MS / 1000} s for them, so these times are not the pages' own` : 'read models: every one kept up to the end');
    await hub.stop();
  }
}

// A run stopped from outside stops what it started too, so the next run finds the machine free.
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => void stopAll().finally(() => process.exit(130)));

let code = 1;
try {
  code = await main();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
} finally {
  await stopAll();
}
process.exit(code);
