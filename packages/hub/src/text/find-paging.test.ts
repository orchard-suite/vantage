import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { put } from '../tracking/write.ts';
import { FIND_PAGE } from './items.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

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
