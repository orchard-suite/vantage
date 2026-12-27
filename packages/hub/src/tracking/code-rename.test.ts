/** A space's key code is renamed, and every key an item held still finds it (VAN-3144). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { linksFor } from '../text/links.ts';
import { findItem } from './access.ts';
import { find } from './read.ts';
import { compileQuery } from './query-compile.ts';
import { reachOf } from './access.ts';
import { rebuild } from './store.ts';
import { put } from './write.ts';


const KIND = 'title: Shop work\nkind: { name: Shop work, base: work-item }\nviews: []\n';

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const send = (who: typeof ada, method: string, path: string, body: unknown) => t.json(path, { method, headers: who.headers, body: JSON.stringify(body) });
  expect((await send(ada, 'POST', '/api/v1/workspaces', { name: 'Shop' })).status).toBe(201);
  expect((await send(ada, 'POST', '/api/v1/workspaces/shop/documents', { yaml: KIND })).status).toBe(201);
  const first = await put(t.ctx, ada.principal, { kind: 'shop/shop-work', title: 'Stock the shelves' }, 'p1');
  const second = await put(t.ctx, ada.principal, { kind: 'shop/shop-work', title: 'Price the stock' }, 'p2');
  return { ada, bob, first, second };
});

async function seeded() {
  const t = await base();
  const { ada, bob, first, second } = t.made;
  const send = (who: typeof ada, method: string, path: string, body: unknown) => t.json(path, { method, headers: who.headers, body: JSON.stringify(body) });
  const rename = (who: typeof ada, space: string, code: string) => send(who, 'PUT', `/api/v1/workspaces/${space}/code`, { code });
  return { t, ada, bob, send, rename, first: first.key, second: second.key };
}

describe("a space's key code", () => {
  test('its owner renames it: every key follows, and an old key still opens the same item', async () => {
    const { t, ada, rename, first, second } = await seeded();
    expect([first, second]).toEqual(['SHOP-1', 'SHOP-2']);
    const done = await rename(ada, 'shop', 'store');
    expect(done.status).toBe(200);
    expect(done.body).toEqual({ slug: 'shop', code: 'STORE', from: 'SHOP', changed: true });
    expect((await t.ctx.db.query<{ key: string }>("select i.key from item_rows i join workspaces w on w.id = i.workspace_id where w.slug = 'shop' order by i.number")).map((r) => r.key)).toEqual(['STORE-1', 'STORE-2']);
    // The old key opens the item on its page, in the API, and through the agent verbs.
    expect((await findItem(t.ctx, ada.principal, 'SHOP-2')).item.key).toBe('STORE-2');
    expect(((await t.json('/api/v1/items/SHOP-2', { headers: ada.headers })).body['card'] as { key: string }).key).toBe('STORE-2');
    const page = await t.app.request('/w/shop/work/SHOP-2', { headers: ada.headers, redirect: 'manual' });
    expect([page.status, page.headers.get('location')]).toEqual([302, '/w/shop/work/STORE-2']);
    expect(await (await agent(t, ada.headers)).call('vantage_read', { addresses: ['SHOP-1'] })).toContain('item: STORE-1');
    // The next item takes the new code and the next number.
    expect((await put(t.ctx, ada.principal, { kind: 'shop/shop-work', title: 'Paint the sign' }, 'p3')).key).toBe('STORE-3');
    // The same code again changes nothing; the one it gave up comes back, since its keys named the same items.
    expect((await rename(ada, 'shop', 'STORE')).body['changed']).toBe(false);
    expect((await rename(ada, 'shop', 'SHOP')).body).toMatchObject({ code: 'SHOP', from: 'STORE', changed: true });
    expect((await findItem(t.ctx, ada.principal, 'STORE-3')).item.key).toBe('SHOP-3');
  });

  test('the hub refuses a code other work, a registry, or a retired code holds, and a code that is not one', async () => {
    const { t, ada, bob, send, rename } = await seeded();
    expect((await send(ada, 'POST', '/api/v1/workspaces', { name: 'Depot' })).status).toBe(201);
    expect((await send(ada, 'POST', '/api/v1/workspaces/depot/documents', { yaml: KIND.replace(/Shop work/g, 'Depot work') })).status).toBe(201);
    expect((await put(t.ctx, ada.principal, { kind: 'depot/depot-work', title: 'Sweep the floor' }, 'd1')).key).toBe('DEPO-1');
    expect((await send(ada, 'POST', '/api/v1/workspaces/shop/registries', { prefix: 'RULE', name: 'Rules' })).status).toBe(201);
    // Depot gives DEPO up: it stays retired, and no other space takes it without saying so.
    expect((await rename(ada, 'depot', 'YARD')).status).toBe(200);
    const refused = async (code: string) => {
      const r = await rename(ada, 'shop', code);
      return [r.status, String(r.body['error'])];
    };
    expect(await refused('YARD')).toEqual([409, 'YARD is the code of other work in this organization; pick another code']);
    expect(await refused('RULE')).toEqual([409, 'RULE is the prefix of a registry of records; pick another code']);
    expect(await refused('DEPO')).toEqual([409, "DEPO named items once, and 1 old key still open them. Taking it ends them: each then opens this space's item with that key, or none. Text in this hub that names them is written again with their items' keys. Send release to take it."]);
    expect((await rename(ada, 'shop', 'DEPO')).body['details']).toEqual({ code: 'DEPO', ends: 1 });
    expect((await refused('9X'))[0]).toBe(400);
    // Only its owner and Platform admins rename it; a person's own space keeps the code grown from their sign-in name.
    await send(ada, 'POST', '/api/v1/workspaces/shop/grants', { role: 'author', subjectKind: 'user', subjectId: bob.principal.userId });
    expect((await rename(bob, 'shop', 'STORE')).status).toBe(403);
    const own = await rename(bob, 'bob', 'MINE');
    expect([own.status, String(own.body['error'])]).toEqual([400, "A personal space's code comes from its person's sign-in name."]);
    expect((await t.ctx.db.query<{ what: string; details: unknown }>("select what, details from audit where what = 'workspace.code'")).map((r) => r.details)).toEqual([{ from: 'DEPO', to: 'YARD' }]);
  });

  test('a retired code that named no item is free, and one that did is taken again only when the caller says so', async () => {
    const { t, ada, send, rename } = await seeded();
    // Depot takes DEPO and gives it up before it files anything: no key ever carried it.
    expect((await send(ada, 'POST', '/api/v1/workspaces', { name: 'Depot' })).status).toBe(201);
    expect((await rename(ada, 'depot', 'YARD')).status).toBe(200);
    expect((await t.ctx.db.query<{ code: string; retired: boolean }>("select code, retired_at is not null as retired from key_codes where code in ('DEPO', 'YARD') order by code"))).toEqual([{ code: 'DEPO', retired: true }, { code: 'YARD', retired: false }]);
    // A new space grows it as if it were never used.
    expect((await send(ada, 'POST', '/api/v1/workspaces', { name: 'Depots' })).status).toBe(201);
    expect((await send(ada, 'POST', '/api/v1/workspaces/depots/documents', { yaml: KIND.replace(/Shop work/g, 'Depot work') })).status).toBe(201);
    expect((await put(t.ctx, ada.principal, { kind: 'depots/depot-work', title: 'Count the crates' }, 'd1')).key).toBe('DEPO-1');
    // Shop gives SHOP up, and SHOP-1 and SHOP-2 still open its items.
    expect((await rename(ada, 'shop', 'STORE')).status).toBe(200);
    // Depots takes SHOP only with release: the two old keys end, and SHOP-1 opens Depots' item.
    const refused = await rename(ada, 'depots', 'SHOP');
    expect([refused.status, refused.body['details']]).toEqual([409, { code: 'SHOP', ends: 2 }]);
    const taken = await send(ada, 'PUT', '/api/v1/workspaces/depots/code', { code: 'SHOP', release: true });
    expect(taken.body).toMatchObject({ slug: 'depots', code: 'SHOP', from: 'DEPO', changed: true, ended: 2 });
    expect((await findItem(t.ctx, ada.principal, 'SHOP-1')).item.title).toBe('Count the crates');
    expect((await findItem(t.ctx, ada.principal, 'STORE-1')).item.title).toBe('Stock the shelves');
    await expect(findItem(t.ctx, ada.principal, 'SHOP-2')).rejects.toThrow();
    // DEPO-1 still opens the crates, under the code they carry now.
    expect((await findItem(t.ctx, ada.principal, 'DEPO-1')).item.key).toBe('SHOP-1');
    expect((await t.ctx.db.query<{ details: unknown }>("select details from audit where what = 'workspace.code' order by at")).map((r) => r.details)).toEqual([{ from: 'DEPO', to: 'YARD' }, { from: 'SHOP', to: 'STORE' }, { from: 'DEPO', to: 'SHOP', ended: 2 }]);
  });

  test('the code names no place: a read of it is refused with the kinds that hold the work and the query across them', async () => {
    const { t, ada, bob } = await seeded();
    const refusal = 'SHOP is the key code of the space shop, not a place: its work is in shop/work/shop-work; vantage_outline "?workspace: shop state: open" names its open items across them (guide#keys-a-spaces-code)';
    const mine = await agent(t, ada.headers);
    const refused = (run: Promise<string>): Promise<string> => run.then(() => 'answered', (e: Error) => e.message);
    expect(await refused(mine.call('vantage_find', { query: 'stock', in: 'SHOP' }))).toContain(refusal);
    expect(await refused(mine.call('vantage_outline', { address: 'SHOP#blocked' }))).toContain(refusal);
    expect(await mine.call('vantage_outline', { address: '?workspace: shop state: open' })).toContain('SHOP-2');
    // Someone who cannot open the space learns nothing of it, and a code nobody holds is no registry.
    expect(await refused((await agent(t, bob.headers)).call('vantage_outline', { address: 'SHOP' }))).toContain('registry SHOP not found');
    expect(await refused(mine.call('vantage_outline', { address: 'NOPE' }))).toContain('registry NOPE not found');
  });

  test("a space with a registry grows its registry's prefix plus W for its work", async () => {
    const { t, ada, send } = await seeded();
    expect((await send(ada, 'POST', '/api/v1/workspaces', { name: 'Mill' })).status).toBe(201);
    expect((await send(ada, 'POST', '/api/v1/workspaces/mill/registries', { prefix: 'GRAIN', name: 'Rules' })).status).toBe(201);
    expect((await send(ada, 'POST', '/api/v1/workspaces/mill/documents', { yaml: KIND.replace(/Shop work/g, 'Mill work') })).status).toBe(201);
    expect((await put(t.ctx, ada.principal, { kind: 'mill/mill-work', title: 'Grind the wheat' }, 'm1')).key).toBe('GRAINW-1');
  });

  test('an item becomes another kind of its space and keeps its key', async () => {
    const { t, ada, send, first } = await seeded();
    const plan = 'title: Shop plan\nkind: { name: Shop plan, base: roadmap-item, parts: [shop/shop-work] }\nviews: []\n';
    expect((await send(ada, 'POST', '/api/v1/workspaces/shop/documents', { yaml: plan })).status).toBe(201);
    const hub = await agent(t, ada.headers);
    const said = await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: first, kind: 'shop/work/shop-plan' }] } });
    expect(said).toContain('is now Shop plan (shop/work/shop-plan), in planned; its key stands');
    const f = await findItem(t.ctx, ada.principal, 'SHOP-1');
    expect([f.item.key, f.kind.address, f.item.state]).toEqual(['SHOP-1', 'shop/shop-plan', 'planned']);
    expect(await hub.call('vantage_read', { addresses: ['SHOP-1#history'] })).toContain('became another kind of work');
    // The next item of either kind takes the next number of the space.
    expect((await put(t.ctx, ada.principal, { kind: 'shop/shop-plan', title: 'Open the shop' }, 'k1')).key).toBe('SHOP-3');
    // Other fields in the same change are refused.
    const write = (body: unknown) => t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect((await write({ item: 'SHOP-2', kind: 'shop/shop-plan', title: 'New' })).status).toBe(400);
  });

  test('an item moved to another space loses no history, link, or old key, and goes only where its mover writes and its level holds', async () => {
    const { t, ada, bob, send, first } = await seeded();
    const doc = async (space: string, yaml: string) => expect((await send(ada, 'POST', `/api/v1/workspaces/${space}/documents`, { yaml })).status).toBe(201);
    expect((await send(ada, 'POST', '/api/v1/workspaces', { name: 'Depot' })).status).toBe(201);
    await doc('depot', KIND.replace(/Shop work/g, 'Depot work'));
    await doc('shop', 'title: Shop plan\nkind: { name: Shop plan, base: roadmap-item, parts: [shop/shop-work, depot/depot-work], labels: [{ name: owes, type: text }] }\nviews: []\n');
    await t.ctx.db.query("insert into scopes (org_id, id, name, kind, facets, profile, origin) select org_id, 'program:' || slug, name, 'program', '{}', '{}', 'hub' from workspaces where slug in ('shop', 'depot')");
    await t.ctx.db.query("update workspaces set scope = 'program:' || slug where slug in ('shop', 'depot')");
    const plan = (await put(t.ctx, ada.principal, { kind: 'shop/shop-plan', title: 'Open the shop' }, 'm1')).key;
    await put(t.ctx, ada.principal, { item: first, parent: plan }, 'm2');
    const hub = await agent(t, ada.headers);
    const act = (action: unknown) => hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [action] } });
    await act({ item: first, note: 'The shelves came on Monday' });
    expect(await act({ item: first, kind: 'depot/work/depot-work' })).toMatch(/moved to depot\/work\/depot-work as \[?DEPO-1/);
    const f = await findItem(t.ctx, ada.principal, first);
    expect([f.item.key, f.kind.address, f.item.notes, f.item.links.filter((l) => l.rel === 'part-of').length]).toEqual(['DEPO-1', 'depot/depot-work', 1, 1]);
    expect(await hub.call('vantage_read', { addresses: ['DEPO-1#history'] })).toContain('moved to another space');
    // A label the new type lacks comes off by name; a part in the space it left keeps it from a type that takes no such part.
    await doc('depot', 'title: Depot plan\nkind: { name: Depot plan, base: roadmap-item, parts: [depot/depot-work] }\nviews: []\n');
    await put(t.ctx, ada.principal, { item: plan, labels: { owes: 'Depot', horizon: 'later' } }, 'm3');
    expect(await act({ item: plan, kind: 'depot/work/depot-plan' })).toContain('depot has no place for owes');
    const moved = (await findItem(t.ctx, ada.principal, plan)).item;
    // It serves the scope of the space it is in, not the one it left.
    expect([moved.labels, moved.scope]).toEqual([{ horizon: 'later', type: 'task' }, 'program:depot']);
    // The folded state is the stored one, so the log explains the move.
    const r = await rebuild(t.ctx.db, f.item.id);
    expect(r.folded).toEqual(r.stored);
    // A lower level, and a space the mover does not write, take nothing.
    const write = (who: typeof ada, body: unknown) => t.json('/api/v1/items', { method: 'PUT', headers: { ...who.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    await t.ctx.db.query("update workspaces set level = 'restricted' where slug = 'shop'");
    const down = await write(ada, { item: 'SHOP-2', kind: 'depot/depot-work' });
    expect([down.status, String(down.body['error'])]).toEqual([400, expect.stringContaining('only into a space at its level or higher')]);
    await t.ctx.db.query("update workspaces set level = null where slug = 'shop'");
    await doc('ada', KIND.replace(/Shop work/g, 'Chores'));
    expect((await write(bob, { item: 'SHOP-2', kind: 'ada/chores' })).status).toBeGreaterThanOrEqual(403);
    expect((await findItem(t.ctx, ada.principal, 'SHOP-2')).item.key).toBe('SHOP-2');
  });

  test('a saved query, a link in text, and a search that name an old key still find its item', async () => {
    const { t, ada, rename } = await seeded();
    const hub = await agent(t, ada.headers);
    await hub.call('vantage_write', { writes: [{ address: 'shop/notes', text: 'title: Notes on SHOP-2\nviews:\n  - { id: n, kind: doc, title: Notes, file: pages/notes.md }\n' }, { address: 'shop/notes/pages/notes.md', text: '# Notes\n\nSee SHOP-2 before the doors open.\n' }] });
    expect((await rename(ada, 'shop', 'STORE')).status).toBe(200);
    const p = ada.principal;
    // A query that names the old key reads the item.
    const reach = await reachOf(t.ctx, p);
    const q = await compileQuery(t.ctx, p, reach, 'key: SHOP-2');
    expect((await find(t.ctx, p, { ...q.find, limit: 5 }, reach)).rows.map((r) => r.key)).toEqual(['STORE-2']);
    // The old key in text links to the item, and its hover names the key now and the title.
    const link = (await linksFor(t.ctx, p, ['SHOP-2', 'STORE-2'])).get('SHOP-2');
    expect(link).toMatchObject({ kind: 'item', title: 'STORE-2 Price the stock' });
    expect(link?.url).toContain('/w/shop/work/STORE-2');
    // A search for the key it has now finds the line that names the one it held.
    expect(await hub.call('vantage_find', { query: 'STORE-2', in: 'shop/notes' })).toContain('See SHOP-2 before the doors open.');
    const found = await t.json('/api/v1/search?q=STORE-2', { headers: ada.headers });
    expect((found.body['hits'] as { name: string }[]).map((h) => h.name)).toContain('Notes on SHOP-2');
  });
});
