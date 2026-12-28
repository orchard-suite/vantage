/**
 * What each test file costs, in seconds of processor time, and the limit a
 * file must stay under. Processor time, not the clock: a busy machine
 * stretches the clock several times over.
 *
 * Processor time is not the same on every core either. A machine's slow
 * cores, which a busy machine falls back on, take two or three times as
 * long as its fast ones for the same work, and a file moves between them as
 * it runs. So each test is read against a yardstick: a fixed piece of work,
 * run before and after it, whose cost says how fast the core under that test
 * was. A test's cost is its processor time, scaled by what the yardstick cost
 * around it against what the yardstick costs on the machine the limit was set
 * on, and a file's cost is its tests' costs added up.
 *
 * Postgres is a process of its own, so what it does for a test counts
 * toward no file: the limit holds the test's own work.
 *
 * `bunfig.toml` loads this file before every test file. With
 * VANTAGE_TEST_COST naming a path it adds up the processor time from a
 * file's first test to its last, and writes the costs there when the
 * process ends. Loading a file's imports counts toward no file: the first
 * file in a process to import the hub would pay for every file after it.
 */
import { afterAll, afterEach, beforeEach } from 'bun:test';
import { relative } from 'node:path';

/** The most processor time one test file may take, in seconds. */
export const LIMIT_SECONDS = 10;

/** Seconds of processor time for each test file, by its path from the repository's root. */
export type Costs = Readonly<Record<string, number>>;

/** The files over the limit, costliest first, each as a line a person can act on. */
export function overLimit(costs: Costs, limit: number = LIMIT_SECONDS): string[] {
  return Object.entries(costs)
    .filter(([, seconds]) => seconds > limit)
    .sort((a, b) => b[1] - a[1])
    .map(([file, seconds]) => `${file} took ${seconds.toFixed(1)} s of processor time; the limit for a test file is ${limit} s`);
}

/** What the yardstick costs on a fast core of the machine the limit was set on, in microseconds. */
const YARDSTICK_MICROS = 300;

let carried = 0;

/** Runs the yardstick once and answers what it cost, in microseconds. */
function once(): number {
  const from = process.cpuUsage();
  let x = carried;
  for (let i = 0; i < 50_000; i++) x = (x + i * i) % 1_000_003;
  carried = x;
  const spent = process.cpuUsage(from);
  return spent.user + spent.system;
}

/** What the yardstick costs on the core under it now: the middle of three runs, so one the collector ran through moves nothing. */
function yardstick(): number {
  return [once(), once(), once()].sort((a, b) => a - b)[1]!;
}

/** A test's cost in microseconds: its processor time, scaled to what the yardstick cost before and after it. A core faster than the limit's own earns no discount. */
export function scaled(micros: number, before: number, after: number, reference: number = YARDSTICK_MICROS): number {
  return micros * (reference / Math.max((before + after) / 2, reference));
}

const out = process.env.VANTAGE_TEST_COST;
if (out) {
  const root = new URL('..', import.meta.url).pathname;
  const micros: Record<string, number> = {};
  // Run until the engine has compiled it, so the first readings match the rest.
  for (let i = 0; i < 200; i++) once();
  let file = '';
  let before = 0;
  let last = process.cpuUsage();
  beforeEach(() => {
    if (file === Bun.main) return;
    file = Bun.main;
    before = yardstick();
    last = process.cpuUsage();
  });
  afterEach(() => {
    const spent = process.cpuUsage(last);
    const name = relative(root, file);
    const after = yardstick();
    micros[name] = (micros[name] ?? 0) + scaled(spent.user + spent.system, before, after);
    before = after;
    last = process.cpuUsage();
  });
  afterAll(() => {
    Bun.write(out, JSON.stringify(Object.fromEntries(Object.entries(micros).map(([name, m]) => [name, m / 1e6]))));
  });
}
