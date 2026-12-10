import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { put } from '../tracking/write.ts';
import { FIND_PAGE } from './items.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

describe('find across a workspace or the hub', () => {
  test('words find tracked items by the search index, a few at a time; a pattern reads the first page of them', async () => {
    const t = await testApp();
    const me = await t.bearer('reader', { admin: true });
    const ws = String((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) })).body['slug']);
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Let shoppers save a cart' }, 'k1');
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Refund page' }, 'k2');
    const a = await agent(t, me.headers);
    for (const where of [{ in: ws }, {}]) {
      const found = await a.call('vantage_find', { query: 'save cart', ...where });
      expect(found).toContain('[SW-1 (Let shoppers save a cart)]');
      expect(found).toContain('SW-1:');
      expect(found).not.toContain('SW-2');
    }
    for (let i = 0; i < 14; i++) await put(t.ctx, me.principal, { kind: 'SW', title: `Cart chore ${i}` }, `c${i}`);
    expect(await a.call('vantage_find', { query: 'cart', in: ws })).toContain('3 more items hold those words and were not looked through');
    const pattern = await a.call('vantage_find', { query: 'cart|refund', regex: true, in: ws });
    // A pattern reads the space's items too: the first page of them, and it names the lists that hold the rest.
    expect(pattern).toContain('[SW-1 (Let shoppers save a cart)]');
    expect(pattern).not.toContain('were not looked through');
    // Words with a bar between them match nothing as words, so they are read as the pattern they are; another pattern's shape says how one is sent.
    const either = await a.call('vantage_find', { query: 'basket|refund', in: `${ws}/work/shop-work` });
    expect(either).toContain('no line holds "basket|refund" as words; read as a pattern:');
    expect(either).toContain('[SW-2 (Refund page)]');
    expect(await a.call('vantage_find', { query: 'bask.*t', in: `${ws}/work/shop-work` })).toContain('it looks like a pattern: send regex: true to match one');
    for (let i = 0; i < FIND_PAGE; i++) await put(t.ctx, me.principal, { kind: 'SW', title: `Late chore ${i}` }, `l${i}`);
    expect(await a.call('vantage_find', { query: 'cart|refund', regex: true, in: ws })).toContain(`16 more items here were not looked through. more: vantage_find in: one of ${ws}/work/shop-work`);
    // A kind that is not there is refused, never answered as a search that found nothing.
    expect((await a.attempt('vantage_find', { query: 'cart', in: `${ws}/work/requests` })).text).toContain(`no kind ${ws}/requests`);
    await t.ctx.db.close();
  }, 60_000);
});

describe("find's paging hint and its case (VANW-908)", () => {
  test('the hint for the next page of a kind opens as given, (?i) is taken, and matchCase matches case', async () => {
    const t = await testApp();
    const me = await t.bearer('reader', { admin: true });
    const ws = String((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) })).body['slug']);
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    for (let i = 0; i <= FIND_PAGE; i++) await put(t.ctx, me.principal, { kind: 'SW', title: i === FIND_PAGE ? 'Cache the Prices' : `Chore ${i}` }, `p${i}`);
    const a = await agent(t, me.headers);
    const first = await a.call('vantage_find', { query: 'prices', regex: true, in: `${ws}/work/shop-work` });
    const next = /more: vantage_find in: (\S+)/.exec(first)?.[1];
    expect(next).toBe(`${ws}/work/shop-work#page-2`);
    expect(first).toContain('Cache the Prices');
    expect(await a.call('vantage_find', { query: 'prices', regex: true, in: next! })).toContain('items 61-61 of 61');
    const kind = `${ws}/work/shop-work`;
    expect(await a.call('vantage_find', { query: '(?i)PRICES', regex: true, in: kind })).toContain('Cache the Prices');
    expect(await a.call('vantage_find', { query: 'prices', regex: true, matchCase: true, in: kind })).not.toContain('Cache the Prices');
    expect(await a.call('vantage_find', { query: 'Prices', regex: true, matchCase: true, in: kind })).toContain('Cache the Prices');
    // A hit names its item by its title; what counts is the words it says the item holds.
    const cased = await a.call('vantage_find', { query: 'cache the', matchCase: true, in: kind });
    expect(cased).toContain('no line holds every word');
    expect(cased).toContain('1 line with the\n');
    expect(await a.call('vantage_find', { query: 'cache the', in: kind })).toContain('Cache the Prices');
    await t.ctx.db.close();
  }, 60_000);
});
