/**
 * `bun run test`: every test file, split across processes so the suite uses
 * the machine's cores instead of one. Bun runs the files it is given one
 * after another in a single process; this runs several of those at once,
 * balanced by how long each file took the last time, and adds their counts
 * up the way one run would print them. Every run on the machine shares one
 * pool of that many processes (`test-slots.ts`), so runs at once take turns
 * instead of each starting its own set.
 *
 * With arguments it is plain `bun test` with them, for running a few files.
 * VANTAGE_TEST_JOBS sets how many processes run at once.
 */
import { availableParallelism, homedir, tmpdir } from 'node:os';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimates, failures, fileTimes, print, shards, tally, units, type Tally } from './test-shards.ts';
import { Slots } from './test-slots.ts';

const TIMEOUT = ['--timeout', '30000'];
const root = join(import.meta.dir, '..');
const args = process.argv.slice(2);

/** Per-file seconds from earlier runs on this machine; never part of the tree. */
const TIMES = join(homedir(), '.cache', 'vantage', 'test-times.json');
/** The test processes every run on this machine shares, from every checkout. */
const SLOTS = join(homedir(), '.cache', 'vantage', 'test-slots');
const jobs = Number(process.env.VANTAGE_TEST_JOBS) || Math.min(8, Math.max(1, Math.floor(availableParallelism() / 2)));
const slots = new Slots(SLOTS, jobs, { onWait: () => console.error('bun test: another run holds test processes; each of these starts as one ends') });

// A run of named files is one test process too: it takes a slot, so the machine's memory holds every run at once.
if (args.length) {
  const code = await slots.run(() => Bun.spawn(['bun', 'test', ...TIMEOUT, ...args], { cwd: root, stdio: ['inherit', 'inherit', 'inherit'] }).exited);
  slots.close();
  process.exit(code);
}
/** The real-Postgres proofs share the one database VANTAGE_TEST_DATABASE_URL names, so they run in one process. */
const SHARED_DATABASE = 'VANTAGE_TEST_DATABASE_URL';

const files: { path: string; bytes: number }[] = [];
for await (const path of new Bun.Glob('**/*.test.{ts,tsx}').scan({ cwd: root })) {
  if (!path.split('/').includes('node_modules')) files.push({ path, bytes: Bun.file(join(root, path)).size });
}
const together = new Set(files.filter((f) => readFileSync(join(root, f.path), 'utf8').includes(SHARED_DATABASE)).map((f) => f.path));
const times = readTimes();
const plan = shards(units(estimates(files, times), together), jobs);

const reports = mkdtempSync(join(tmpdir(), 'vantage-test-'));
const started = performance.now();
const children: Bun.Subprocess[] = [];
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const c of children) c.kill(signal);
    slots.close();
    rmSync(reports, { recursive: true, force: true });
    process.exit(130);
  });
}

console.error(`bun test: ${files.length} files across ${plan.length} processes`);
const results = await Promise.all(plan.map((shard, i) => slots.run(() => runShard(shard, join(reports, `${i}.xml`)))));
slots.close();
for (const r of results) await print(r.out, r.err);

let failed = false;
const sum = { pass: 0, fail: 0, skip: 0, todo: 0, tests: 0, files: 0 };
for (const [i, r] of results.entries()) {
  if (r.code !== 0) failed = true;
  if (!r.tally) {
    failed = true;
    console.error(`bun test: process ${i + 1} ended (exit ${r.code}) before it printed its counts; its files: ${plan[i]!.join(' ')}`);
    continue;
  }
  for (const k of Object.keys(sum) as (keyof Tally)[]) sum[k] += r.tally[k];
}
saveTimes(plan.map((_, i) => join(reports, `${i}.xml`)));
rmSync(reports, { recursive: true, force: true });

const seconds = ((performance.now() - started) / 1000).toFixed(2);
const counts = (['pass', 'skip', 'todo', 'fail'] as const).filter((k) => k === 'pass' || k === 'fail' || sum[k]).map((k) => ` ${sum[k]} ${k}`);
const failedTests = results.flatMap((r) => failures(`${r.out}\n${r.err}`));
const named = failedTests.length ? `\n\n${failedTests.join('\n')}` : '';
await print('', `${named}\n${counts.join('\n')}\nRan ${sum.tests} tests across ${sum.files} files. [${seconds}s]\n`);
process.exit(failed ? 1 : 0);

/** Runs one shard and keeps its whole output, printed after all finish so no two shards' lines interleave. */
async function runShard(shard: readonly string[], report: string): Promise<{ code: number; tally: Tally | undefined; out: string; err: string }> {
  const child = Bun.spawn(['bun', 'test', ...TIMEOUT, '--reporter=junit', `--reporter-outfile=${report}`, ...shard.map((f) => `./${f}`)], { cwd: root, stdout: 'pipe', stderr: 'pipe' });
  children.push(child);
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, tally: tally(err) ?? tally(out), out, err };
}

function readTimes(): Record<string, number> {
  try {
    return JSON.parse(readFileSync(TIMES, 'utf8')) as Record<string, number>;
  } catch {
    return {};
  }
}

/** Keeps this run's file times for the next split; another run may write at the same moment, so it renames into place. */
function saveTimes(junitFiles: readonly string[]): void {
  const next = { ...readTimes() };
  for (const f of junitFiles) {
    try {
      Object.assign(next, fileTimes(readFileSync(f, 'utf8')));
    } catch {
      // A shard that died before it wrote its report leaves the old times as they were.
    }
  }
  mkdirSync(join(TIMES, '..'), { recursive: true });
  const tmp = `${TIMES}.${process.pid}`;
  writeFileSync(tmp, JSON.stringify(next));
  renameSync(tmp, TIMES);
}
