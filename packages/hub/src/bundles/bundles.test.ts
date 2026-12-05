/** Bundles share chosen knowledge outside their workspaces, read live, under the guard (VAN-3049). */
import { describe, expect, test } from 'bun:test';
import { unzipSync } from 'fflate';
import { agent } from '../mcp/testing.ts';
import { testApp } from '../testing.ts';
import { listDocuments } from '../documents/repo.ts';
import { bundleReader, documentHidden, readerNarrowing } from '../access/narrowing.ts';
import { presentIn } from '../indexing/feed.ts';
import { runBundleNotices } from './notify.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { ViewOf } from '../web/views.ts';

const YAML = `title: Guide Book
nodes:
  - name: Shoppers
    type: users
views:
  - id: context
    title: Context
    include: { tags: [context] }
  - id: guide
    kind: doc
    title: Guide
    file: pages/guide.md
  - id: plans
    kind: doc
    title: Plans
    file: pages/plans.md
`;
const GUIDE = '# Guide\n\nShoppers buy here.\n\n## Prices {#prices}\n\nThe margin is forty percent.\n\n## Returns {#returns}\n\nThirty days.\n';
const PLANS = '# Plans\n\nWe open a second store.\n';
const OTHER = 'title: Ledger\nnodes:\n  - name: Books\n    type: database\nviews: []\n';
const KIND = 'title: SW work\nkind: { prefix: SW, name: SW work, base: work-item }\nviews: []\n';

/** Ada authors the shop; Bo views it; Cy and Dee are outside it. */
async function shop() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bo = await t.bearer('bo');
  const cy = await t.bearer('cy');
  const dee = await t.bearer('dee');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'viewer' }] }) })).status).toBe(200);
  const made = await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: YAML, pages: { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS } }) });
  const other = await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: OTHER }) });
  const doc = `shop/${(made.body['document'] as { slug: string }).slug}`;
  const ledger = `shop/${(other.body['document'] as { slug: string }).slug}`;
  return { t, ada, bo, cy, dee, a: await agent(t, ada.headers), b: await agent(t, bo.headers), c: await agent(t, cy.headers), d: await agent(t, dee.headers), doc, ledger };
}

