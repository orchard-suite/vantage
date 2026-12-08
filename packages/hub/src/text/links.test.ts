/** Every key a reader sees links to its thing (VAN-0005): one resolver, the answers that name things, and the pages that show them. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { itemPage, pageModel, testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import { linkKeys, linksFor, unlinkKeys } from './links.ts';
import type { Principal } from '../auth/principal.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
views: []
`;

const ITEM = (title: string, body: string): string => `---\ntitle: ${title}\n---\n\n${body}\n`;

const RECORD = `---
title: Prices come from one cache
status: accepted
category: 3
decided: 2026-11-01
deciders: [maintainers@example.com]
---

## Context

SW-1 asks for it, and UTF-8 is not a key.

## Decision

Cache the prices. \`SW-1\` in code stays code.

## Consequences

One place to warm.
`;

describe('keys link to their things', () => {
  let t: TestApp;
  let ada: Agent;
  let adaP: Principal;
  let otherP: Principal;
  let url: string;
  beforeAll(async () => {
    t = await testApp();
    const me = await t.bearer('ada');
    adaP = me.principal;
    otherP = (await t.bearer('other')).principal;
    ada = await agent(t, me.headers);
    const space = /saved (\S+)\/shop-work/.exec(await ada.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] }))![1]!;
    await ada.call('vantage_write', { writes: [{ address: 'SW', text: ITEM('Cache the price list', 'Done when SW-2 ships too.') }] });
    await ada.call('vantage_write', { writes: [{ address: 'SW', text: ITEM('Warm the cache', 'After SW-1.') }] });
    await ada.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: space, prefix: 'SHOP', name: 'Shop decisions' } });
    await ada.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD }] });
    url = /url: (\S+)/.exec(await ada.call('vantage_read', { addresses: ['SW-1'] }))![1]!;
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('the resolver answers a key the reader may open, and leaves a key they may not, and a look-alike, out', async () => {
    const mine = await linksFor(t.ctx, adaP, ['SW-1', 'SHOP-3001', 'UTF-8', 'SW-99', 'NOPE-1']);
    expect(mine.get('SW-1')).toEqual({ kind: 'item', url, title: 'Cache the price list' });
    expect(mine.get('SHOP-3001')?.kind).toBe('record');
    expect(mine.get('SHOP-3001')?.url).toEndWith('/decisions/SHOP-3001');
    expect([...mine.keys()].sort()).toEqual(['SHOP-3001', 'SW-1']);
    expect((await linksFor(t.ctx, otherP, ['SW-1', 'SHOP-3001'])).size).toBe(0);
    // A copy that leaves the hub links what the organization holds; the hub checks each reader at the door.
    expect((await linksFor(t.ctx, { orgId: adaP.orgId, copy: true }, ['SW-1', 'SHOP-3001'])).size).toBe(2);
  });

  test('an answer links the first mention of each key with its title, and leaves code, links, and addresses whole', () => {
    const links = new Map([['SW-1', { kind: 'item' as const, url: 'http://hub.test/w/x/work/SW-1', title: 'Cache the price list' }]]);
    const out = linkKeys('SW-1 waits on SW-1; `SW-1` and [SW-1](http://a.test) and http://b.test/SW-1 and UTF-8', links);
    expect(out).toBe('[SW-1 (Cache the price list)](http://hub.test/w/x/work/SW-1) waits on SW-1; `SW-1` and [SW-1](http://a.test) and http://b.test/SW-1 and UTF-8');
    expect(unlinkKeys(out)).toStartWith('SW-1 waits on SW-1;');
  });

  test('a title the line already says is not repeated, and one with brackets or parentheses unlinks whole', () => {
    const links = new Map([
      ['SW-1', { kind: 'item' as const, url: 'http://hub.test/w/x/work/SW-1', title: 'Cache the price list' }],
      ['SW-2', { kind: 'item' as const, url: 'http://hub.test/w/x/work/SW-2', title: 'Retire [old] feed (v1)' }],
    ]);
    expect(linkKeys('SW-1  doing  Cache the price list\nthen SW-2', links)).toBe('[SW-1](http://hub.test/w/x/work/SW-1)  doing  Cache the price list\nthen [SW-2 (Retire (old) feed (v1))](http://hub.test/w/x/work/SW-2)');
    expect(unlinkKeys(linkKeys('SW-2 ships.', links))).toBe('SW-2 ships.');
  });

  test('an item and a record read carry their URL once, and a find matches their words, not the URL', async () => {
    const item = await ada.call('vantage_read', { addresses: ['SW-1'] });
    expect(item.split(url).length).toBe(2);
    expect(item).toContain(`---\nitem: SW-1\nurl: ${url}\n`);
    const record = await ada.call('vantage_read', { addresses: ['SHOP-3001'] });
    expect(record).toMatch(/\nurl: http:\/\/hub\.test\/w\/[^/]+\/decisions\/SHOP-3001\n/);
    const part = await ada.call('vantage_read', { addresses: ['SHOP-3001#decision'] });
    expect(part).toMatch(/^=== SHOP-3001#decision {2}version \S+ {2}lines \d+-\d+ of \d+ {2}url http:\/\/hub\.test\/w\/[^/]+\/decisions\/SHOP-3001 ===/);
    expect(await ada.call('vantage_find', { query: 'hub.test', in: 'SW' })).not.toContain('SW-1:');
    // The text reads back and writes as it was: the URL is the hub's.
    expect(await ada.call('vantage_patch', { edits: [{ address: 'SW-1', old: 'Done when SW-2 ships too.', new: 'Done when SW-2 ships.' }] })).toBe(`saved SW-1 (body) ${url}`);
  });

  test('a move and a write answer name each thing with its URL, once', async () => {
    const moved = await ada.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'SW-1', move: 'doing' }, { item: 'SW-1', link: { rel: 'waits-on', target: 'SW-2' } }] } });
    // A line starts with its item's key, as the bridge reads it, and names the item's title after its key and ends with its URL the first time.
    expect(moved.split('\n')[0]).toBe(`SW-1 (Cache the price list) moved open → doing (start); you hold it while you work it ${url}`);
    expect(moved.split('\n')[1]).toMatch(/^SW-1 waits-on \[SW-2 \([^)]+\)\]\(http:\/\/hub\.test\/w\/[^/]+\/work\/SW-2\)$/);
    expect(await ada.call('vantage_write', { writes: [{ address: 'SW', text: ITEM('Retire the old price feed', 'Once SW-1 is done.') }] })).toMatch(/^created SW-3: Retire the old price feed \(Open\) http:\/\/hub\.test\/w\/[^/]+\/work\/SW-3$/);
  });

  test('an item page, a record page, and the viewer link the keys the reader may open', async () => {
    const me = await t.bearer('ada');
    const slug = /\/w\/([^/]+)\/work\//.exec(url)![1]!;
    const item = await itemPage(t, `/w/${slug}/work/SW-2`, me.headers);
    expect(item.body?.kind === 'work' ? item.body.prose?.html : '').toContain(`<a class="v-key" data-key="SW-1" href="${url}" title="SW-1 Cache the price list">SW-1</a>`);
    const r = (await pageModel(t, `/w/${slug}/decisions/SHOP-3001`, me.headers, 'record')).view;
    const record = [r.lead, r.context, r.decision, r.consequences].map((p) => p?.html ?? '').join('');
    expect(record).toContain(`href="${url}"`);
    expect(record).toContain('UTF-8 is not a key');
    expect(record).toContain('<code>SW-1</code>');
    const links = (await (await t.app.request('/api/v1/links?keys=SW-1,UTF-8', { headers: me.headers })).json()) as { links: Record<string, { url: string }> };
    expect(Object.keys(links.links)).toEqual(['SW-1']);
    const other = await t.bearer('other');
    expect(((await (await t.app.request('/api/v1/links?keys=SW-1', { headers: other.headers })).json()) as { links: object }).links).toEqual({});
  });
});
