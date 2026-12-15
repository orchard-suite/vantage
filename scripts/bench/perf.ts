#!/usr/bin/env bun
/**
 * Every surface a person or an agent waits on, measured against the bar
 * (VAN-0012) on made-up data the shape of the busiest hub at ten times its size
 * (VAN-0001), in the deployed shape: two web processes and a worker on
 * one Postgres.
 *
 *   build  starts a hub on a database of its own and builds into it, with
 *          the hub's scenario script (scripts/scenario, DEV-3004), the
 *          shape the counts reader took from the busiest hub's census,
 *          `--scale` times. Every name and word is made up; only counts
 *          come from the source. The database is kept for `run`, with a
 *          manifest of the made-up names it holds.
 *   run    starts a hub on that database and runs every surface at each
 *          level of people (`--levels 1,10,200`), with the load model's
 *          mix and agents beside them; prints p50, p95, and p99 against
 *          the bar, and the hub's own split of each surface's time.
 *   drop   drops the database and its files.
 *
 * Against a twin (DEV-3003), a dev environment of a hub in real use with
 * its own database restored from production's backups, `--hub` names its
 * address in place of `--server`, and nothing starts on this machine:
 *
 *   pad    pads the twin to `--times` its own size: it reads the twin's
 *          census (counts only), and builds the rest with the scenario
 *          script through the twin's API, `--times` minus one more of the
 *          same shape, all made up. `--database-url` is the twin's own
 *          Postgres: the bench's lead, person-1, is made the twin's admin
 *          there, since a twin restored from production already has one.
 *          `--database-auth azure` signs in to it as the pod's workload
 *          identity, with no password in the URL.
 *   run    as above, against the twin. `--statements` needs `--database-url`.
 *   drop   refuses: the twin is removed with dev, with its database.
 *
 *   bun scripts/scenario/counts.ts --hub https://hub.example.com --out shape.json
 *   bun scripts/bench/perf.ts build --shape shape.json \
 *     --server postgres://postgres:pw@localhost:5432/postgres [--scale 10] [--database vantage_perf]
 *   bun scripts/bench/perf.ts run --server ... [--database vantage_perf] [--levels 1,10,200]
 *     [--seconds 60] [--only today,inbox] [--json out.json] [--statements] [--score]
 *     --score prints, last, one line a climb scores (VAN-0012): the worst p95
 *     of the surfaces run, in ms, with each surface's p50, p95, and p99.
 *   bun scripts/bench/perf.ts drop --server ... [--database vantage_perf]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { databasePassword } from '../../packages/hub/src/db/auth.ts';
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { makeScenario } from '../scenario/make.ts';
import { shapeOf, totals, type Census, type Shape } from '../scenario/shape.ts';
import { manifestOf, type Manifest } from './perf/manifest.ts';
import { runBench } from './perf/run.ts';
import { remoteHub, startHub } from './hub-process.ts';

const [verb, ...args] = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);
const TWIN = args.includes('--hub') ? opt('hub').replace(/\/$/, '') : undefined;
const TWIN_DB = args.includes('--database-url') ? opt('database-url') : undefined;
const TWIN_DB_AUTH = opt('database-auth', 'password') === 'azure' ? 'azure' : 'password';
const DATABASE = opt('database', 'vantage_perf');
const SERVER = TWIN ? (TWIN_DB ?? '') : opt('server');
const DIR = join(homedir(), '.cache', 'vantage', 'perf');
const MANIFEST = join(DIR, TWIN ? `twin-${new URL(TWIN).host.replace(/[^a-z0-9.-]/gi, '_')}.json` : `${DATABASE}.json`);
/** The deployed shape (deploy/helm/vantage/values.yaml): two web processes, each with the deployed pool. */
const SHAPE = { webs: 2, database: DATABASE } as const;
/** A build only writes, so it takes more web processes than the run's deployed shape. */
const BUILD_SHAPE = { webs: 6, database: DATABASE } as const;
const ENV = { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn', DB_POOL: '10' };

if (TWIN && verb === 'pad') {
  if (!TWIN_DB) throw new Error("--database-url is needed: the bench's lead is made the twin's admin in its database");
  const times = Number(opt('times', '10'));
  const lead = 'person-1@example.com';
  await promote(TWIN, TWIN_DB, lead);
  const shape = shapeOf(await censusOf(TWIN, lead));
  const t = totals(shape, times - 1);
  log(`pad: the twin holds ${totals(shape).items} items; adding ${t.items} items, ${t.events} events, ${t.documents} documents, ${t.records} records, ${t.people} people to reach ${times} times`);
  // The twin holds real data, so every key the pad makes carries a mark no real key has.
  const mark = `Z${String.fromCharCode(65 + Math.floor(Math.random() * 26), 65 + Math.floor(Math.random() * 26))}`;
  const built = await makeScenario([TWIN], shape, times - 1, { log, origin: TWIN, mark });
  log(`pad: ${built.counts.items} items, ${built.counts.events} events, ${built.counts.documents} documents in ${Math.round(built.seconds)} s; ${built.refused.length} writes refused`);
  for (const r of built.refused.slice(0, 10)) log(`  refused: ${r}`);
  mkdirSync(DIR, { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify(manifestOf(built, shape, times), null, 1));
  log(`pad: manifest ${MANIFEST}`);
} else if (TWIN && verb === 'drop') {
  console.error('a twin is removed with dev, with its database: dev env remove <twin>');
  process.exit(2);
} else if (verb === 'build') {
  const shape = JSON.parse(readFileSync(opt('shape'), 'utf8')) as Shape;
  const scale = Number(opt('scale', '10'));
  const t = totals(shape, scale);
  log(`build: shape of ${shape.counted} times ${scale}: ${t.people} people, ${t.workspaces} workspaces, ${t.items} items, ${t.events} events, ${t.documents} documents, ${t.records} records`);
  await drop();
  const hub = await startHub(SERVER, ENV, undefined, BUILD_SHAPE);
  try {
    const built = await makeScenario(hub.urls, shape, scale, { log });
    log(`build: ${built.counts.items} items, ${built.counts.events} events, ${built.counts.documents} documents in ${Math.round(built.seconds)} s; ${built.refused.length} writes refused`);
    for (const r of built.refused.slice(0, 10)) log(`  refused: ${r}`);
    mkdirSync(DIR, { recursive: true });
    writeFileSync(MANIFEST, JSON.stringify(manifestOf(built, shape, scale), null, 1));
    log(`build: kept database ${DATABASE}; manifest ${MANIFEST}`);
  } finally {
    await hub.stop();
  }
} else if (verb === 'run') {
  if (!existsSync(MANIFEST)) throw new Error(`no manifest at ${MANIFEST}; run build first`);
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Manifest;
  if (TWIN && args.includes('--statements') && !TWIN_DB) throw new Error('--statements reads the twin\'s Postgres: give --database-url');
  const hub = TWIN ? remoteHub(TWIN, TWIN_DB) : await startHub(SERVER, ENV, undefined, SHAPE);
  let failed = false;
  try {
    const result = await runBench(hub, SERVER, manifest, {
      levels: opt('levels', '1,10,200').split(',').map(Number),
      seconds: Number(opt('seconds', '60')),
      only: args.includes('--only') ? opt('only').split(',') : undefined,
      statements: args.includes('--statements'),
      redrawsPerMinute: Number(opt('redraws', '1')),
      log,
    });
    failed = result.over.length > 0;
    if (args.includes('--json')) writeFileSync(opt('json'), JSON.stringify(result, null, 1));
    if (args.includes('--score')) {
      const metrics = Object.fromEntries(result.timings.flatMap((t) => [[`${t.surface}@${t.level}.p50`, t.p50], [`${t.surface}@${t.level}.p95`, t.p95], [`${t.surface}@${t.level}.p99`, t.p99]]));
      console.log(JSON.stringify({ value: Math.max(...result.timings.map((t) => t.p95)), metrics }));
    }
  } finally {
    await hub.stop();
  }
  // A climb reads the score, so a surface over the bar is not a failed run there.
  process.exit(failed && !args.includes('--score') ? 1 : 0);
} else if (verb === 'drop') {
  await drop();
} else {
  console.error('perf.ts build | pad | run | drop; see the top of the file');
  process.exit(2);
}

/** Drops the kept database, its files, and its manifest. */
async function drop(): Promise<void> {
  const admin = connectPostgres(SERVER, silentLogger, { max: 1 });
  await admin.exec(`drop database if exists ${DATABASE} with (force)`);
  await admin.close();
  rmSync(join(tmpdir(), `vantage-bench-${DATABASE}`), { recursive: true, force: true });
  rmSync(MANIFEST, { force: true });
}

/** Signs the bench's lead in to the twin, then makes them its admin in the twin's own database: the twin is a copy, and nothing of production's changes. */
async function promote(hub: string, databaseUrl: string, lead: string): Promise<void> {
  await call(hub, lead, 'GET', '/me');
  const db = connectPostgres(databaseUrl, silentLogger, { max: 1, password: await databasePassword({ DATABASE_AUTH: TWIN_DB_AUTH }) });
  try {
    // A pad that stopped part way left its people behind, and a second pad
    // would count them as the twin's own: such a twin is made again.
    const padded = await db.query<{ n: string }>("select count(*) as n from users where lower(email) like 'person-%@example.com' and lower(email) <> $1", [lead]);
    if (Number(padded[0]?.n ?? 0) > 0) throw new Error(`the twin holds ${padded[0]!.n} people an earlier pad made, so its census is no longer production's: remove the twin and make a new one`);
    const rows = await db.query<{ id: string }>("update users set system_role = 'platform' where lower(email) = $1 returning id", [lead]);
    if (!rows.length) throw new Error(`${lead} signed in but has no row in the twin's database; is --database-url the twin's?`);
  } finally {
    await db.close();
  }
  // Each web process remembers a sign-in for a while, so the new role
  // shows only once every process has read it again: five answers in a row.
  for (let seen = 0, i = 0; seen < 5; i++) {
    if (i === 60) throw new Error(`the twin did not see ${lead} as its admin within ten minutes`);
    seen = (await call<{ system?: string }>(hub, lead, 'GET', '/me')).system === 'platform' ? seen + 1 : 0;
    if (seen < 5) await new Promise((r) => setTimeout(r, seen ? 200 : 10_000));
  }
  log(`pad: ${lead} is the twin's admin`);
}

/** The twin's newest census, counted now when it has none. */
async function censusOf(hub: string, lead: string): Promise<Census> {
  const read = async (): Promise<Census | null> => (await call<{ view: { census: Census | null } }>(hub, lead, 'GET', '/admin/load?hours=1')).view.census;
  const had = await read();
  if (had) return had;
  await call(hub, lead, 'POST', '/admin/load/census');
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 10_000));
    const got = await read();
    if (got) return got;
  }
  throw new Error('the twin did not count itself within ten minutes');
}

/** One call to a hub as a person, signed in by the proxy's headers. */
async function call<T = unknown>(hub: string, email: string, method: string, path: string): Promise<T> {
  const res = await fetch(`${hub}/api/v1${path}`, { method, headers: { 'x-forwarded-user': email, 'x-forwarded-email': email, origin: hub, accept: 'application/json' } });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text) as T;
}
