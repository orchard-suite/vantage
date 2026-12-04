import { describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { resolve } from './resolve.ts';
import { syncParts, type Part } from './things.ts';
import type { Db } from '../db/db.ts';

const YAML = `title: Guide Book
nodes:
  - name: Shoppers
    type: users
  - name: Orders API
    type: api
relations:
  - { from: shoppers, to: orders-api, label: buys, tags: [context] }
views:
  - id: context
    title: Context
    include: { tags: [context] }
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
    beside: context
`;
const PAGE = '## Orders {#orders}\n\nThe [[orders-api]] takes orders.\n';

const RECORD = {
  title: 'Orders go through one API',
  category: 2,
  deciders: ['avery@example.com'],
  decidedOn: '2026-11-01',
  updatedOn: '2026-11-01',
  context: 'Two apps wrote to the orders store.',
  decision: 'Only the Shop API writes orders.',
  consequences: '### Benefits\n\nOne writer.\n\n### Costs\n\nOne more hop.',
  alternatives: [{ option: 'Shared database', rejected: 'Two writers drift.' }],
};

type Card = { id: string; kind: string; address: string; permanent: string; url: string; moved: boolean; aliases: string[] };

async function setUp(): Promise<{ t: TestApp; headers: Record<string, string>; orgId: string; home: string; team: string; doc: { id: string; slug: string } }> {
  const t = await testApp();
  const me = await t.bearer('owner', { admin: true });
  const home = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Platform' }) })).body as { slug: string }).slug;
  const created = await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: YAML, pages: { 'pages/guide.md': PAGE } }) });
  expect(created.status).toBe(201);
  const doc = created.body['document'] as { id: string; slug: string };
  return { t, headers: me.headers, orgId: me.principal.orgId, home, team, doc };
}

