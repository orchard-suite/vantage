#!/usr/bin/env bun
/**
 * How fast the hub is on this machine, in one command and one number.
 *
 *   bun scripts/bench/speed.ts [--only today,inbox] [--seconds 40] [--people 200]
 *     [--shape scripts/bench/perf/shape.json] [--json out.json] [--delay <ms>]
 *   bun scripts/bench/speed.ts --trace --only board [--loads 5]
 *
 * `--trace` is the inner loop of a fix (perf/trace.ts): one person loads
 * each surface named a few times, and it prints why each is slow (each
 * request's trips and parts, the database's own time, the statements that
 * cost most, and each budget it misses) in about half a minute. Trace,
 * change, trace again; load 200 people only once one person is inside
 * every budget.
 *
 * It starts a Postgres of its own in Docker, builds a hub of made-up data the size
 * of a busy one (perf/shape.json) the first time, and keeps it. Every run
 * starts from a fresh copy of that hub, so two runs read the same rows.
 * The hub runs from this checkout's code in the deployed shape (two web
 * processes and a worker), with the stand-in for mail and calendar beside
 * it (outside.ts), so a Timeline waits as a person's does. It loads the
 * surfaces with 200 people and their agents, prints each against the bar,
 * and prints last the one line a climb scores: the worst p99, in ms.
 *
 * The hub reaches its Postgres through a relay (relay.ts) that holds each
 * trip as long as a trip to the busiest hub's database takes past one
 * here, so a page that makes many trips is as slow here as there. It
 * prints the delay it added and what a trivial statement takes through
 * it, beside the busiest hub's; `--delay` sets the delay instead, and
 * `--delay 0` runs without one. The database keeps its own statistics,
 * so the hub's Health room shows the database's own time.
 *
 * A failed load is often a fast one, so a surface with a failed load
 * counts at its slowest load. Everything a run starts it stops, and one run
 * works on a machine at a time. A new shape builds a new hub; `--shape` names one
 * the counts reader wrote (scripts/scenario/counts.ts).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Subprocess } from 'bun';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { lags } from '../../packages/hub/src/models/model.ts';
import { MODELS } from '../../packages/hub/src/models/models.ts';
import { factsWaiting } from '../../packages/hub/src/tracking/item-facts.ts';
import { FILL_POOL, fillScenario, settled } from '../scenario/fill.ts';
import type { Shape } from '../scenario/shape.ts';
import { startHub, type BenchHub } from './hub-process.ts';
import { manifestOf, type Manifest } from './perf/manifest.ts';
import { runBench } from './perf/run.ts';
import { printTraces, traceSurfaces } from './perf/trace.ts';
import { reachOutside } from './perf/step.ts';
import { delayFor, startRelay, tripMs, type Relay } from './relay.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => (args.includes(`--${name}`) ? (args[args.indexOf(`--${name}`) + 1] ?? fallback) : fallback);
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);

const DIR = join(homedir(), '.cache', 'vantage', 'speed');
/** The Postgres the hub is tested on (.github/workflows/test.yml), as a container and a volume of this name. */
const IMAGE = 'postgres:17';
const CONTAINER = 'vantage-speed-pg';
const BUILT = join(DIR, 'built.json');
/** The hub a run loads, and the copy it is made from again each run. */
const RUN = 'vantage_speed';
const KEPT = 'vantage_speed_kept';
const FILES = join(DIR, 'files');
const FILES_KEPT = join(DIR, 'files-kept');
/** The cores Docker gives the database: its container has no limit of its own. */
const CORES = spawnSync('docker', ['info', '--format', '{{.NCPU}}'], { encoding: 'utf8' }).stdout?.trim() || '4';
/** The deployed shape (deploy/helm/vantage/values.yaml): two web processes and a worker, each with its share of the database's connections (db/shares.ts). */
const ENV = { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn', DB_CORES: CORES, DB_PROCESSES: 'web=2,worker=1' };
const OUTSIDE_TOKEN = 'bench-outside-stand-in';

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
 * JIT is off, as on the perf twin's server, so a plan takes the time here that it takes there, and it keeps
 * pg_stat_statements as the busiest hub's server does.
 */
async function postgres(): Promise<string> {
  mkdirSync(DIR, { recursive: true });
  const port = await freePort();
  const run = spawnSync('docker', ['run', '-d', '--rm', '--name', CONTAINER, '-p', `127.0.0.1:${port}:5432`, '-v', `${CONTAINER}:/var/lib/postgresql/data`, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '--shm-size=1g', IMAGE, '-c', 'max_connections=200', '-c', 'shared_buffers=1GB', '-c', 'jit=off', '-c', 'shared_preload_libraries=pg_stat_statements', '-c', 'pg_stat_statements.track=top'], { encoding: 'utf8' });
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

/** Builds the kept hub from the shape, once: its database and its files. */
async function build(server: string, shape: Shape, key: string): Promise<Kept> {
  log('build: this shape has no kept hub yet; building one, once');
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  for (const name of [RUN, KEPT]) await admin.exec(`drop database if exists ${name} with (force)`);
  for (const dir of [FILES, FILES_KEPT]) rmSync(dir, { recursive: true, force: true });
  const hub = await startHub(server, ENV, undefined, { webs: 2, database: RUN, files: FILES });
  hubs.push(hub);
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: FILL_POOL });
  let kept: Kept;
  try {
    const built = await fillScenario(db, shape, 1, { log });
    log(`build: ${built.counts.items} items, ${built.counts.events} events, ${built.counts.documents} documents filled in ${Math.round(built.seconds)} s`);
    await settled(db, log);
    kept = { key, manifest: manifestOf(built, shape, 1) };
  } finally {
    await db.close();
    await hub.stop();
  }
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
  const hub = await startHub(server, ENV, undefined, { webs: 2, database: KEPT, files: FILES_KEPT });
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
  await admin.exec(`create database ${RUN} template ${KEPT}`);
  await admin.close();
  const run = connectPostgres(Object.assign(new URL(server), { pathname: `/${RUN}` }).toString(), silentLogger, { max: 1 });
  await run.exec('create extension if not exists pg_stat_statements');
  await run.close();
  rmSync(FILES, { recursive: true, force: true });
  cpSync(FILES_KEPT, FILES, { recursive: true });
}

