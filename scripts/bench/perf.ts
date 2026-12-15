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
import { connectPostgres } from '../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../packages/hub/src/log.ts';
import { makeScenario } from '../scenario/make.ts';
import { totals, type Shape } from '../scenario/shape.ts';
import { manifestOf, type Manifest } from './perf/manifest.ts';
import { runBench } from './perf/run.ts';
import { startHub } from './hub-process.ts';

const [verb, ...args] = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);
const DATABASE = opt('database', 'vantage_perf');
const SERVER = opt('server');
const DIR = join(homedir(), '.cache', 'vantage', 'perf');
const MANIFEST = join(DIR, `${DATABASE}.json`);
/** The deployed shape (deploy/helm/vantage/values.yaml): two web processes, each with the deployed pool. */
const SHAPE = { webs: 2, database: DATABASE } as const;
/** A build only writes, so it takes more web processes than the run's deployed shape. */
const BUILD_SHAPE = { webs: 6, database: DATABASE } as const;
const ENV = { AUTH_MODE: 'proxy', LOG_LEVEL: 'warn', DB_POOL: '10' };

if (verb === 'build') {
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
  const hub = await startHub(SERVER, ENV, undefined, SHAPE);
  let failed = false;
  try {
    const result = await runBench(hub, SERVER, manifest, {
      levels: opt('levels', '1,10,200').split(',').map(Number),
      seconds: Number(opt('seconds', '60')),
      only: args.includes('--only') ? opt('only').split(',') : undefined,
      statements: args.includes('--statements'),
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
  console.error('perf.ts build | run | drop; see the top of the file');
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

