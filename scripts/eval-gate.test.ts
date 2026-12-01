/** The eval gate judges each case against its own recent scores (VAN-5014). */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { barOf, historyOf, judge, pooled, recorded, runsOf, KEEP } from './eval-gate.ts';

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

  test('the committed seed names every case in the suite', () => {
    const root = join(import.meta.dir, '..');
    const baseline = JSON.parse(readFileSync(join(root, 'evals', 'baseline.json'), 'utf8')) as Record<string, number[]>;
    const cases = [...new Bun.Glob('*/prompt.md').scanSync(join(root, 'evals'))].map((p) => p.split('/')[0]!).sort();
    expect(Object.keys(baseline).sort()).toEqual(cases);
    for (const scores of Object.values(baseline)) expect(scores.length).toBeLessThanOrEqual(KEEP);
  });
});
