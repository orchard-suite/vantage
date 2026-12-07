import { describe, expect, test } from 'bun:test';
import { commitsIn, landedIn, landedReason, type LandedCard } from './landed.ts';

const link = (key: string): string => `https://hub.example.com/w/shop/work/${key}`;

describe('what a session landed', () => {
  test('reads the commits git printed in the transcript, once each, escaped or not', () => {
    const transcript = [
      JSON.stringify({ content: '[main 1a2b3c4] feat(shop): cache prices\n 2 files changed' }),
      JSON.stringify({ content: '[worktree-x (root-commit) 9f8e7d6c] chore: start' }),
      '[main 1a2b3c4] feat(shop): cache prices',
      'see [SW-6](https://hub.example.com) and [a b] c',
    ].join('\n');
    expect(commitsIn(transcript)).toEqual(['1a2b3c4', '9f8e7d6c']);
  });

  test('names each item of the kinds, with the lines its Meets trailers name', () => {
    const landed = landedIn(['feat(shop): cache prices\n\nWork: SW-12\nMeets: SW-12#1, SW-12#3', 'fix(shop): empty the cache for #SW-12 and SHOP-4\n\nMeets: none', 'chore: bump SHA-256 and OTHER-9'], ['SHOP', 'SW']);
    expect(landed).toEqual([
      { key: 'SW-12', meets: [1, 3] },
      { key: 'SHOP-4', meets: [] },
    ]);
  });
});

describe('the reason a turn stops', () => {
  const card = (over: Partial<LandedCard>): LandedCard => ({ key: 'SW-12', title: 'Cache the prices', class: 'in-progress', criteria: [{ n: 1, text: 'Prices answer from the cache.', tick: null }, { n: 2, text: '(live) A price shows in a second.', tick: null }], ...over });

  test('names an item under way with an open line, past the lines its commits meet', () => {
    const reason = landedReason([card({})], [{ key: 'SW-12', meets: [1] }], link)!;
    expect(reason).toContain('- [SW-12 (Cache the prices)](https://hub.example.com/w/shop/work/SW-12): #2 (live) A price shows in a second.');
    expect(reason).not.toContain('#1 Prices');
  });

  test('passes an item finished, not started, met by its commits, or with no Done when', () => {
    expect(landedReason([card({ class: 'done' })], [], link)).toBeUndefined();
    expect(landedReason([card({ class: 'not-started' })], [], link)).toBeUndefined();
    expect(landedReason([card({})], [{ key: 'SW-12', meets: [1, 2] }], link)).toBeUndefined();
    const { criteria: _none, ...bare } = card({});
    expect(landedReason([bare], [], link)).toBeUndefined();
  });
});
