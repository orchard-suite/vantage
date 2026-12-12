/** A read names a part the way an agent asks for it: a card and a body, a line range either way, and a miss that lists the parts there are. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { partOfThing } from './parts.ts';
import type { TextThing } from './things.ts';

const ITEM: TextThing = {
  address: 'SHOP-12',
  version: '1',
  kind: 'markdown',
  text: '---\ntitle: Refunds reach the card\nstate: doing\n---\n\n## Why\n\nA refund waits a week.\n\n## Done when\n\n1. A refund lands in a day.',
};

describe('the parts of a thing', () => {
  test('a thing with front matter reads its card, also asked as header, and its body', () => {
    expect(partOfThing(ITEM, 'card').text).toBe('---\ntitle: Refunds reach the card\nstate: doing\n---');
    expect(partOfThing(ITEM, 'header').range).toEqual({ from: 1, to: 4 });
    expect(partOfThing(ITEM, 'body').text.trim().startsWith('## Why')).toBe(true);
  });

  test('a line range reads with or without the second L', () => {
    const yaml: TextThing = { address: 'shop/checkout', version: '1', kind: 'yaml', text: 'a: 1\nb: 2\nc: 3\nd: 4' };
    expect(partOfThing(yaml, 'L2-L3').text).toBe('b: 2\nc: 3');
    expect(partOfThing(yaml, 'L2-3').text).toBe('b: 2\nc: 3');
  });

  test('a part that is not there is refused with the parts that are', () => {
    expect(() => partOfThing(ITEM, 'sizes')).toThrow('SHOP-12 has no part sizes; its parts: card, body, why, done-when, or lines as L10-20');
  });

  test('an address with no text of its own reads as its outline', async () => {
    const t = await testApp();
    const a = await agent(t, (await t.bearer('ada')).headers);
    await a.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Platform' } });
    const read = await a.call('vantage_read', { addresses: ['platform'] });
    expect(read).toContain('=== platform: no text of its own; its outline ===');
    await t.ctx.db.close();
  });
});
