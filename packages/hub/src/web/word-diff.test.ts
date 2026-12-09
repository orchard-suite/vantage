import { describe, expect, test } from 'bun:test';
import { wordDiff } from './word-diff.ts';

const own = (w: readonly { t: string; own: boolean }[]): string[] => w.filter((x) => x.own).map((x) => x.t);

describe('a word diff of two texts', () => {
  test('marks only the words one side says', () => {
    const d = wordDiff('A price feed for the shop', 'A live price feed for the shop, daily');
    expect(own(d.a)).toEqual([]);
    expect(own(d.b)).toEqual(['live', 'daily']);
  });

  test('two texts that match, but for case and marks, mark nothing', () => {
    const d = wordDiff('Send the report.', 'send the Report');
    expect(own(d.a)).toEqual([]);
    expect(own(d.b)).toEqual([]);
  });

  test('a word changed in place is marked on both sides', () => {
    const d = wordDiff('Move the cache to Redis', 'Move the cache to Postgres');
    expect(own(d.a)).toEqual(['Redis']);
    expect(own(d.b)).toEqual(['Postgres']);
  });
});
