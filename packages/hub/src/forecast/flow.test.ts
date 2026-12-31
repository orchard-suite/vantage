/** Flow from fixture event logs (VAN-3030): cycle times from the first move under way to done, weekly throughput, and their percentiles per kind, owner, and agent. */
import { describe, expect, test } from 'bun:test';
import { cycleOf, measureFlow, percentile, type ItemLog } from './flow.ts';

const TODAY = '2026-11-28T12:00:00.000Z';
const at = (daysAgo: number): string => new Date(Date.parse(TODAY) - daysAgo * 86_400_000).toISOString();

/** An item made `made` days ago, under way `start` days ago, done `end` days ago. */
const log = (key: string, made: number, start: number | null, end: number, owner: string | null = 'user:ada', agent?: string): ItemLog => ({
  id: key.toLowerCase(),
  key,
  kind: key.split('-')[0]!,
  owner,
  events: [
    { at: at(made), type: 'created', class: 'not-started' },
    ...(agent ? [{ at: at(start ?? made), type: 'claimed' as const, agent }] : []),
    ...(start !== null ? [{ at: at(start), type: 'moved' as const, class: 'in-progress' as const }] : []),
    { at: at(end), type: 'moved', class: 'done' },
  ],
});

describe('percentiles', () => {
  test('nearest rank: the smallest value with at least p percent at or below it', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(xs, 50)).toBe(5);
    expect(percentile(xs, 85)).toBe(9);
    expect(percentile([4], 85)).toBe(4);
    expect(percentile([], 50)).toBe(0);
  });
});

describe('cycle time', () => {
  test('runs from the first move under way to the move that left it done; a reopened item counts from its first start', () => {
    const c = cycleOf([
      { at: at(20), type: 'created', class: 'not-started' },
      { at: at(10), type: 'moved', class: 'in-progress' },
      { at: at(8), type: 'moved', class: 'done' },
      { at: at(7), type: 'moved', class: 'in-progress' },
      { at: at(4), type: 'moved', class: 'done' },
    ]);
    expect(c).toEqual({ start: at(10), end: at(4) });
    // Proof that certifies finished work a day later never makes it look slower.
    expect(cycleOf([{ at: at(10), type: 'moved', class: 'in-progress' }, { at: at(4), type: 'moved', class: 'done' }, { at: at(1), type: 'moved', class: 'done' }])).toEqual({ start: at(10), end: at(4) });
  });

  test('an item not done at the end of its log has no cycle; one done with no start counts only as done', () => {
    expect(cycleOf([{ at: at(9), type: 'moved', class: 'in-progress' }, { at: at(3), type: 'moved', class: 'done' }, { at: at(1), type: 'moved', class: 'in-progress' }])).toBeUndefined();
    expect(cycleOf([{ at: at(9), type: 'created', class: 'not-started' }, { at: at(3), type: 'moved', class: 'done' }])).toEqual({ end: at(3) });
  });
});

describe('flow', () => {
  test('per kind, owner, and agent, over the window, with the 50th and 85th percentiles', () => {
    const logs = [
      log('SW-1', 30, 10, 8, 'user:ada', 'agent:a'), // 2 days
      log('SW-2', 30, 12, 8, 'user:ada', 'agent:a'), // 4 days
      log('SW-3', 30, 20, 14, 'user:ada'), // 6 days
      log('SW-4', 30, 9, 1, 'user:bob', 'agent:b'), // 8 days
      log('PLAN-1', 60, 40, 30, null), // 10 days
      log('SW-5', 200, 150, 120), // outside the window
      log('SW-6', 10, null, 2, 'user:bob'), // done with no start: throughput only
    ];
    const f = measureFlow(logs, TODAY, 90);
    expect(f.weeks).toBe(12);
    expect(f.all.done).toBe(6);
    expect(f.all.samples).toEqual([2, 4, 6, 8, 10]);
    expect(f.all.cycle).toEqual({ n: 5, p50: 6, p85: 10 });
    expect(f.kind.get('SW')!.cycle).toEqual({ n: 4, p50: 4, p85: 8 });
    expect(f.kind.get('PLAN')!.done).toBe(1);
    expect(f.owner.get('user:ada')!.cycle).toEqual({ n: 3, p50: 4, p85: 6 });
    expect(f.owner.get('user:bob')!.done).toBe(2);
    expect(f.owner.has('null')).toBe(false);
    expect(f.agent.get('agent:a')!.samples).toEqual([2, 4]);
    expect(f.agent.get('agent:b')!.done).toBe(1);
    // Ada finished two items in the week eight days back, one two weeks back, and none in the other ten weeks.
    expect(f.owner.get('user:ada')!.throughput).toEqual({ n: 12, p50: 0, p85: 1 });
    // A narrower window keeps only what finished inside it.
    expect(measureFlow(logs, TODAY, 7).all.done).toBe(2);
  });
});