async function main(): Promise<number> {
  const people = Number(opt('people', '200'));
  const shapeText = readFileSync(opt('shape', join(import.meta.dir, 'perf', 'shape.json')), 'utf8');
  const key = createHash('sha256').update(shapeText).digest('hex');
  const server = await postgres();
  const was = existsSync(BUILT) ? (JSON.parse(readFileSync(BUILT, 'utf8')) as Kept) : undefined;
  const kept = was?.key === key && existsSync(FILES_KEPT) && (await holds(server)) ? was : await build(server, JSON.parse(shapeText) as Shape, key);
  await ripen(server);
  await fresh(server);

  const outsidePort = await freePort();
  const outside = `http://127.0.0.1:${outsidePort}`;
  standIn = Bun.spawn([process.execPath, join(import.meta.dir, 'outside.ts'), '--port', String(outsidePort)], { env: { ...process.env, OUTSIDE_TOKEN }, stdout: 'ignore', stderr: 'ignore' });
  const asked = args.includes('--delay') ? Number(opt('delay', '0')) : undefined;
  const d = asked === undefined ? await delayFor(server) : { delayMs: asked, directMs: await tripMs(server), busiestMs: NaN };
  relay = await startRelay(server, d.delayMs);
  log(`relay: ${d.delayMs} ms added to each trip; a trivial statement takes ${(await tripMs(relay.url)).toFixed(2)} ms through it, ${d.directMs.toFixed(2)} ms straight${Number.isNaN(d.busiestMs) ? '' : `, ${d.busiestMs} ms on the busiest hub`}`);
  const tracing = args.includes('--trace');
  const hub = await startHub(relay.url, { ...ENV, ...(tracing ? { LOAD_TRACE: '1' } : {}), OUTSIDE_TOKEN, JOB_RUNNER: JSON.stringify({ events: `${outside}/v1/events`, token: 'env:OUTSIDE_TOKEN', gate: outside }) }, undefined, { webs: 2, database: RUN, files: FILES, straight: server });
  hubs.push(hub);
  try {
    const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
    await reachOutside(db, outside, log).finally(() => db.close());
    if (tracing) {
      const traces = await traceSurfaces(hub, server, kept.manifest, { only: args.includes('--only') ? opt('only', '').split(',') : undefined, loads: Number(opt('loads', '5')), log });
      printTraces(traces);
      if (args.includes('--json')) writeFileSync(opt('json', 'trace.json'), JSON.stringify(traces, null, 1));
      console.log(JSON.stringify({ value: Math.max(...traces.map((t) => t.ms)), over: traces.reduce((n, t) => n + t.over.length, 0) }));
      return 0;
    }
    const result = await runBench(hub, server, kept.manifest, {
      levels: [people],
      seconds: Number(opt('seconds', '40')),
      only: args.includes('--only') ? opt('only', '').split(',') : undefined,
      statements: false,
      redrawsPerMinute: 1,
      quick: true,
      log,
    });
    if (args.includes('--json')) writeFileSync(opt('json', 'speed.json'), JSON.stringify(result, null, 1));
    // A failed load is often a fast one, so a surface with a failed load counts at its slowest load.
    const worst = (t: (typeof result.timings)[number]): number => (t.errors > 0 ? t.max : t.p99);
    const failed = result.timings.filter((t) => t.errors > 0);
    if (failed.length) console.error(`failed loads: ${failed.map((t) => `${t.surface} ${t.errors} of ${t.n} (${t.error?.slice(0, 80)})`).join('; ')}`);
    const metrics = Object.fromEntries(result.timings.flatMap((t) => [[`${t.surface}.p50`, t.p50], [`${t.surface}.p95`, t.p95], [`${t.surface}.p99`, t.p99]]));
    console.log(JSON.stringify({ value: Math.max(...result.timings.map(worst)), metrics: { ...metrics, failed: failed.reduce((n, t) => n + t.errors, 0) } }));
    return 0;
  } finally {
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
