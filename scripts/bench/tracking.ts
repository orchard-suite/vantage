/**
 * Tracking at scale (VAN-0001: speed is measured, not claimed, on a copy
 * of the busiest hub's real data at ten times its size). Reads the
 * tracked work of some workspaces from a hub, as the person whose token
 * it is, into memory with every name made up (tracking/copy.ts); starts a
 * hub of its own in the deployed shape on the Postgres server it is given
 * (hub-process.ts); writes the copy into it `--scale` times
 * (tracking/load.ts); then times the tracking tasks through the agent door
 * (tracking/tasks.ts) and the push to a stand-in catalog. The hub's
 * database is dropped when the bench ends, so the copy lives only as long
 * as the run.
 *
 *   VANTAGE_SOURCE_TOKEN=<token> bun scripts/bench/tracking.ts \
 *     --source https://hub.example.com --workspaces a,b \
 *     --server postgres://postgres:pw@localhost:5432/postgres \
 *     [--scale 10] [--runs 30] [--pushes 5] [--json out.json]
 *
 * Exits 1 when a task fails or answers past its budget (VAN-0002).
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readCopy } from './tracking/copy.ts';
import { loadCopy, Person } from './tracking/load.ts';
import { startCatalog } from './tracking/catalog.ts';
import { Door, runTasks, subjects } from './tracking/tasks.ts';
import { startHub } from './hub-process.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const token = process.env['VANTAGE_SOURCE_TOKEN'];
if (!token) throw new Error('VANTAGE_SOURCE_TOKEN holds a personal token for the source hub');
const SCALE = Number(opt('scale', '10'));
const RUNS = Number(opt('runs', '30'));
const PUSHES = Number(opt('pushes', '5'));
const log = (line: string): void => console.error(`${new Date().toISOString().slice(11, 19)} ${line}`);

const copy = await readCopy(opt('source'), token, opt('workspaces').split(','), log);
const sourceEvents = copy.items.reduce((n, i) => n + i.events, 0);
log(`copy: ${copy.items.length} items, ${sourceEvents} events, ${copy.items.reduce((n, i) => n + i.links.length, 0)} links, ${copy.kinds.length} kinds, ${copy.scopes.length} scopes, ${copy.people.length} people; links not carried: ${JSON.stringify(copy.dropped)}`);

const catalog = startCatalog();
const catalogToken = randomBytes(16).toString('hex');
const hub = await startHub(opt('server'), { AUTH_MODE: 'proxy', CATALOG_PUSH: JSON.stringify({ url: catalog.url, token: 'env:BENCH_CATALOG_TOKEN' }), BENCH_CATALOG_TOKEN: catalogToken, LOG_LEVEL: 'warn' });
let failed = false;
try {
  const loaded = await loadCopy(hub.url, copy, SCALE, log);
  log(`load: ${loaded.items} items and ${loaded.events} events in ${Math.round(loaded.seconds)} s; ${loaded.refused.length} writes refused`);
  for (const r of loaded.refused.slice(0, 10)) log(`  refused: ${r}`);
  const lead = new Person(hub.url, copy.people[0]!);
  const minted = await lead.call<{ token: string }>('POST', '/tokens', { name: 'tracking bench', kind: 'personal' });
  const door = new Door(hub.url, minted.token, `bench-${Date.now().toString(36)}`);
  const s = subjects(copy, loaded, RUNS);
  const due = async (): Promise<number[]> => (await lead.call<{ jobs: { kind: string; run_at: string }[] }>('GET', '/admin/jobs?limit=200')).jobs.filter((j) => j.kind === 'catalog').map((j) => Date.parse(j.run_at));
  const results = await runTasks(door, s, catalog, RUNS, PUSHES, due, log);
  const n = (x: number): string => (Number.isFinite(x) ? `${Math.round(x)}`.padStart(7) : '      -');
  console.log(`\ncopy x${SCALE}: ${loaded.items} items, ${loaded.events} events\n`);
  console.log(`${'task'.padEnd(58)} ${'runs'.padStart(5)} ${'p50 ms'.padStart(7)} ${'p95 ms'.padStart(7)} ${'max ms'.padStart(7)} ${'chars'.padStart(7)} ${'budget'.padStart(7)}`);
  for (const r of results) {
    console.log(`${(r.failures.length ? 'FAIL ' : 'ok   ') + r.name.padEnd(53)} ${String(r.runs).padStart(5)} ${n(r.p50)} ${n(r.p95)} ${n(r.max)} ${n(r.chars)} ${n(r.budget)}`);
    for (const f of r.failures) console.log(`       ${f}`);
  }
  failed = results.some((r) => r.failures.length > 0);
  if (args.includes('--json')) writeFileSync(opt('json'), JSON.stringify({ scale: SCALE, source: { items: copy.items.length, events: sourceEvents }, loaded: { items: loaded.items, events: loaded.events, seconds: loaded.seconds, refused: loaded.refused.length }, results }, null, 2));
} finally {
  await hub.stop();
  await catalog.stop();
}
process.exit(failed ? 1 : 0);