describe('a bundle shares chosen things', () => {
  test('its reader reads a member live and nothing else in the workspace, and loses it at once', async () => {
    const { a, c, doc, ledger } = await shop();
    expect(await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Guides', summary: 'How the shop sells', audience: ['cy@example.com'], members: [{ address: doc }] })).toContain('made');

    expect(await c.call('vantage_read', { addresses: [doc] })).toContain('Guide Book');
    expect(await c.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] })).toContain('forty percent');
    expect((await c.attempt('vantage_read', { addresses: [ledger] })).text).toMatch(/no document|not found|may not/i);
    expect(await c.call('vantage_outline', {})).toContain('guides  Guides  How the shop sells');

    // A change at the source reads at once: no copy to go stale.
    await a.call('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'forty percent', new: 'fifty percent' }] });
    expect(await c.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] })).toContain('fifty percent');

    await a.call('vantage_bundle', { act: 'save', bundle: 'guides', audience: [] });
    expect((await c.attempt('vantage_read', { addresses: [doc] })).text).toMatch(/cannot open/);
  });

  test('a folder member shares what is in it, and nothing at the top of the workspace', async () => {
    const { t, ada, a, c, doc, ledger } = await shop();
    const folder = (await t.json('/api/v1/workspaces/shop/folders', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Guides' }) })).body['id'] as string;
    const docId = (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [doc.split('/')[1]]))[0]!.id;
    expect((await t.json(`/api/v1/documents/${docId}/folder`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ folderId: folder }) })).status).toBe(200);
    await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Guides', audience: ['cy@example.com'], members: [{ address: 'shop', folder: 'Guides' }] });

    expect(await c.call('vantage_read', { addresses: [doc] })).toContain('Guide Book');
    expect(await c.call('vantage_bundle', { act: 'join', bundle: 'guides' })).toContain('joined');
    expect(await c.call('vantage_find', { query: 'Shoppers' })).toContain('guide-book');
    const cyId = (await t.ctx.db.query<{ id: string }>("select id from users where email = 'cy@example.com'"))[0]!.id;
    const wsId = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    expect((await listDocuments(t.ctx.db, wsId, { userId: cyId, teamIds: [] })).map((d) => d.slug)).toEqual(['guide-book']);
    expect((await c.attempt('vantage_read', { addresses: [ledger] })).text).toMatch(/no document|not found|may not/i);
  });

  test('a workspace in a bundle keeps every document in the index', async () => {
    const { t, a, doc } = await shop();
    await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Guides', audience: ['cy@example.com'], members: [{ address: doc }] });
    const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    const all = (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1', [ws])).map((r) => r.id);
    const indexed = (await presentIn(t.ctx, ws)).filter((x) => x.thing === 'document').map((x) => x.id);
    expect(indexed.sort()).toEqual(all.sort());
  });

  test('only an author of a member workspace adds it, and only a steward changes a bundle', async () => {
    const { a, b, c, doc } = await shop();
    expect((await b.attempt('vantage_bundle', { act: 'save', bundle: 'mine', name: 'Mine', members: [{ address: doc }] })).text).toMatch(/author|forbidden|may not/i);
    await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Guides', audience: ['org'] });
    expect((await c.attempt('vantage_bundle', { act: 'add', bundle: 'guides', members: [{ address: doc }] })).text).toMatch(/steward/);
    await a.call('vantage_bundle', { act: 'save', bundle: 'outer', name: 'Outer' });
    await a.call('vantage_bundle', { act: 'add', bundle: 'outer', members: [{ bundle: 'guides' }] });
    expect((await a.attempt('vantage_bundle', { act: 'add', bundle: 'guides', members: [{ bundle: 'outer' }] })).text).toMatch(/cannot hold itself/);
  });

  test('a page member shares that page alone, and a sensitive section shows as withheld', async () => {
    const { a, c, doc } = await shop();
    await a.call('vantage_bundle', { act: 'save', bundle: 'guide', name: 'Guide', audience: ['cy@example.com'], members: [{ address: `${doc}/pages/guide.md` }] });
    await a.call('vantage_access', { act: 'mark', address: `${doc}/pages/guide.md#prices` });

    const page = await c.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] });
    expect(page).toContain('Thirty days');
    expect(page).toContain('withheld');
    expect(page).not.toContain('forty percent');
    expect((await c.attempt('vantage_read', { addresses: [`${doc}/pages/plans.md`] })).text).toMatch(/no page/);
    expect(await c.call('vantage_read', { addresses: [doc] })).not.toContain('plans.md');
  });

  test("a site's reader holds that bundle alone, even where the organization reads the workspace", async () => {
    const { t, a, doc, ledger } = await shop();
    // The whole organization reads the shop; the public is not in it.
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) select 'g-org', w.org_id, w.id, 'viewer', 'org', w.org_id from workspaces w where w.slug = 'shop'");
    await a.call('vantage_bundle', { act: 'save', bundle: 'guide', name: 'Guide', audience: ['public'], members: [{ address: `${doc}/pages/guide.md` }] });
    await a.call('vantage_access', { act: 'mark', address: `${doc}/pages/guide.md#prices` });
    const bundle = (await t.ctx.db.query<{ id: string }>("select id from bundles where slug = 'guide'"))[0]!.id;
    const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id;
    const reader = bundleReader(bundle);

    expect((await listDocuments(t.ctx.db, ws, reader)).map((d) => `shop/${d.slug}`)).toEqual([doc]);
    const ledgerRow = (await t.ctx.db.query<{ id: string }>('select id from documents where slug = $1', [ledger.split('/')[1]]))[0]!;
    expect(await documentHidden(t.ctx.db, reader, ledgerRow.id)).toBe(true);
    const guide = (await listDocuments(t.ctx.db, ws, reader))[0]!;
    const n = await readerNarrowing(t.ctx.db, reader, guide);
    expect([...(n?.pages ?? [])]).toEqual(['pages/plans.md']);
    expect([...(n?.withheld.get('pages/guide.md') ?? [])]).toEqual(['prices']);
  });

  test('an edition freezes what it holds, and the archive carries it as its reader reads it', async () => {
    const { t, a, cy, doc } = await shop();
    await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Guides', audience: ['cy@example.com'], members: [{ address: doc }] });
    expect(await a.call('vantage_bundle', { act: 'edition', bundle: 'guides', note: 'for the audit' })).toContain('edition 1');
    await a.call('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'forty percent', new: 'fifty percent' }] });

    const text = async (path: string): Promise<string> => {
      const res = await t.app.request(path, { headers: cy.headers });
      expect(res.status).toBe(200);
      const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
      return Object.entries(files).map(([name, bytes]) => `${name}\n${new TextDecoder().decode(bytes)}`).join('\n');
    };
    const frozen = await text('/api/v1/bundles/guides/archive?edition=1');
    expect(frozen).toContain('forty percent');
    expect(frozen).toContain('"edition": 1');
    expect(await text('/api/v1/bundles/guides/archive')).toContain('fifty percent');
    expect((await t.app.request('/api/v1/bundles/guides/archive', { headers: (await t.bearer('eve')).headers })).status).toBe(404);
  });
});