describe('every thing keeps one identity (VAN-3045)', () => {
  test('a document, its views, boxes, page, and section each get a permanent id that a save keeps', async () => {
    const { t, headers, orgId, home, doc } = await setUp();
    const card = async (address: string): Promise<Card> => (await t.json(`/api/v1/things?address=${encodeURIComponent(address)}`, { headers })).body as Card;
    const box = await card(`${home}/${doc.slug}#orders-api`);
    expect(box).toMatchObject({ kind: 'box', address: `${home}/${doc.slug}#orders-api`, permanent: `x/${box.id}`, moved: false });
    const page = await card(`${home}/${doc.slug}/pages/guide.md`);
    expect(page.kind).toBe('page');
    const section = await card(`${home}/${doc.slug}/pages/guide.md#orders`);
    expect(section).toMatchObject({ kind: 'section', address: `${home}/${doc.slug}/pages/guide.md#orders` });
    expect((await card(`${home}/${doc.slug}`)).id).toBe(doc.id);

    // Another save keeps every id; a box taken away is gone, and one put back takes its id again.
    let version = (await t.json(`/api/v1/text/read?address=${home}/${doc.slug}`, { headers })).body['version'] as string;
    const save = async (yaml: string) => {
      const r = await t.json(`/api/v1/workspaces/${home}/documents/${doc.slug}`, { method: 'PUT', headers, body: JSON.stringify({ yaml, expectedVersion: version }) });
      version = (r.body['version'] as { id: string }).id;
      return r;
    };
    const without = YAML.replace('  - name: Shoppers\n    type: users\n', '').replace('  - { from: shoppers, to: orders-api, label: buys, tags: [context] }\n', '  - { from: orders-api, to: orders-api, label: loops, tags: [context] }\n');
    const shoppers = await card(`${home}/${doc.slug}#shoppers`);
    expect((await save(without)).status).toBe(200);
    expect((await card(`${home}/${doc.slug}#orders-api`)).id).toBe(box.id);
    expect((await card(`${home}/${doc.slug}/pages/guide.md#orders`)).id).toBe(section.id);
    const gone = await t.json(`/api/v1/x/${shoppers.id}`, { headers });
    expect(gone.status).toBe(410);
    expect(gone.body['error']).toContain('was deleted on');
    expect((await save(YAML)).status).toBe(200);
    expect((await card(`${home}/${doc.slug}#shoppers`)).id).toBe(shoppers.id);
    expect((await resolve(t.ctx.db, orgId, `x/${shoppers.id}`))?.address).toBe(`${home}/${doc.slug}#shoppers`);
    await t.ctx.db.close();
  });

  test('every address a document had resolves after moves, and the permanent link opens it where it is now', async () => {
    const { t, headers, home, team, doc } = await setUp();
    const move = (body: Record<string, unknown>) => t.json(`/api/v1/documents/${doc.id}/move`, { method: 'POST', headers, body: JSON.stringify(body) });
    expect((await move({ slug: 'atlas' })).status).toBe(200);
    expect((await move({ workspace: team, slug: 'storefront' })).status).toBe(200);
    for (const old of [`${home}/${doc.slug}`, `${home}/atlas`]) {
      const c = (await t.json(`/api/v1/things?address=${encodeURIComponent(old)}`, { headers })).body as Card;
      expect(c).toMatchObject({ id: doc.id, address: `${team}/storefront`, moved: true });
      expect(c.aliases).toEqual([`${home}/${doc.slug}`, `${home}/atlas`]);
    }
    // A box named by the document's oldest address finds the box where it is now.
    const box = (await t.json(`/api/v1/things?address=${encodeURIComponent(`${home}/${doc.slug}#orders-api`)}`, { headers })).body as Card;
    expect(box).toMatchObject({ kind: 'box', address: `${team}/storefront#orders-api`, moved: true });
    const opened = await t.app.request(`/x/${doc.id}`, { headers });
    expect(opened.status).toBe(302);
    expect(opened.headers.get('location')).toBe(`/w/${team}/storefront`);
    expect((await t.app.request(`/x/${box.id}`, { headers })).headers.get('location')).toBe(`/w/${team}/storefront#orders-api`);

    // A tool that reads the old address reads the document, and its answer names where it is now.
    const read = await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${home}/atlas`)}`, { headers });
    expect(read.status).toBe(200);
    expect(read.body['address']).toBe(`${team}/storefront`);
    const permanent = await t.json(`/api/v1/text/read?address=${encodeURIComponent(`x/${doc.id}`)}`, { headers });
    expect(permanent.body['address']).toBe(`${team}/storefront`);

    // An old address stays its own: a new document there takes another slug, and a move there is refused.
    const again = await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml: 'title: Atlas\nnodes:\n  - name: Orders API\n', slug: 'atlas' }) });
    expect((again.body['document'] as { slug: string }).slug).toBe('atlas-2');
    await t.ctx.db.close();
  });

  test('a reader who may not open a thing is told it exists and who grants access; restricted, archived, and unknown things answer not found', async () => {
    const { t, headers, team, doc, home } = await setUp();
    await t.json(`/api/v1/documents/${doc.id}/move`, { method: 'POST', headers, body: JSON.stringify({ workspace: team }) });
    const stranger = await t.bearer('stranger');
    const closed = await t.json(`/api/v1/x/${doc.id}`, { headers: stranger.headers });
    expect(closed.status).toBe(403);
    expect(closed.body['error']).toContain('exists in Platform');
    expect(closed.body['error']).toContain('owner@example.com');
    const old = await t.json(`/api/v1/things?address=${encodeURIComponent(`${home}/${doc.slug}`)}`, { headers: stranger.headers });
    expect(old.status).toBe(403);
    const text = await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${team}/${doc.slug}`)}`, { headers: stranger.headers });
    expect(text.status).toBe(403);
    expect(text.body['error']).toContain('ask owner@example.com');

    await t.ctx.db.query("update workspaces set level = 'restricted' where slug = $1", [team]);
    expect((await t.json(`/api/v1/x/${doc.id}`, { headers: stranger.headers })).status).toBe(404);
    await t.ctx.db.query('update workspaces set level = null, disabled_at = now() where slug = $1', [team]);
    expect((await t.json(`/api/v1/x/${doc.id}`, { headers: stranger.headers })).status).toBe(404);
    expect((await t.json(`/api/v1/x/${doc.id}`, { headers })).status).toBe(404);
    expect((await t.json('/api/v1/x/nosuchthingatall', { headers })).status).toBe(404);
    await t.ctx.db.close();
  });

  test('a record keeps its id and every number it held, and the number stays taken', async () => {
    const { t, headers, home } = await setUp();
    const reg = await t.json(`/api/v1/workspaces/${home}/registries`, { method: 'POST', headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop' }) });
    expect(reg.status).toBe(201);
    const made = await t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers, body: JSON.stringify(RECORD) });
    expect(made.status).toBe(201);
    const ref = 'SHOP-2001';
    const moved = await t.json(`/api/v1/decisions/${ref}/move`, { method: 'POST', headers, body: JSON.stringify({ category: 3 }) });
    expect(moved.status).toBe(200);
    const to = (moved.body as { to: string }).to;
    const c = (await t.json(`/api/v1/things?address=${ref}`, { headers })).body as Card;
    expect(c).toMatchObject({ kind: 'record', address: to, moved: true, aliases: [ref] });
    const taken = await t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers, body: JSON.stringify({ ...RECORD, category: undefined, title: 'Another', number: Number(ref.slice(-4)) }) });
    expect(taken.status).toBe(400);
    await t.ctx.db.close();
  });
});

describe('a save keeps its parts in a fixed number of statements', () => {
  test('a document of thirty pages costs the same statements as one of three, and keeps every id', async () => {
    const { t, doc } = await setUp();
    const row = (await t.ctx.db.query<{ id: string; org_id: string; workspace_id: string; head_version_id: string }>('select id, org_id, workspace_id, head_version_id from documents where id = $1', [doc.id]))[0]!;
    const parts = (pages: number, word: string): Part[] =>
      Array.from({ length: pages }, (_, i): Part[] => [
        { kind: 'page', name: `pages/p${i}.md` },
        { kind: 'section', name: `${word}-a`, in: { page: `pages/p${i}.md` } },
        { kind: 'section', name: `${word}-b`, in: { page: `pages/p${i}.md` } },
      ]).flat();
    const statements = async (p: Part[]): Promise<number> => {
      let n = 0;
      await t.ctx.db.transaction(async (tx) => {
        const counted: Db = { ...tx, query: (text, params) => (n++, tx.query(text, params)) };
        await syncParts(counted, row, row.head_version_id, p);
      });
      return n;
    };
    expect(await statements(parts(30, 'new'))).toBe(await statements(parts(3, 'old')));
    const ids = async () => (await t.ctx.db.query<{ id: string; name: string }>('select id, name from things where org_id = $1 and kind = $2 and deleted_at is null order by name', [row.org_id, 'section'])).map((r) => `${r.name}:${r.id}`);
    await statements(parts(30, 'same'));
    const first = await ids();
    expect(await statements(parts(30, 'same'))).toBeLessThan(5);
    expect(await ids()).toEqual(first);
  });
});
