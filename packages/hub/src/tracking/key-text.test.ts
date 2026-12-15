/** A retaken code's old keys end, and the hub's own text that named them names their items by the keys they carry now (VAN-3144). */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { dayText, writeDay } from '../journal/store.ts';
import { findItem } from './access.ts';
import { put } from './write.ts';
import { rewriteKeys } from './key-text.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KIND = (name: string) => `title: ${name}\nkind: { name: ${name}, base: work-item }\nviews: []\n`;
const RECORD = `---\ntitle: Prices come first\nstatus: accepted\ncategory: 2\ndecided: 2026-11-01\ndeciders: [person@example.com]\nsaid: [decide it as written]\n---\n\n## Context\n\nSHOP-2 asked for it.\n\n## Decision\n\nPrice before stocking.\n\n## Consequences\n\n### Benefits\n\nOne price.\n\n### Costs\n\nOne wait.\n\n## Alternatives considered\n\n### Stock first\n\nPrices drift.\n`;
const DAY = '2026-11-03';

describe('text that named an ended key', () => {
  test('swaps each key the map names in one pass, and leaves look-alikes alone', () => {
    const keys = new Map([['SHOP-1', 'SHOP-2'], ['SHOP-2', 'STORE-1']]);
    expect(rewriteKeys('SHOP-1 then SHOP-2, not SHOP-10, xSHOP-1, or SHOP-1-2; /work/SHOP-2.', keys)).toBe('SHOP-2 then STORE-1, not SHOP-10, xSHOP-1, or SHOP-1-2; /work/STORE-1.');
  });

  test("a retake writes every place in the hub that named its old keys: items, notes, comments, pages, records, and journal days", async () => {
    const t = await testApp();
    opened.push(t);
    const ada = await t.bearer('ada');
    const send = (method: string, path: string, body: unknown) => t.json(path, { method, headers: ada.headers, body: JSON.stringify(body) });
    const hub = await agent(t, ada.headers);
    const p = ada.principal;
    expect((await send('POST', '/api/v1/workspaces', { name: 'Shop' })).status).toBe(201);
    expect((await send('POST', '/api/v1/workspaces/shop/documents', { yaml: KIND('Shop work') })).status).toBe(201);
    await put(t.ctx, p, { kind: 'shop/shop-work', title: 'Stock the shelves' }, 'a');
    await put(t.ctx, p, { kind: 'shop/shop-work', title: 'Price the stock', body: 'Do it after SHOP-1.' }, 'b');
    await put(t.ctx, p, { kind: 'shop/shop-work', title: 'Follow SHOP-2' }, 'c');
    await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'SHOP-1', note: 'Waits on SHOP-2.' }] } });
    await hub.call('vantage_write', { writes: [{ address: 'shop/notes', text: 'title: Notes\nviews:\n  - { id: n, kind: doc, title: Notes, file: pages/notes.md }\n' }, { address: 'shop/notes/pages/notes.md', text: '# Notes\n\nSee SHOP-2 before the doors open.\n' }] });
    expect((await send('POST', '/api/v1/workspaces/shop/documents/notes/comments', { text: 'Is SHOP-2 priced?' })).status).toBe(201);
    await hub.call('vantage_registries', { action: 'create', workspace: 'shop', prefix: 'RULE', name: 'Rules' });
    await hub.call('vantage_write', { writes: [{ address: 'RULE', text: RECORD }] });
    const own = await workspaceAt(t.ctx, p, '~', 'author');
    await writeDay(t.ctx, p, own, DAY, '# Tuesday\n\nPriced SHOP-2.\n', { revision: undefined, surface: 'browser' });

    // Shop gives SHOP up; Depot takes it and its old keys end.
    expect((await send('PUT', '/api/v1/workspaces/shop/code', { code: 'STORE' })).status).toBe(200);
    expect((await send('POST', '/api/v1/workspaces', { name: 'Depot' })).status).toBe(201);
    expect((await send('POST', '/api/v1/workspaces/depot/documents', { yaml: KIND('Depot work') })).status).toBe(201);
    await put(t.ctx, p, { kind: 'depot/depot-work', title: 'Sweep the floor' }, 'd');
    const taken = await send('PUT', '/api/v1/workspaces/depot/code', { code: 'SHOP', release: true });
    expect(taken.status).toBe(200);
    expect(taken.body).toMatchObject({ code: 'SHOP', ended: 3, rewrote: { items: 2, notes: 1, comments: 1, documents: 1, records: 1, days: 1, cannot: [] } });

    // Every place names the items by the keys they carry now; the history keeps what each said.
    expect((await findItem(t.ctx, p, 'STORE-3')).item.title).toBe('Follow STORE-2');
    expect(await hub.call('vantage_read', { addresses: ['STORE-2'] })).toContain('Do it after STORE-1.');
    expect(await hub.call('vantage_read', { addresses: ['STORE-1#notes'] })).toContain('Waits on STORE-2.');
    expect(await hub.call('vantage_read', { addresses: ['shop/notes/pages/notes.md'] })).toContain('See STORE-2 before the doors open.');
    const comments = (await t.json('/api/v1/workspaces/shop/documents/notes/comments', { headers: ada.headers })).body['comments'] as { text: string }[];
    expect(comments.map((c) => c.text)).toEqual(['Is STORE-2 priced?']);
    expect(await hub.call('vantage_read', { addresses: ['RULE-2001#context'] })).toContain('STORE-2 asked for it.');
    expect((await dayText(t.ctx, own, DAY)).text).toContain('Priced STORE-2.');
    // SHOP-1 is Depot's item now.
    expect((await findItem(t.ctx, p, 'SHOP-1')).item.title).toBe('Sweep the floor');
  });
});
