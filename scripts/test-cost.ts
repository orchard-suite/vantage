/**
 * What each test file costs, in seconds of processor time, and the limit a
 * file must stay under. Processor time, not the clock: a busy machine
 * stretches the clock several times over.
 *
 * Processor time is not the same on every core either. A machine's slow
 * cores, which a busy machine falls back on, take two or three times as
 * long as its fast ones for the same work. So the cost is read against a
 * yardstick: a fixed piece of work, run after every test, whose cost says
 * how fast the core under the test was. A file's cost is its processor
 * time, scaled by what the yardstick cost beside it against what the
 * yardstick costs on the machine the limit was set on.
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

/** Runs the yardstick and answers what it cost, in microseconds. */
function yardstick(): number {
  const from = process.cpuUsage();
  let x = carried;
  for (let i = 0; i < 50_000; i++) x = (x + i * i) % 1_000_003;
  carried = x;
  const spent = process.cpuUsage(from);
  return spent.user + spent.system;
}

/** A file's cost in seconds: its processor time, scaled to the yardstick's own cost. The middle reading is used, so one the collector ran through moves nothing. */
export function scaled(micros: number, readings: readonly number[], reference: number = YARDSTICK_MICROS): number {
  const sorted = [...readings].sort((a, b) => a - b);
  const middle = sorted[Math.floor(sorted.length / 2)] ?? reference;
  return (micros / 1e6) * (reference / Math.max(middle, reference));
}

const out = process.env.VANTAGE_TEST_COST;
if (out) {
  const root = new URL('..', import.meta.url).pathname;
  const micros: Record<string, number> = {};
  const readings: Record<string, number[]> = {};
  // Run until the engine has compiled it, so the first readings match the rest.
  for (let i = 0; i < 200; i++) yardstick();
  let file = '';
  let last = process.cpuUsage();
  beforeEach(() => {
    if (file === Bun.main) return;
    file = Bun.main;
    last = process.cpuUsage();
  });
  afterEach(() => {
    const spent = process.cpuUsage(last);
    const name = relative(root, file);
    micros[name] = (micros[name] ?? 0) + spent.user + spent.system;
    (readings[name] ??= []).push(yardstick());
    last = process.cpuUsage();
  });
  afterAll(() => {
    Bun.write(out, JSON.stringify(Object.fromEntries(Object.entries(micros).map(([name, m]) => [name, scaled(m, readings[name] ?? [])]))));
  });
}
