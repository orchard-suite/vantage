/**
 * `bun run test`: the test files this tree's change can reach, split across
 * processes. Bun runs the files it is given one after another in a single
 * process; this runs several of those at once, balanced by what each file
 * cost the last time, and adds their counts up the way one run would print
 * them.
 *
 * A landing's tests run in its turn (`turn.ts`), the only landing at work
 * on the machine. A run that names no file is as big as a landing's, so it
 * waits its turn in the same line. A run of named files takes one of a few
 * places kept for those (`test-slots.ts`), so it waits for no big run.
 *
 *   bun run test                  the files the change since origin/main reaches (`test-reach.ts`)
 *   bun run test --all            every file
 *   bun run test --all --part 2/6 the second of six even parts of every file, as GitHub runs them
 *   bun run test <files or words> plain `bun test` with them, as one process
 *
 * A test file that costs more processor time than the limit fails the run
 * (`test-cost.ts`), once it was measured again by itself: other work on the
 * machine only ever adds to a cost. VANTAGE_TEST_JOBS sets how many processes run at once.
 */
import { homedir, tmpdir } from 'node:os';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { overLimit, type Costs } from './test-cost.ts';
import { changedSince, reach, readTree, WITNESS } from './test-reach.ts';
import { estimates, failures, part, print, shards, tally, units, type Tally } from './test-shards.ts';
import { Slots } from './test-slots.ts';
import { IN_TURN, itsTurn, landingLine, QUICK } from './turn.ts';
import { makeTemplate } from '../packages/hub/src/db/test-pool.ts';
import { leaveServer } from '../packages/hub/src/db/test-server.ts';

const TIMEOUT = ['--timeout', '30000'];
/** What a landing lands on: the change is read against where this tree left it. */
const BASE = 'origin/main';
const root = join(import.meta.dir, '..');
const args = process.argv.slice(2);
const flag = (name: string): boolean => args.includes(name);
const partOf = /^(\d+)\/(\d+)$/.exec(args[args.indexOf('--part') + 1] ?? '');
const named = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--part');

/** Per-file seconds from earlier runs on this machine; never part of the tree. */
const TIMES = join(homedir(), '.cache', 'vantage', 'test-times.json');
/** Files from before the limit that still cost more than it, one a line. A file leaves the list when it is rebuilt; the list goes when it is empty. */
const OWED = join(root, 'scripts', 'test-over-limit.txt');
/** The real-Postgres proofs share the one database VANTAGE_TEST_DATABASE_URL names, so they run in one process. */
const SHARED_DATABASE = 'VANTAGE_TEST_DATABASE_URL';
const jobs = Number(process.env.VANTAGE_TEST_JOBS) || QUICK.size;
/** A place for a run of named files; a landing in its turn, and a CI runner, need none. */
const slots = !named.length || process.env[IN_TURN] || process.env.CI ? undefined : new Slots(QUICK.dir, QUICK.size, { onWait: () => console.error('bun test: other runs of named files hold every place; this one starts as theirs end') });
const placed = <T>(work: () => Promise<T>): Promise<T> => (slots ? slots.run(work) : work());

/** The landing line, for a run that names no file. */
const line = named.length ? undefined : landingLine();

const reports = mkdtempSync(join(tmpdir(), 'vantage-test-'));
const started = performance.now();
const children: Bun.Subprocess[] = [];
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const c of children) c.kill(signal);
    slots?.close();
    line?.close();
    rmSync(reports, { recursive: true, force: true });
    process.exit(130);
  });
}

const plan = named.length ? [named] : await planned();
if (!plan.length) {
  slots?.close();
  line?.close();
  rmSync(reports, { recursive: true, force: true });
  process.exit(0);
}
if (line) await itsTurn(line);
if (plan.flat().some((f) => f.includes('packages/hub/'))) await makeTemplate();
const results = await Promise.all(plan.map((shard, i) => placed(() => runShard(shard, join(reports, `${i}.json`), named.length > 0))));
const costs = readCosts(plan.map((_, i) => join(reports, `${i}.json`)));
if (!process.env.CI) await measureAgain(costs);
slots?.close();
line?.close();
await leaveServer();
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
saveTimes(costs);
rmSync(reports, { recursive: true, force: true });
const slow = tooSlow(costs);
if (slow.length) failed = true;

const seconds = ((performance.now() - started) / 1000).toFixed(2);
const counts = (['pass', 'skip', 'todo', 'fail'] as const).filter((k) => k === 'pass' || k === 'fail' || sum[k]).map((k) => ` ${sum[k]} ${k}`);
const failedTests = results.flatMap((r) => failures(`${r.out}\n${r.err}`));
const lines = [...failedTests, ...slow];
await print('', `${lines.length ? `\n\n${lines.join('\n')}` : ''}\n${counts.join('\n')}\nRan ${sum.tests} tests across ${sum.files} files. [${seconds}s]\n`);
process.exit(failed ? 1 : 0);

