/** The index feed (VAN-3084): what each thing becomes in the index, who may find it, and how saves, archives, and failures reach the index. */
import { describe, expect, test } from 'bun:test';
import { fixtureIndexTarget, INDEX_SCHEMAS, type FixtureIndex, type IndexedItem } from '@vantage/publish';
import { world } from '../testing.ts';
import { restoreWorkspace } from '../workspace-lifecycle.ts';
import { runIndex } from './feed.ts';

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, parts: [SHOP] }\nviews: []\n';
const NOTES = { yaml: 'title: Checkout notes\nviews:\n  - { id: notes, kind: doc, title: Notes, file: pages/notes.md }\n', pages: { 'pages/notes.md': '# How checkout pays\n\nThe Shop API takes the card.\n' } };
const RECORD = { title: 'Orders go through one API', category: 2, deciders: ['avery@example.com'], decidedOn: '2026-11-01', updatedOn: '2026-11-01', context: 'Two apps wrote orders.', decision: 'Only the Shop API writes orders.', consequences: 'One writer.', alternatives: [{ option: 'Shared database', rejected: 'Two writers drift.' }] };

let n = 0;
const keyed = (h: Record<string, string>): Record<string, string> => ({ ...h, 'idempotency-key': `ix${++n}` });

/** A Shop space with a page, a record, and an item with a note, saved while the hub keeps an index. */
const shopWorld = world(async (t) => {
  const ada = await t.bearer('ada', { admin: true });
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  expect(made.status).toBe(201);
  const shop = String(made.body['slug']);
  const shopId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [shop]))[0]!.id;
  for (const body of [{ yaml: KIND }, NOTES]) expect((await t.json(`/api/v1/workspaces/${shop}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${shop}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Shop decisions' }) })).status).toBe(201);
  expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify(RECORD) })).status).toBe(201);
  expect((await t.json('/api/v1/items', { method: 'PUT', headers: keyed(ada.headers), body: JSON.stringify({ kind: 'SHOP', title: 'Take card payments', body: 'Cards first, then wallets.', owner: 'me' }) })).status).toBeLessThan(300);
  expect((await t.json('/api/v1/items/SHOP-1/notes', { method: 'POST', headers: keyed(ada.headers), body: JSON.stringify({ text: 'The processor is picked.' }) })).status).toBeLessThan(300);
  return { ada, shop, shopId };
}, { env: { INDEX_TARGET: 'fixture' }, indexTargets: [fixtureIndexTarget()] });

async function seeded() {
  const index: FixtureIndex = fixtureIndexTarget();
  const t = await shopWorld({ indexTargets: [index] });
  const { ada, shop, shopId } = t.made;
  const orgId = ada.principal.orgId;
  const byKind = (kind: string): IndexedItem[] => [...index.items.values()].filter((i) => i.properties.kind === kind);
  return { t, ada, shop, shopId, index, orgId, byKind, push: (now?: Date) => runIndex(t.ctx, orgId, now) };
}

describe('the index feed (VAN-3084)', () => {
  test('each page, record, and item becomes one indexed item with its fields, its text, and its space members as its access', async () => {
    const s = await seeded();
    const r = await s.push();
    expect(r).toMatchObject({ status: 'pushed', failed: 0 });
    expect(s.index.schemas).toEqual([INDEX_SCHEMAS.documents, INDEX_SCHEMAS.work]);
    expect(s.index.schemas[0]!.properties.filter((p) => p.label).map((p) => [p.name, p.label])).toEqual([['title', 'title'], ['url', 'url'], ['iconUrl', 'iconUrl']]);

    const [page] = s.byKind('page');
    expect(page).toMatchObject({ collection: 'documents', content: '# How checkout pays\n\nThe Shop API takes the card.\n', acl: [{ kind: 'members', workspaceId: s.shopId }] });
    expect(page!.properties).toMatchObject({ title: 'How checkout pays', url: `http://hub.test/w/${s.shop}/checkout-notes#notes`, iconUrl: 'http://hub.test/icon-192.png', workspace: s.shop, kind: 'page', source: 'vantage' });

    const [record] = s.byKind('record');
    expect(record).toMatchObject({ collection: 'documents', properties: { title: 'ARC-2001 Orders go through one API', url: `http://hub.test/w/${s.shop}/decisions/ARC-2001`, state: 'accepted', kind: 'record' } });
    expect(record!.content).toContain('## Decision\n\nOnly the Shop API writes orders.');
    expect(record!.content).toContain('### Shared database\n\nTwo writers drift.');

    const [item] = s.byKind('item');
    expect(item).toMatchObject({ collection: 'work', properties: { title: 'SHOP-1 Take card payments', url: `http://hub.test/w/${s.shop}/work/SHOP-1`, state: 'open', kind: 'item', source: 'vantage', owner: 'ada@example.com' } });
    expect(item!.content).toStartWith('Cards first, then wallets.');
    expect(item!.content).toContain('## Comments\n\nada, ');
    expect(item!.content).toContain(': The processor is picked.');
    expect(Date.parse(item!.properties.date)).toBeGreaterThan(0);
    // The kind's own document has no pages, so it yields nothing.
    expect(s.index.items.size).toBe(3);
  });

  test("a personal space's things and a journal day grant only their owner, and a save of the day reaches the index", async () => {
    const s = await seeded();
    const personal = (await s.t.ctx.db.query<{ slug: string; id: string; name: string }>("select slug, id, name from workspaces where kind = 'personal' and owner_user_id = $1", [s.ada.principal.userId]))[0]!;
    expect((await s.t.json(`/api/v1/workspaces/${personal.slug}/documents`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ ...NOTES, name: 'Mine' }) })).status).toBe(201);
    await s.push();
    const own = s.byKind('page').find((p) => p.properties.workspace === personal.slug)!;
    expect(own.acl).toEqual([{ kind: 'person', objectId: 'oid-ada' }]);
    expect(own.properties.owner).toBe('ada@example.com');
    // A journal day becomes one item in the documents collection.
    const api = `/api/v1/workspaces/${personal.slug}/journal/2026-11-30`;
    const one = await s.t.json(api, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ text: '# Monday\n\nPicked the processor.\n' }) });
    expect(one.status).toBe(200);
    await s.push();
    const [day] = s.byKind('journal');
    expect(day).toMatchObject({ collection: 'documents', content: '# Monday\n\nPicked the processor.\n', acl: [{ kind: 'person', objectId: 'oid-ada' }] });
    expect(day!.properties).toMatchObject({ title: `${personal.name} journal, 2026-11-30`, url: `http://hub.test/w/${personal.slug}?tab=journal&day=2026-11-30`, workspace: personal.slug, owner: 'ada@example.com', source: 'vantage' });
    expect((await s.t.json(api, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ text: '# Monday\n\nPicked it again.\n', revision: one.body['revision'] }) })).status).toBe(200);
    await s.push();
    expect(s.byKind('journal').map((d) => d.content)).toEqual(['# Monday\n\nPicked it again.\n']);
  });

  test('saves reach the index in order; a deleted document becomes a removal', async () => {
    const s = await seeded();
    await s.push();
    s.index.log.length = 0;
    expect((await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ item: 'SHOP-1', title: 'Take card and wallet payments' }) })).status).toBeLessThan(300);
    expect((await s.t.json('/api/v1/items', { method: 'PUT', headers: keyed(s.ada.headers), body: JSON.stringify({ kind: 'SHOP', title: 'Refunds' }) })).status).toBeLessThan(300);
    expect((await s.t.json(`/api/v1/workspaces/${s.shop}/documents/checkout-notes`, { method: 'DELETE', headers: s.ada.headers })).status).toBeLessThan(300);
    await s.push();
    expect(s.index.log.map((c) => (c.op === 'put' ? `put ${c.item.properties.title}` : `remove ${c.collection}`))).toEqual(['put SHOP-1 Take card and wallet payments', 'put SHOP-2 Refunds', 'remove documents']);
    expect(s.byKind('page')).toEqual([]);
    expect((await s.t.ctx.db.query('select 1 from index_feed')).length).toBe(0);
  });

  test('archiving a space removes each of its items and builds nothing for it; restoring brings them back', async () => {
    const s = await seeded();
    await s.push();
    expect((await s.t.json(`/api/v1/workspaces/${s.shop}/archive`, { method: 'POST', headers: s.ada.headers })).status).toBe(200);
    await s.push();
    expect(s.index.items.size).toBe(0);
    expect((await s.t.ctx.db.query('select 1 from index_entries')).length).toBe(0);
    await restoreWorkspace(s.t.ctx, s.ada.principal, 'test', s.shop);
    await s.push();
    expect(s.index.items.size).toBe(3);
  });

  test('a whole space is queued thing by thing behind its row, and a job whose slice is spent leaves the rest to the next job', async () => {
    const s = await seeded();
    await s.push();
    expect((await s.t.json(`/api/v1/workspaces/${s.shop}/archive`, { method: 'POST', headers: s.ada.headers })).status).toBe(200);
    await s.t.ctx.db.query("delete from index_feed where thing <> 'workspace'");
    // One pass and no more: the space's row becomes a row for each of its things, and nothing leaves the index yet.
    await runIndex(s.t.ctx, s.orgId, new Date(), 0);
    expect(s.index.items.size).toBe(3);
    expect(new Set((await s.t.ctx.db.query<{ thing: string }>('select thing from index_feed')).map((r) => r.thing))).toEqual(new Set(['document', 'item', 'record']));
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'index' and state = 'queued'")).length).toBe(1);
    await s.push();
    expect(s.index.items.size).toBe(0);
    expect((await s.t.ctx.db.query('select 1 from index_feed')).length).toBe(0);
  });

  test('a push the index refuses stays queued with a later try, and goes on its next', async () => {
    const s = await seeded();
    // The pass of the saves, then the pass of the space's things queued behind its row.
    s.index.fail(2);
    const now = new Date();
    const first = await s.push(now);
    expect(first).toMatchObject({ put: 0, failed: expect.any(Number) });
    expect(s.index.items.size).toBe(0);
    const waiting = await s.t.ctx.db.query<{ attempts: number; next_at: Date; last_error: string }>('select attempts, next_at, last_error from index_feed');
    expect(waiting.length).toBeGreaterThan(0);
    expect(waiting.every((w) => w.attempts === 1 && new Date(w.next_at) > now && w.last_error.includes('refused'))).toBe(true);
    expect(first.next!.getTime()).toBeGreaterThan(now.getTime());
    const queued = await s.t.ctx.db.query<{ run_at: Date }>("select run_at from jobs where kind = 'index' and state = 'queued'");
    expect(queued.length).toBe(1);
    await s.push(new Date(now.getTime() + 60_000));
    expect(s.index.items.size).toBe(3);
    expect((await s.t.ctx.db.query('select 1 from index_feed')).length).toBe(0);
  });
});
