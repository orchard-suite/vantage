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
said: [decide it as written]
---

## Context

ADA-1 asks for it, and UTF-8 is not a key.

## Decision

Cache the prices. \`ADA-1\` in code stays code.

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
    await ada.call('vantage_write', { writes: [{ address: 'SW', text: ITEM('Cache the price list', 'Done when ADA-2 ships too.') }] });
    await ada.call('vantage_write', { writes: [{ address: 'SW', text: ITEM('Warm the cache', 'After ADA-1.') }] });
    await ada.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: space, prefix: 'SHOP', name: 'Shop decisions' } });
    await ada.call('vantage_write', { writes: [{ address: 'SHOP', text: RECORD }] });
    url = /url: (\S+)/.exec(await ada.call('vantage_read', { addresses: ['ADA-1'] }))![1]!;
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('the resolver answers a key the reader may open, and leaves a key they may not, and a look-alike, out', async () => {
    const mine = await linksFor(t.ctx, adaP, ['ADA-1', 'SHOP-3001', 'UTF-8', 'SW-99', 'NOPE-1']);
    expect(mine.get('ADA-1')).toEqual({ kind: 'item', url, title: 'Cache the price list' });
    expect(mine.get('SHOP-3001')?.kind).toBe('record');
    expect(mine.get('SHOP-3001')?.url).toEndWith('/decisions/SHOP-3001');
    expect([...mine.keys()].sort()).toEqual(['ADA-1', 'SHOP-3001']);
    expect((await linksFor(t.ctx, otherP, ['ADA-1', 'SHOP-3001'])).size).toBe(0);
    // A copy that leaves the hub links what the organization holds; the hub checks each reader at the door.
    expect((await linksFor(t.ctx, { orgId: adaP.orgId, copy: true }, ['ADA-1', 'SHOP-3001'])).size).toBe(2);
  });

  test('an answer links the first mention of each key with its title, and leaves code, links, and addresses whole', () => {
    const links = new Map([['ADA-1', { kind: 'item' as const, url: 'http://hub.test/w/x/work/ADA-1', title: 'Cache the price list' }]]);
    const out = linkKeys('ADA-1 waits on ADA-1; `ADA-1` and [ADA-1](http://a.test) and http://b.test/ADA-1 and UTF-8', links);
    expect(out).toBe('[ADA-1 (Cache the price list)](http://hub.test/w/x/work/ADA-1) waits on ADA-1; `ADA-1` and [ADA-1](http://a.test) and http://b.test/ADA-1 and UTF-8');
    expect(unlinkKeys(out)).toStartWith('ADA-1 waits on ADA-1;');
  });

  test('a title the line already says is not repeated, and one with brackets or parentheses unlinks whole', () => {
    const links = new Map([
      ['ADA-1', { kind: 'item' as const, url: 'http://hub.test/w/x/work/ADA-1', title: 'Cache the price list' }],
      ['ADA-2', { kind: 'item' as const, url: 'http://hub.test/w/x/work/ADA-2', title: 'Retire [old] feed (v1)' }],
    ]);
    expect(linkKeys('ADA-1  doing  Cache the price list\nthen ADA-2', links)).toBe('[ADA-1](http://hub.test/w/x/work/ADA-1)  doing  Cache the price list\nthen [ADA-2 (Retire (old) feed (v1))](http://hub.test/w/x/work/ADA-2)');
    expect(unlinkKeys(linkKeys('ADA-2 ships.', links))).toBe('ADA-2 ships.');
  });

  test('an item and a record read carry their URL once, and a find matches their words, not the URL', async () => {
    const item = await ada.call('vantage_read', { addresses: ['ADA-1'] });
    expect(item.split(url).length).toBe(3);
    expect(item).toContain(`  link [ADA-1 (Cache the price list)](${url}) ===\n---\nitem: ADA-1\nurl: ${url}\n`);
    const record = await ada.call('vantage_read', { addresses: ['SHOP-3001'] });
    expect(record).toMatch(/  link \[SHOP-3001 \([^)]+\)\]\(http:\/\/hub\.test\/w\/[^/]+\/decisions\/SHOP-3001\) ===\n[\s\S]*\nurl: http:\/\/hub\.test\/w\/[^/]+\/decisions\/SHOP-3001\n/);
    const part = await ada.call('vantage_read', { addresses: ['SHOP-3001#decision'] });
    expect(part).toMatch(/^=== SHOP-3001#decision {2}version \S+ {2}lines \d+-\d+ of \d+ {2}link \[SHOP-3001 \([^)]+\)\]\(http:\/\/hub\.test\/w\/[^/]+\/decisions\/SHOP-3001\) ===/);
    expect(await ada.call('vantage_find', { query: 'hub.test', in: 'SW' })).not.toContain('ADA-1:');
    // The text reads back and writes as it was: the URL is the hub's.
    expect((await ada.call('vantage_patch', { edits: [{ address: 'ADA-1', old: 'Done when ADA-2 ships too.', new: 'Done when ADA-2 ships.' }] })).split('\n')[0]).toBe(`saved ADA-1 (body) ${url}`);
  });

  test('a move and a write answer name each thing with its URL, once', async () => {
    const moved = await ada.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'ADA-1', move: 'doing' }, { item: 'ADA-1', link: { rel: 'waits-on', target: 'ADA-2' } }] } });
    // A line starts with its item as a ready link, `[KEY (Title)](url)`, the first time, for an agent to copy whole.
    expect(moved.split('\n')[0]).toBe(`[ADA-1 (Cache the price list)](${url}) moved open → doing (start); you hold it while you work it`);
    expect(moved.split('\n')[1]).toMatch(/^ADA-1 waits-on \[ADA-2 \([^)]+\)\]\(http:\/\/hub\.test\/w\/[^/]+\/work\/ADA-2\)$/);
    expect((await ada.call('vantage_write', { writes: [{ address: 'SW', text: ITEM('Retire the old price feed', 'Once ADA-1 is done.') }] })).split('\n')[0]).toMatch(/^created \[ADA-3 \(Retire the old price feed\)\]\(http:\/\/hub\.test\/w\/[^/]+\/work\/ADA-3\) \(Open\)$/);
  });

  test('an item page, a record page, and the viewer link the keys the reader may open', async () => {
    const me = await t.bearer('ada');
    const slug = /\/w\/([^/]+)\/work\//.exec(url)![1]!;
    const item = await itemPage(t, `/w/${slug}/work/ADA-2`, me.headers);
    expect(item.body?.kind === 'work' ? item.body.prose?.html : '').toContain(`<a class="v-key" data-key="ADA-1" href="${url}" title="ADA-1 Cache the price list">ADA-1</a>`);
    const r = (await pageModel(t, `/w/${slug}/decisions/SHOP-3001`, me.headers, 'record')).view;
    const record = [r.lead, r.context, r.decision, r.consequences].map((p) => p?.html ?? '').join('');
    expect(record).toContain(`href="${url}"`);
    expect(record).toContain('UTF-8 is not a key');
    expect(record).toContain('<code>ADA-1</code>');
    const links = (await (await t.app.request('/api/v1/links?keys=ADA-1,UTF-8', { headers: me.headers })).json()) as { links: Record<string, { url: string }> };
    expect(Object.keys(links.links)).toEqual(['ADA-1']);
    const other = await t.bearer('other');
    expect(((await (await t.app.request('/api/v1/links?keys=ADA-1', { headers: other.headers })).json()) as { links: object }).links).toEqual({});
  });
});
