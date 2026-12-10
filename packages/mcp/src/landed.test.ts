import { describe, expect, test } from 'bun:test';
import { answeredIn, commitsIn, landedIn, landedReason, remember, unasked, type LandedCard } from './landed.ts';
import { REPLY_SHOWN } from './shown.ts';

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

  test('names each key, with the lines its Meets trailers name', () => {
    const landed = landedIn(
      [
        { sha: 'a1', message: 'feat(shop): cache prices\n\nWork: SW-12\nMeets: SW-12#1, SW-12#3' },
        { sha: 'b2', message: 'fix(shop): empty the cache for #SW-12 and SHOP-4\n\nMeets: none' },
        { sha: 'c3', message: 'chore: bump sha-256 and the v2-1 tag' },
      ],
    );
    expect(landed).toEqual([
      { key: 'SW-12', meets: [1, 3], shas: ['a1', 'b2'] },
      { key: 'SHOP-4', meets: [], shas: ['b2'] },
    ]);
  });
});

describe('what a session was already asked', () => {
  const landed = [
    { key: 'SW-12', meets: [], shas: ['a1'] },
    { key: 'SHOP-4', meets: [], shas: ['b2'] },
  ];

  test('names an item once, and again only after a new commit for it lands', () => {
    const asked = remember({}, landed, ['SW-12']);
    expect(asked).toEqual({ 'SW-12': ['a1'] });
    expect(unasked(landed, asked).map((l) => l.key)).toEqual(['SHOP-4']);
    const later = [{ key: 'SW-12', meets: [], shas: ['a1', 'd4'] }];
    expect(unasked(later, asked).map((l) => l.key)).toEqual(['SW-12']);
    expect(remember(asked, later, ['SW-12'])).toEqual({ 'SW-12': ['a1', 'd4'] });
  });

  test('keeps no memory of an item it did not name', () => {
    expect(remember({}, landed, [])).toEqual({});
  });
});

describe('the reason a turn stops', () => {
  const card = (over: Partial<LandedCard>): LandedCard => ({ key: 'SW-12', kind: 'shop/work', title: 'Cache the prices', class: 'in-progress', criteria: [{ n: 1, text: 'Prices answer from the cache.', tick: null }, { n: 2, text: '(live) A price shows in a second.', tick: null }], ...over });

  test('names an item under way with an open line, past the lines its commits meet', () => {
    const { reason, named } = landedReason([card({})], [{ key: 'SW-12', meets: [1] }], link)!;
    expect(named).toEqual(['SW-12']);
    expect(reason).toContain('- [SW-12 (Cache the prices)](https://hub.example.com/w/shop/work/SW-12): #2 (live) A price shows in a second.');
    expect(reason).not.toContain('#1 Prices');
  });

  test('ends by saying the last reply is on screen, so the next one never repeats it', () => {
    expect(landedReason([card({})], [{ key: 'SW-12', meets: [] }], link)!.reason).toEndWith(REPLY_SHOWN);
  });

  test('passes an item finished, not started, met by its commits, or with no Done when', () => {
    expect(landedReason([card({ class: 'done' })], [], link)).toBeUndefined();
    expect(landedReason([card({ class: 'not-started' })], [], link)).toBeUndefined();
    expect(landedReason([card({})], [{ key: 'SW-12', meets: [1, 2] }], link)).toBeUndefined();
    const { criteria: _none, ...bare } = card({});
    expect(landedReason([bare], [], link)).toBeUndefined();
  });
});

describe('what a session already answered for', () => {
  const use = (name: string, input: unknown): string => JSON.stringify({ message: { content: [{ type: 'tool_use', name, input }] } });
  const landed = [
    { key: 'SW-12', meets: [], shas: ['1a2b3c4d5e6f'] },
    { key: 'SW-13', meets: [], shas: ['9f8e7d6c5b4a'] },
  ];

  test('a note, tick, question, or task on the item after its landing answers it; one before it, or a claim, does not', () => {
    const transcript = [
      use('mcp__plugin_vantage_vantage__vantage_item', { actions: [{ item: 'SW-13', note: 'Before the landing.' }] }),
      JSON.stringify({ content: '[main 1a2b3c4] feat(shop): cache prices' }),
      JSON.stringify({ content: '[main 9f8e7d6] feat(shop): empty the cache' }),
      use('mcp__plugin_vantage_vantage__vantage_item', { actions: [{ item: 'SW-12', note: 'Line 2 waits on a week of traffic.' }, { item: 'SW-13', claim: true }] }),
    ].join('\n');
    expect([...answeredIn(transcript, landed)]).toEqual(['SW-12']);
    const through = [JSON.stringify({ content: '[main 9f8e7d6] feat(shop): empty the cache' }), use('mcp__vantage__vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'SW-13', task: { title: 'Approve the purge' } }] } })].join('\n');
    expect([...answeredIn(through, landed)]).toEqual(['SW-13']);
  });

  test('a new landing after the answer makes the item unanswered again', () => {
    const transcript = [
      JSON.stringify({ content: '[main 1a2b3c4] feat(shop): cache prices' }),
      use('mcp__plugin_vantage_vantage__vantage_item', { actions: [{ item: 'SW-12', tick: { criterion: 1 } }] }),
      JSON.stringify({ content: '[main 1a2b3c4] feat(shop): cache prices' }),
    ].join('\n');
    expect(answeredIn(transcript, landed).size).toBe(0);
  });
});