describe('the Library', () => {
  test('lists bundles; a person asks, a steward hears, a joined reader finds members, and a follower hears changes', async () => {
    const { t, a, c, d, doc } = await shop();
    await a.call('vantage_bundle', { act: 'save', bundle: 'guides', name: 'Guides', description: 'How we sell', audience: ['cy@example.com'], members: [{ address: doc }] });
    await a.call('vantage_bundle', { act: 'save', bundle: 'open', name: 'Open', audience: ['org'] });

    const listed = await d.call('vantage_bundle', { act: 'list' });
    expect(listed).toContain('Open');
    expect(listed).not.toContain('Guides');

    expect(await d.call('vantage_bundle', { act: 'join', bundle: 'open' })).toContain('joined');

    expect(await c.call('vantage_bundle', { act: 'join', bundle: 'guides' })).toContain('joined');
    expect(await c.call('vantage_find', { query: 'Shoppers' })).toContain('guide-book');

    await a.call('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'Thirty days', new: 'Sixty days' }] });
    const docId = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = $1", [doc.split('/')[1]]))[0]!.id;
    await runBundleNotices(t.ctx, { payload: { documentId: docId } });
    const told = await t.ctx.db.query<{ kind: string; title: string }>("select n.kind, n.title from notifications n join users u on u.id = n.user_id where u.email = 'cy@example.com'");
    expect(told.some((n) => n.kind === 'bundle' && n.title.includes('changed'))).toBe(true);

    const cyHeaders = (await t.bearer('cy')).headers;
    const page = await t.app.request('/bundles/guides', { headers: cyHeaders });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Guide Book');
    const library = (await (await t.app.request('/library', { headers: { ...cyHeaders, [PAGE_HEADER]: '1' } })).json()) as { view: ViewOf<'library'> };
    expect(library.view.bundles.map((b) => b.slug)).toContain('guides');
    expect(await (await t.app.request('/search?q=sell', { headers: cyHeaders })).text()).toContain('/bundles/guides');
    expect((await t.app.request('/bundles/guides', { headers: (await t.bearer('eve')).headers })).status).toBe(404);
  });

  test('a listed bundle is browsed by all and read by its audience; asking tells the stewards', async () => {
    const { t, a, d } = await shop();
    await a.call('vantage_bundle', { act: 'save', bundle: 'quiet', name: 'Quiet', audience: ['bo@example.com'] });
    expect((await d.attempt('vantage_bundle', { act: 'ask', bundle: 'quiet' })).text).toMatch(/not found|no bundle/i);
    expect(await d.call('vantage_bundle', { act: 'list' })).not.toContain('Quiet');

    await a.call('vantage_bundle', { act: 'save', bundle: 'quiet', listed: true });
    const listed = await d.call('vantage_bundle', { act: 'list' });
    expect(listed).toContain('Quiet');
    expect(listed).toContain('ask its stewards');
    expect(await d.call('vantage_bundle', { act: 'show', bundle: 'quiet' })).toContain('ask its stewards to join');
    expect(await d.call('vantage_bundle', { act: 'join', bundle: 'quiet', note: 'for the audit' })).toContain('asked');
    const told = await t.ctx.db.query<{ kind: string; body: string }>("select n.kind, n.body from notifications n join users u on u.id = n.user_id where u.email = 'ada@example.com'");
    expect(told.some((n) => n.kind === 'bundle-ask' && n.body.includes('for the audit'))).toBe(true);
    expect(await a.call('vantage_bundle', { act: 'show', bundle: 'quiet' })).toContain('dee@example.com: for the audit');
  });
});

describe('a query member shares items', () => {
  test('its reader reads a matching item read only, and nothing else of the kind', async () => {
    const { t, ada, a, c } = await shop();
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
    await a.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Cache the prices\nlabels: { size: medium }\n---\n\nDone when prices answer from the cache.\n' }] });
    await a.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: Private plan\n---\n\nKept inside.\n' }] });
    expect((await a.attempt('vantage_bundle', { act: 'save', bundle: 'work', name: 'Work', members: [{ query: 'state: planned' }] })).text).toMatch(/names its kinds/);
    await a.call('vantage_bundle', { act: 'save', bundle: 'work', name: 'Work', audience: ['cy@example.com'], members: [{ query: 'kind: SW label: size=medium' }] });

    const shown = await c.call('vantage_bundle', { act: 'show', bundle: 'work' });
    expect(shown).toContain('Cache the prices');
    expect(shown).not.toContain('Private plan');
    expect(await c.call('vantage_read', { addresses: ['SW-1'] })).toContain('Cache the prices');
    expect((await c.attempt('vantage_read', { addresses: ['SW-2'] })).text).toMatch(/no item/);
    expect((await c.attempt('vantage_item', { actions: [{ item: 'SW-1', note: 'hello' }] })).text).toMatch(/through a bundle/);
  });
});
