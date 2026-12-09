/** The eval gate judges each case against its own recent scores (VAN-5014). */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { barOf, copyTree, faultsOf, historyOf, judge, pooled, recorded, runsOf, sproutRuns, suitesOf, oneAtATime, KEEP } from './eval-gate.ts';

describe('the eval gate', () => {
  test("a case's bar is its baseline less the margin, never under the floor; a new case answers to the floor", () => {
    expect(barOf([1, 1, 1])).toBe(0.8);
    expect(barOf([0.85, 0.85])).toBe(0.65);
    expect(barOf([0.6, 0.6])).toBe(0.5);
    expect(barOf(undefined)).toBe(0.5);
  });

  test('a run the harness threw out counts as none', () => {
    const runs = runsOf({ cases: [{ name: 'a', arms: { with: [{ score: 1 }, { score: 0, error: 'altered after the stand-in returned it' }, { score: 0.8, error: null }] } }] });
    expect(runs).toEqual([{ name: 'a', scores: [1, 0.8] }]);
    expect(judge(runs, { a: [0.9] })).toEqual([{ name: 'a', score: 0.9, runs: 2, bar: 0.7, ok: true }]);
  });

  test('a usage limit or a failed judge call is a fault of the run, never a score of the case', () => {
    const limit = "You've hit your 5-hour limit · resets 12:30pm (America/Chicago)";
    const result = {
      cases: [
        { name: 'limited', arms: { with: [{ score: 0, error: `exit 1: ${limit}`, graders: [] }] } },
        { name: 'unjudged', arms: { with: [{ score: 0.63, error: null, graders: [{ name: 'asks-who', explanation: `grader threw: judge call failed: ${limit}` }, { name: 'record-plan', explanation: 'judge votes: PASS PASS PASS' }] }] } },
        { name: 'judged', arms: { with: [{ score: 0.4, error: null, graders: [{ name: 'criteria', explanation: 'judge votes: FAIL FAIL FAIL' }] }] } },
      ],
    };
    expect(faultsOf(result)).toEqual([`limited run 1: exit 1: ${limit}`, `unjudged run 1, grader asks-who: grader threw: judge call failed: ${limit}`]);
  });

  test('a suite cut short, or a mocked answer changed on its way to the run, is a fault; a judged run is not', () => {
    expect(faultsOf({ partial: true, partialReason: 'interrupted', cases: [] })).toEqual(['the eval run stopped before it finished (interrupted)']);
    const altered = 'mocks: vantage/vantage_patch: a result in the trace is not one the harness gave';
    const result = { partial: false, cases: [{ name: 'a', arms: { with: [{ score: 0.2, error: null }, { score: 0, error: altered }, { score: 0.5, error: 'exit 1: Reached maximum number of turns (20)' }] } }] };
    expect(faultsOf(result)).toEqual([`a run 2: ${altered}`]);
  });

  test('a plugin folder too large for the harness to start a run in is a fault', () => {
    const large = 'case "a": a plugin directory holds more than 20000 entries to check for eval directories — point the case at a smaller plugin directory';
    expect(faultsOf({ cases: [{ name: 'a', arms: { with: [{ score: 0, error: large }] } }] })).toEqual([`a run 1: ${large}`]);
  });

  test('noise near a fixed bar passes; a case far under its own scores fails; one with no finished run fails', () => {
    const baseline = { noisy: [0.87, 0.87, 0.8], broken: [1, 1, 0.95] };
    const verdicts = judge([{ name: 'noisy', scores: [0.8, 0.8, 0.8] }, { name: 'broken', scores: [0.4, 0.5, 0.3] }, { name: 'gone', scores: [] }], baseline);
    expect(verdicts.map((v) => [v.name, v.ok])).toEqual([['noisy', true], ['broken', false], ['gone', false]]);
  });

  test('a low case that recovers on its check passes, and one that stays low fails', () => {
    const baseline = { lucky: [1, 1, 1], real: [1, 1, 1] };
    const first = [{ name: 'lucky', scores: [0.7, 0.6, 0.8] }, { name: 'real', scores: [0.5, 0.6, 0.5] }];
    expect(judge(first, baseline).every((v) => !v.ok)).toBe(true);
    const again = [{ name: 'lucky', scores: [1, 1, 1] }, { name: 'real', scores: [0.6, 0.5, 0.6] }];
    expect(judge(pooled(first, again), baseline).map((v) => [v.name, v.score, v.ok])).toEqual([['lucky', 0.85, true], ['real', 0.55, false]]);
  });

  test('a pass adds each score to its case and keeps the last few', () => {
    const before = { a: [0.9, 0.9, 0.9, 0.9, 0.9] };
    const after = recorded(before, judge([{ name: 'a', scores: [1] }, { name: 'b', scores: [0.7] }], before));
    expect(after).toEqual({ a: [0.9, 0.9, 0.9, 0.9, 1], b: [0.7] });
    expect(after['a']).toHaveLength(KEEP);
  });

  test("the lander's own scores win over the seed, and the seed answers for a case they lack", () => {
    expect(historyOf({ a: [0.9], b: [0.8] }, { a: [1, 1] })).toEqual({ a: [1, 1], b: [0.8] });
    expect(historyOf({ a: [0.9] }, undefined)).toEqual({ a: [0.9] });
  });

  test('the committed seed names every case in both suites', () => {
    const root = join(import.meta.dir, '..');
    const baseline = JSON.parse(readFileSync(join(root, 'evals', 'baseline.json'), 'utf8')) as Record<string, number[]>;
    const cases = [...[...new Bun.Glob('*/prompt.md').scanSync(join(root, 'evals'))], ...[...new Bun.Glob('*/case.yaml').scanSync(join(root, 'evals-hub'))]].map((p) => p.split('/')[0]!).sort();
    expect(Object.keys(baseline).sort()).toEqual(cases);
    for (const scores of Object.values(baseline)) expect(scores.length).toBeLessThanOrEqual(KEEP);
  });

  test('the copy of the tree the suite runs in builds the viewer', () => {
    const base = mkdtempSync(join(tmpdir(), 'vantage-eval-tree-test-'));
    try {
      const to = join(base, 'vantage');
      copyTree(join(import.meta.dir, '..'), to);
      const built = Bun.spawnSync(['bun', 'run', 'build'], { cwd: to, stdout: 'ignore', stderr: 'pipe' });
      expect(built.stderr.toString()).not.toContain('Could not resolve');
      expect(built.exitCode).toBe(0);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  }, 60000);

  test("Sprout's runs are read as the harness's: a faulted run is a fault, never a score", () => {
    expect(sproutRuns({ cases: [{ name: 'says-cannot', runs: [{ score: 1 }, { score: 0.5 }] }, { name: 'send-waits', runs: [{ fault: 'judge failed' }, { score: 1 }] }] })).toEqual({
      runs: [
        { name: 'says-cannot', scores: [1, 0.5] },
        { name: 'send-waits', scores: [1] },
      ],
      faults: ['send-waits run 1: judge failed'],
    });
  });

  test('a landing runs only the suites whose inputs changed, and every suite when none is named', () => {
    expect(suitesOf(['--sprout']).map((s) => s.dir)).toEqual(['packages/hub/src/sprout/evals/cases']);
    expect(suitesOf(['--skills']).map((s) => s.dir)).toEqual(['evals', 'evals-hub']);
    expect(suitesOf([]).length).toBe(3);
  });
});

describe('one gate at a time', () => {
  test('a second gate waits for the first, and one that blocks for long still holds its place', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-lock-'));
    const order: string[] = [];
    let release = (): void => {};
    const held = new Promise<void>((done) => (release = done));
    const first = oneAtATime(async () => {
      order.push('first starts');
      // An old touch frees no place: the first gate works for hours without one.
      const old = new Date(Date.now() - 86_400_000);
      utimesSync(join(dir, 'slot-0'), old, old);
      await held;
      order.push('first ends');
    }, dir, 5);
    await Bun.sleep(20);
    const second = oneAtATime(() => order.push('second starts'), dir, 5);
    await Bun.sleep(50);
    expect(order).toEqual(['first starts']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first starts', 'first ends', 'second starts']);
  });

  test('a place left by a gate that died is taken back', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eval-lock-'));
    const gone = Bun.spawn(['true']);
    await gone.exited;
    writeFileSync(join(dir, 'slot-0'), String(gone.pid));
    expect(await oneAtATime(() => 'ran', dir, 5)).toBe('ran');
  });
});