/** The files this run takes, split across the processes, with a line that says which and why. */
async function planned(): Promise<string[][]> {
  const files = await picked();
  const sized = files.map((path) => ({ path, bytes: Bun.file(join(root, path)).size }));
  const together = new Set(files.filter((f) => readFileSync(join(root, f), 'utf8').includes(SHARED_DATABASE)));
  const all = units(estimates(sized, readTimes()), together);
  return shards(partOf ? part(all, Number(partOf[1]), Number(partOf[2])) : all, jobs);
}

async function picked(): Promise<readonly string[]> {
  const tree = await readTree(root);
  const { tests } = tree;
  if (flag('--all')) {
    console.error(`bun test: all ${tests.length} files${partOf ? `, part ${partOf[1]} of ${partOf[2]}` : ''}`);
    return tests;
  }
  const changed = await changedSince(root, BASE);
  if (!changed) {
    console.error(`bun test: all ${tests.length} files: git could not say what changed since ${BASE}`);
    return tests;
  }
  const found = reach(changed, tree);
  if (found.whole !== undefined) console.error(`bun test: all ${tests.length} files: ${found.whole} builds every test process`);
  else if (!found.picked.size) console.error(`bun test: no test file is reached by the ${changed.length} files changed since ${BASE}; bun run test --all runs every file`);
  else console.error(`bun test: ${found.picked.size} of ${tests.length} files, the ones the change since ${BASE} reaches; bun run test --all runs every file\n${[...found.picked].map(([test, why]) => `  ${test}  ${why}`).join('\n')}`);
  return [...found.picked.keys()];
}

/** Runs one shard and keeps its whole output, printed after all finish so no two shards' lines interleave. Named words go to bun as they are. */
async function runShard(shard: readonly string[], cost: string, asGiven: boolean): Promise<{ code: number; tally: Tally | undefined; out: string; err: string }> {
  const child = Bun.spawn(['bun', 'test', ...TIMEOUT, ...(asGiven ? shard : shard.map((f) => `./${f}`))], { cwd: root, stdout: 'pipe', stderr: 'pipe', env: { ...process.env, VANTAGE_TEST_COST: cost } });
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

/** What each file that ran cost. A shard that died before it wrote its report adds nothing. */
function readCosts(reports: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of reports) {
    try {
      Object.assign(out, JSON.parse(readFileSync(f, 'utf8')) as Costs);
    } catch {
      // The run already failed on that shard.
    }
  }
  return out;
}

/** Runs each file over the limit by itself, at most twice, and keeps the least it cost: what else the machine does only adds to a cost, so the least reading is the nearest to the file's own. Its tests were judged already. */
async function measureAgain(costs: Record<string, number>): Promise<void> {
  for (let again = 0; again < 2; again++) {
    for (const file of Object.keys(held(costs)).filter((f) => overLimit({ [f]: costs[f]! }).length)) {
      const report = join(reports, `again-${again}.json`);
      await placed(() => runShard([file], report, false));
      costs[file] = Math.min(costs[file]!, readCosts([report])[file] ?? Infinity);
    }
  }
}

/** The costs the limit holds: neither a file the list owns nor a witness test. */
function held(costs: Costs): Costs {
  const owed = new Set(existsSync(OWED) ? readFileSync(OWED, 'utf8').split('\n').filter(Boolean) : []);
  return Object.fromEntries(Object.entries(costs).filter(([file]) => !owed.has(file) && !WITNESS.test(file)));
}

/** Keeps this run's costs for the next split; another run may write at the same moment, so it renames into place. */
function saveTimes(costs: Costs): void {
  mkdirSync(join(TIMES, '..'), { recursive: true });
  const tmp = `${TIMES}.${process.pid}`;
  writeFileSync(tmp, JSON.stringify({ ...readTimes(), ...costs }));
  renameSync(tmp, TIMES);
}

/**
 * What fails the run on cost: a file over the limit that the list does not
 * own and that is no witness test. GitHub's machines are another make of processor, which the
 * yardstick does not span, so there a file over the limit is named and
 * fails nothing: the limit is held on the machine that lands.
 */
function tooSlow(costs: Costs): string[] {
  const over = overLimit(held(costs));
  if (!process.env.CI) return over;
  if (over.length) console.error(`bun test: over the limit on this machine, which fails nothing here:\n${over.join('\n')}`);
  return [];
}
