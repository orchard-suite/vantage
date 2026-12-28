#!/usr/bin/env bun
/**
 * How fast the hub is on this machine, in one command and one number. It is
 * where Vantage's speed is measured (VAN-0012, VAN-0020): no copy of a hub
 * in use is made anywhere, and the busiest hub's own load ledger is the
 * witness (witness.ts).
 *
 *   bun scripts/bench/speed.ts [--only today,inbox] [--seconds 40] [--people 200 | 1,10,200]
 *     [--tier 1x | 10m | 10x] [--shape <file>] [--json out.json] [--delay <ms>] [--cores <n>] [--webs <n>]
 *   bun scripts/bench/speed.ts --trace --only board [--loads 5] [--item <key>]
 *   bun scripts/bench/speed.ts --browser [--only today,inbox] [--loads 5] [--wire <ms>]
 *
 * `--trace` is the inner loop of a fix (perf/trace.ts): one person loads
 * each surface named a few times, and it prints why each is slow (each
 * request's trips, statements, and parts, the database's own time, the
 * statements that cost most, and each budget it misses) in about half a
 * minute; `--item` opens that item in place of each person's own. Trace,
 * change, trace again: the budgets say what to cut next, and the
 * 200-person score against the bar says when the fix is done.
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
 * hub, so two runs read the same rows. The kept hub's people are ready to
 * work, so a run only measures: what each works on is found once, when
 * the hub is built, on all of Docker's cores, and their Todays are opened
 * once a day. A tier takes its hub's size twice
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
 * Past 200 people a run measures room, never the bar (VAN-0012, "Room
 * above 200"): `--people 500`, `--people 1000`, or both at once. The shape
 * counts far fewer people than that, and several sessions of one person
 * wait on each other's saves as two people never do. So such a run has a
 * kept hub of its own, the same shape held by a thousand people: the same
 * items and documents, each person holding fewer. After each level of people
 * at once the run says what it used and what ran out first (perf/room.ts),
 * and whether the bench met a limit of its own. `--cores` gives the
 * database more cores than the busiest hub's, and `--webs` the hub more
 * web processes, to find the size a level needs; the bar is judged only
 * at the deployed shape, which is what a run has with neither.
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
import { minuteKey } from '../../packages/hub/src/worker/cron.ts';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { hubTotal } from '../../packages/hub/src/db/shares.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { CATCH_UP_MS, lags } from '../../packages/hub/src/models/model.ts';
import { MODELS } from '../../packages/hub/src/models/models.ts';
import { readMigrations } from '../../packages/hub/src/db/migrate.ts';
import { ASKS_MARK, RULES_VERSION } from '../../packages/hub/src/tracking/ask-settle.ts';
import { feedBound } from '../../packages/hub/src/tracking/feed.ts';
import { factsWaiting } from '../../packages/hub/src/tracking/item-facts.ts';
import type { Db } from '../../packages/hub/src/db/db.ts';
import { DEPLOYED } from '../../packages/hub/src/web/surface-budgets.ts';
import { FILL_POOL, fillScenario, settled } from '../../packages/hub/src/scenario/fill.ts';
import { totals, type Shape } from '../../packages/hub/src/scenario/shape.ts';
import { timePages } from './browser.ts';
import { inForeground, whenLeft } from './foreground.ts';
import { CLIENT_LIMIT, startHub, type BenchHub } from './hub-process.ts';
import { manifestOf, type Manifest } from './perf/manifest.ts';
import { MODEL_FILE, type Model } from './perf/model.ts';
import { countFacts, dayNow, openDays, subjects, type Ready } from './perf/ready.ts';
import { runBench, STORE_MS } from './perf/run.ts';
import { copyStamp, setCopyStamp, stampOf } from './perf/stamp.ts';
import { caughtUp, daysInTurn, desksToToday, desksWaiting, inMemory, lagging, movesBy, readied, wantMissingDesks } from './perf/settle.ts';
import { printTraces, traceSurfaces } from './perf/trace.ts';
import { quiet, type Quiet } from './quiet.ts';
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
/** The most people the bar is held at (VAN-0021), and the people a run past them has: past the bar a run measures room. */
const BAR_PEOPLE = 200;
const ROOM_PEOPLE = 1000;
const LEVELS = opt('people', String(BAR_PEOPLE)).split(',').map(Number);
const MOST = Math.max(...LEVELS);
/** The people a run past the bar has a hub for; none at the bar, where the shape's own people work. */
const ROOM = MOST > BAR_PEOPLE ? Math.max(ROOM_PEOPLE, MOST) : undefined;
/** The database's cores and the hub's web processes: the busiest hub's, unless the run asks for others. */
const CORES = Number(opt('cores', String(DEPLOYED.dbCores)));
const WEBS = Number(opt('webs', String(DEPLOYED.webs)));
/** The Postgres the hub is tested on (.github/workflows/test.yml), as a container and a volume of this name. */
const IMAGE = 'postgres:17';
const CONTAINER = 'vantage-speed-pg';
/** The hub a run loads, and the tier's kept copy it is made from again each run: rows, files, and what it was built from. */
const RUN = 'vantage_speed';
const FILES = join(DIR, 'files');
const NAME = ROOM ? `${TIER}_${ROOM}` : TIER;
const KEPT = `vantage_speed_kept_${NAME}`;
const FILES_KEPT = join(DIR, `files-kept-${NAME}`);
const BUILT = join(DIR, `built-${NAME}.json`);
/** The deployed shape (deploy/helm/vantage/values.yaml): two web processes and a worker, each with its share of the database's connections (db/shares.ts), on a database of the busiest hub's cores. */
const ENV = { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn', DB_CORES: String(CORES), DB_PROCESSES: `web=${WEBS},worker=1` };
/** Building and ripening the kept hub is not measured: the hub sizes its pools for this machine's cores, so setup runs as fast as it can. */
const SETUP = { ...ENV, DB_CORES: String(Math.max(CORES, cpus().length)), DB_PROCESSES: `web=${DEPLOYED.webs},worker=1` };
/** The estate's own shape, when the counts reader wrote one; else the made-up one beside the bench. */
const ESTATE_SHAPE = join(homedir(), '.config', 'vantage', 'speed-shape.json');
/** The lead the fill makes, who switches the stand-in on. */
const LEAD = 'person-1@example.com';
const OUTSIDE_TOKEN = 'bench-outside-stand-in';

interface Kept {
  /** What the kept hub was built from: the shape's own text. */
  readonly key: string;
  readonly manifest: Manifest;
  /** Its people ready to work, the code that readied them, and the day their Todays were opened. */
  readonly ready?: { readonly by: string; readonly day: string; readonly people: readonly Ready[] };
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
let still: Quiet | undefined;
let hubs: BenchHub[] = [];
const stopAll = async (): Promise<void> => {
  for (const h of hubs) h.kill();
  relay?.stop();
  still?.end();
  standIn?.kill('SIGTERM');
  await standIn?.exited;
  if (container) spawnSync('docker', ['stop', container]);
};

/**
 * Starts this bench's own Postgres on a free port; its rows live in a volume of their own, kept between runs.
 * It has all of Docker's cores while the kept hub is made ready, and is held
 * to the run's (`holdTo`) before anything is timed. JIT is off, as on that
 * server, so a plan takes the time here that it takes there, and it keeps
 * pg_stat_statements as that server does.
 */
async function postgres(): Promise<string> {
  mkdirSync(DIR, { recursive: true });
  const port = await freePort();
  const all = Number(spawnSync('docker', ['info', '--format', '{{.NCPU}}'], { encoding: 'utf8' }).stdout);
  if (all && all < CORES) throw new Error(`Docker has ${all} cores and this run's database ${CORES}; give Docker at least ${CORES}`);
  const run = spawnSync('docker', ['run', '-d', '--rm', '--name', CONTAINER, '--cpus', String(all || CORES), '-p', `127.0.0.1:${port}:5432`, '-v', `${CONTAINER}:/var/lib/postgresql/data`, '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '--shm-size=1g', IMAGE, '-c', 'max_connections=200', '-c', 'shared_buffers=1GB', '-c', 'jit=off', '-c', 'shared_preload_libraries=pg_stat_statements', '-c', 'pg_stat_statements.track=top'], { encoding: 'utf8' });
  if (run.status !== 0) {
    throw new Error(/already in use/.test(run.stderr) ? 'another speed run is working on this machine; wait for it to end' : `Postgres did not start; is Docker running?\n${run.stderr || run.error}`);
  }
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

/** Holds the database to this many cores from here on. */
function holdTo(cores: number): void {
  const held = spawnSync('docker', ['update', '--cpus', String(cores), container!], { encoding: 'utf8' });
  if (held.status !== 0) throw new Error(`the database could not be held to ${cores} cores: ${held.stderr}`);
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

/** Whether this Postgres holds a database of this name: the kept hub's volume may have been removed since. */
async function holds(server: string, name: string): Promise<boolean> {
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  const rows = await admin.query<{ n: number }>('select count(*)::int as n from pg_database where datname = $1', [name]);
  await admin.close();
  return rows[0]!.n > 0;
}

/** Where the kept hub stands against this code: what of it a start of the hub would still bring up to date. */
interface Ripeness {
  /** Migrations this code has that the kept hub has not run. */
  readonly migrations: number;
  /** Whether every read model is built at this code's version. */
  readonly built: boolean;
  /** Positions the read models have not folded, once built. */
  readonly behind: number;
  /** Positions the question pass has not settled by this code's rules, or the whole feed when it keeps others. */
  readonly asks: number;
  /** Facts marks left to work out. */
  readonly waiting: number;
  /** People whose Desk is still to build: a kept Desk is built again each day, and a run on a new day would time that. */
  readonly desks: number;
  /** The end of the feed. */
  readonly bound: number;
}

const ripe = (r: Ripeness): boolean => r.migrations === 0 && r.built && r.behind === 0 && r.asks === 0 && r.waiting === 0 && r.desks === 0;

async function ripeness(db: Db): Promise<Ripeness> {
  const ran = new Set((await db.query<{ name: string }>('select name from schema_migrations')).map((r) => r.name));
  const marks = new Map((await db.query<{ name: string; version: number; position: string }>('select name, version, position from feed_bookmarks')).map((r) => [r.name, { version: Number(r.version), position: Number(r.position) }]));
  const bound = await feedBound(db);
  const built = MODELS.every((m) => marks.get(m.name)?.version === m.version);
  const asks = marks.get(ASKS_MARK);
  return {
    migrations: readMigrations().filter((m) => !ran.has(m.name)).length,
    built,
    behind: built ? (await lags(db, MODELS)).reduce((sum, l) => sum + l.behind, 0) : 0,
    asks: asks?.version === RULES_VERSION ? Math.max(0, bound - asks.position) : bound,
    waiting: built ? (await factsWaiting(db)).marks : 0,
    desks: await desksWaiting(db),
    bound,
  };
}

/**
 * Brings the kept hub to this code: its migrations run, every read model is
 * built at its version, and every follower of the feed has read it to the
 * end, with no facts left to work out. The question pass is a follower that
 * writes (ask-settle.ts): left behind, each start settles a share of it,
 * tells a few hundred people, and leaves the read models that much to fold
 * again, and the run's copy would settle the rest while it measures. A run
 * copies the kept hub, so no run measures a model's first build or a
 * follower's catch-up. Everyone's Desk is kept too, as on a hub people
 * work from each day. A kept hub already there costs one look and no
 * start: the run's own hub runs what a release adds after its migrations,
 * and waits for what that moves. Else it starts the hub and waits; the
 * question pass's bookmark moves once what it read is settled, and its own
 * tells move the feed past it, so the hub is caught up when two looks a
 * second apart find it ripe at the same end of the feed. A hub that stops
 * getting closer ends the run and says what is stuck (`movesBy`).
 */
async function ripen(server: string): Promise<void> {
  const kept = Object.assign(new URL(server), { pathname: `/${KEPT}` }).toString();
  const first = connectPostgres(kept, silentLogger, { max: 1 });
  const now = await desksToToday(first).then(() => ripeness(first)).finally(() => first.close());
  if (ripe(now)) return;
  await clockNow(server, KEPT);
  const hub = await startHub(server, SETUP, undefined, { webs: 2, database: KEPT, files: FILES_KEPT });
  hubs.push(hub);
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
  try {
    let still: number | undefined;
    let asked = false;
    const moves = movesBy(db);
    for (let n = 0; ; n++) {
      const r = await ripeness(db);
      await moves(r);
      if (r.built && r.behind === 0 && !asked) {
        await wantMissingDesks(db);
        asked = true;
      }
      if (ripe(r) && still === r.bound) return;
      still = ripe(r) ? r.bound : undefined;
      if (!ripe(r) && n % 30 === 0) log(r.built ? `kept: read models ${r.behind} positions behind, the question pass ${r.asks}, ${r.waiting} facts marks and ${r.desks} Desks waiting` : 'kept: building the read models this code keeps');
      await Bun.sleep(1_000);
    }
  } catch (err) {
    // A worker that is stuck never finishes a stop that waits for its passes.
    hub.kill();
    throw err;
  } finally {
    await db.close();
    await hub.stop();
  }
}

/**
 * Readies the kept hub's people, once, so each run's copy holds them ready
 * and a run only measures. On a later day it opens their Todays again and
 * nothing more. A hub with fewer made-up people than its largest level has
 * each of them work in several sessions at once.
 */
async function readyKept(server: string, kept: Kept, outside: string): Promise<Kept> {
  const day = dayNow();
  const by = createHash('sha256').update(readFileSync(join(import.meta.dir, 'perf', 'ready.ts'))).digest('hex');
  const was = kept.ready?.by === by ? kept.ready : undefined;
  if (was?.day === day) return kept;
  const started = performance.now();
  await clockNow(server, KEPT);
  const hub = await startHub(server, { ...SETUP, ...outsideEnv(outside) }, undefined, { webs: 2, database: KEPT, files: FILES_KEPT });
  hubs.push(hub);
  const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
  const { people: all } = kept.manifest;
  const count = ROOM ?? BAR_PEOPLE;
  let people = was?.people;
  try {
    await reachOutside(db, outside);
    log(`kept: ${was ? "opening each person's Today for the day" : `readying ${count} people, once`}`);
    if (people) await openDays(hub, all, day);
    else people = await subjects(hub, kept.manifest, Array.from({ length: count }, (_, i) => all[i % all.length]!));
    await countFacts(db);
    await readied(hub.databaseUrl, log);
  } finally {
    await db.close();
    await hub.stop();
  }
  // A server's own housekeeping keeps what it knows of its tables fresh; a copy made before that ran plans its statements on old counts.
  const own = connectPostgres(Object.assign(new URL(server), { pathname: `/${KEPT}` }).toString(), silentLogger, { max: 1 });
  await own.exec('vacuum (analyze)').finally(() => own.close());
  const now: Kept = { ...kept, ready: { by, day, people } };
  writeFileSync(BUILT, JSON.stringify(now, null, 1));
  log(`kept: ready in ${Math.round((performance.now() - started) / 1000)} s`);
  return now;
}

/** Where a hub finds the stand-in: its runtime's events and gate. */
const outsideEnv = (outside: string): Record<string, string> => ({ OUTSIDE_TOKEN, JOB_RUNNER: JSON.stringify({ events: `${outside}/v1/events`, token: 'env:OUTSIDE_TOKEN', gate: outside }) });

/**
 * Makes the next run's copy once this run's hub stopped, after its results
 * are out, and stamps it with the kept hub it was copied from. The next
 * run takes it as it stands while the kept hub still matches the stamp;
 * it removes the stamp before its hub writes, so a run stopped midway
 * leaves the next to copy again.
 */
async function ahead(server: string, stamp: string): Promise<void> {
  const started = performance.now();
  await fresh(server);
  await setCopyStamp(server, RUN, stamp);
  log(`fresh: the next run's copy of the kept hub made in ${((performance.now() - started) / 1000).toFixed(1)} s`);
}

/**
 * Puts the run's hub back to the kept one, rows and files. The files are
 * thousands of small ones and a run writes few, so they are synced: only
 * what the last run wrote or removed is put back, beside the copy of the
 * rows.
 */
async function fresh(server: string): Promise<void> {
  // An older checkout keeps its stamp in a file, and would take this copy for its own.
  for (const tier of TIERS) rmSync(join(DIR, `fresh-${tier}.json`), { force: true });
  const files = Bun.spawn(['rsync', '-a', '--delete', `${FILES_KEPT}/`, `${FILES}/`], { stdout: 'ignore', stderr: 'pipe' });
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  await admin.exec(`drop database if exists ${RUN} with (force)`);
  // A stopped hub's sessions end a moment after its processes do, and a template copy refuses while one is left.
  await admin.query('select pg_terminate_backend(pid, 10000) from pg_stat_activity where datname = $1', [KEPT]);
  room(await sizeOf(admin, KEPT), 'A fresh copy of the kept hub');
  await admin.exec(`create database ${RUN} template ${KEPT} strategy file_copy`);
  await admin.close();
  const run = connectPostgres(Object.assign(new URL(server), { pathname: `/${RUN}` }).toString(), silentLogger, { max: 1 });
  await run.exec('create extension if not exists pg_stat_statements');
  await run.close();
  if ((await files.exited) !== 0) throw new Error(`the kept hub's files did not sync to the run's: ${await new Response(files.stderr).text()}`);
}

/**
 * Sets a hub's schedule clock to this minute. A worker that starts catches
 * up on the time every worker was down, so a copy whose clock stopped before
 * the nightly jobs would start on them, and a run would time their locks;
 * a kept hub that did would hand them to every run.
 */
async function clockNow(server: string, database: string): Promise<void> {
  const run = connectPostgres(Object.assign(new URL(server), { pathname: `/${database}` }).toString(), silentLogger, { max: 1 });
  await run.query('update schedule_clock set minute = $1', [minuteKey(new Date())]);
  await run.close();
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

async function main(): Promise<number> {
  const model = JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model;
  const levels = LEVELS;
  const shapeFile = args.includes('--shape') ? opt('shape', '') : existsSync(ESTATE_SHAPE) ? ESTATE_SHAPE : join(import.meta.dir, 'perf', 'shape.json');
  const counted = JSON.parse(readFileSync(shapeFile, 'utf8')) as Shape;
  const shape: Shape = ROOM ? { ...counted, people: Math.max(counted.people, ROOM) } : counted;
  const shapeText = ROOM ? JSON.stringify(shape) : readFileSync(shapeFile, 'utf8');
  const scale = scaleOf(shape, TIER);
  log(`shape: ${shapeFile}, counted ${shape.counted}, tier ${TIER}, at ${scale} times${ROOM ? `, held by ${shape.people} people` : ''}; the database has ${CORES} cores and the hub ${WEBS} web processes`);
  const key = createHash('sha256').update(`${scale}\n${shapeText}`).digest('hex');
  still = await quiet(log);
  const server = await postgres();
  const was = existsSync(BUILT) ? (JSON.parse(readFileSync(BUILT, 'utf8')) as Kept) : undefined;
  const found = was?.key === key && existsSync(FILES_KEPT) && (await holds(server, KEPT)) ? was : await build(server, shape, key, scale);
  const outsidePort = await freePort();
  const outside = `http://127.0.0.1:${outsidePort}`;
  standIn = Bun.spawn([process.execPath, join(import.meta.dir, 'outside.ts'), '--port', String(outsidePort)], { env: { ...process.env, OUTSIDE_TOKEN }, stdout: 'ignore', stderr: 'ignore' });
  await ripen(server);
  const kept = await readyKept(server, found, outside);
  const stamp = await stampOf(server, KEPT, kept.key);
  if ((await copyStamp(server, RUN)) === stamp) await setCopyStamp(server, RUN, null);
  else await fresh(server);
  await clockNow(server, RUN);
  const straight = Object.assign(new URL(server), { pathname: `/${RUN}` }).toString();
  const copy = connectPostgres(straight, silentLogger, { max: 1 });
  await daysInTurn(copy).then(() => inMemory(copy)).finally(() => copy.close());
  log("fresh: the run's copy is in memory");
  holdTo(CORES);
  const asked = args.includes('--delay') ? Number(opt('delay', '0')) : undefined;
  const d = asked === undefined ? await delayFor(server) : { delayMs: asked, directMs: await tripMs(server), busiestMs: NaN };
  relay = await startRelayProcess(server, d.delayMs);
  log(`relay: ${d.delayMs} ms added to each trip; a trivial statement takes ${(await tripMs(relay.url)).toFixed(2)} ms through it, ${d.directMs.toFixed(2)} ms straight${Number.isNaN(d.busiestMs) ? '' : `, ${d.busiestMs} ms on the busiest hub`}`);
  const tracing = args.includes('--trace');
  const hub = await startHub(relay.url, { ...ENV, ...(tracing ? { LOAD_TRACE: '1' } : {}), ...outsideEnv(outside), LOAD_STORE_MS: String(STORE_MS), CATALOG_PUSH: JSON.stringify({ url: `${outside}/catalog`, token: 'env:OUTSIDE_TOKEN' }) }, undefined, { webs: WEBS, database: RUN, files: FILES, straight: server });
  hubs.push(hub);
  try {
    const db = connectPostgres(hub.databaseUrl, silentLogger, { max: 1 });
    await reachOutside(db, outside).finally(() => db.close());
    await caughtUp(straight);
    if (tracing) {
      const traces = await traceSurfaces(hub, server, kept.manifest, { only: args.includes('--only') ? opt('only', '').split(',') : undefined, item: args.includes('--item') ? opt('item', '') : undefined, loads: Number(opt('loads', '5')), model, log });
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
    const result = await Promise.race([hub.fell, runBench(hub, server, kept.manifest, {
      levels,
      seconds: Number(opt('seconds', '40')),
      only: args.includes('--only') ? opt('only', '').split(',') : undefined,
      statements: false,
      redrawsPerMinute: 1,
      background: levels.length > 1,
      people: kept.ready!.people,
      readied: () => readied(straight, log),
      watched: {
        container: container!,
        dbCores: CORES,
        straight,
        relayed: hub.databaseUrl,
        delayMs: d.delayMs,
        connections: hubTotal(CORES, { web: WEBS, worker: 1 }),
        hub: hub.pids,
        bench: { 'the bench': process.pid, ...(relay.pid === undefined ? {} : { 'its relay': relay.pid }), 'its stand-in': standIn.pid },
      },
      log,
    })]);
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
    // The run's rows are thrown away, so nothing waits for its hub to put its work down.
    hub.kill();
    await ahead(server, stamp).catch((err: Error) => log(`fresh: the next run's copy was not made, so it makes its own: ${err.message}`));
  }
}

/** Requests the bench holds open at once at most: each person's own, their agent's, and their chat's stream, with room to spare. */
const OPEN_AT_ONCE = 20_000;
// Bun reads its client's limit once, as a process starts, so a run started without one starts itself again with it: at the default of 256 the open chats of 500 people take every place, and no load is ever sent.
if (process.env[CLIENT_LIMIT] === undefined) process.exit(await inForeground([process.execPath, import.meta.path, ...args], { [CLIENT_LIMIT]: String(OPEN_AT_ONCE) }));

// A run stopped from outside stops what it started too, so the next run finds the machine free.
const stopped = (): void => void stopAll().finally(() => process.exit(130));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stopped);
whenLeft(stopped);

let code = 1;
try {
  code = await main();
} catch (err) {
  console.error(err instanceof Error ? err.stack : err);
} finally {
  await stopAll();
}
process.exit(code);
