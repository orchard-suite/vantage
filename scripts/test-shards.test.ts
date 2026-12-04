import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { estimates, failures, fileTimes, shards, tally, units } from './test-shards.ts';

describe('splitting the suite across processes', () => {
  test('a file the last run saw keeps its time; a new one gets the median of the known', () => {
    const e = estimates([{ path: 'a', bytes: 1 }, { path: 'b', bytes: 1 }, { path: 'c', bytes: 1 }, { path: 'new', bytes: 99_000 }], { a: 1, b: 5, c: 9 });
    expect(Object.fromEntries(e)).toEqual({ a: 1, b: 5, c: 9, new: 5 });
  });

  test('with no times from before, a file weighs its size', () => {
    expect(estimates([{ path: 'big', bytes: 9000 }, { path: 'small', bytes: 1000 }], {}).get('big')).toBe(9);
  });

  test('files that share a database land in one shard', () => {
    const e = new Map([['p1', 1], ['x', 10], ['p2', 1], ['y', 10]]);
    const split = shards(units(e, new Set(['p1', 'p2'])), 3);
    expect(split.filter((s) => s.includes('p1'))).toEqual([expect.arrayContaining(['p1', 'p2'])]);
  });

  test('the longest go first, each to the shard with the least so far', () => {
    const e = new Map([['a', 8], ['b', 5], ['c', 4], ['d', 3]]);
    expect(shards(units(e, new Set()), 2).map((s) => s.sort())).toEqual([['a', 'd'], ['b', 'c']]);
  });

  test('never more shards than files', () => {
    expect(shards(units(new Map([['a', 1]]), new Set()), 8)).toEqual([['a']]);
  });
});

describe('adding up the shards', () => {
  test('reads the counts at the foot of a run', () => {
    expect(tally(' 12 pass\n 1 skip\n 2 fail\n 40 expect() calls\nRan 15 tests across 3 files. [1.20s]')).toEqual({ pass: 12, fail: 2, skip: 1, todo: 0, tests: 15, files: 3 });
  });

  test('a run that never finished has no counts', () => {
    expect(tally('(pass) something\nerror: crashed')).toBeUndefined();
  });

  test("sums each file's cases from a JUnit report", () => {
    const xml = '<testcase name="one" classname="s" time="1.5" file="a.test.ts" line="1" /><testcase name="two" classname="s" time="0.5" file="a.test.ts" line="2" /><testcase name="x" classname="s" time="2" file="b.test.ts" line="1" />';
    expect(fileTimes(xml)).toEqual({ 'a.test.ts': 2, 'b.test.ts': 2 });
  });

  test('a failed test is named again at the end, whichever stream it came on', () => {
    expect(failures('(pass) a > one\n(fail) a > two [3ms]\n 1 fail')).toEqual(['(fail) a > two [3ms]']);
  });

  // The child builds its 500 KB itself: one argument past 128 KB is refused on Linux.
  const LINES = `'x'.repeat(99).concat('\\n').repeat(5000)`;
  const lines = 'x'.repeat(99).concat('\n').repeat(5000);
  const printTwice = () =>
    `const { print } = await import(${JSON.stringify(join(import.meta.dir, 'test-shards.ts'))}); await print(${LINES}, ''); await print('', '(fail) last'); process.exit(1);`;

  test("a shard's whole output reaches a slow pipe even when the run exits right after", async () => {
    // The reader starts late, as a CI log does, so nothing the writer left unsent can slip through.
    const child = Bun.spawn(['sh', '-c', 'bun -e "$0" 2>&1 | (sleep 0.5; cat)', printTwice()], { stdout: 'pipe' });
    const [out] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    expect(out).toBe(`${lines}(fail) last`);
  });

  test('a run sent to a file keeps every write, one after another', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'vantage-print-')), 'out.log');
    await Bun.spawn(['sh', '-c', 'bun -e "$0" > "$1" 2>&1', printTwice(), file]).exited;
    expect(await Bun.file(file).text()).toBe(`${lines}(fail) last`);
  });
});
