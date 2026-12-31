/** What a narrowing left where it stands keeps from everyone else (VAN-2012); nothing sets one now (VAN-2033); and a guard holds what a save adds that looks sensitive. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { namedReaders, refreshAfter, resolveTarget } from './narrowing.ts';

/** A narrowing as the hub kept one before VAN-2033: the read path still honours what the retirement leaves where it stands. */
async function narrow(ctx: AppContext, p: Principal, address: string, readers: readonly string[]): Promise<void> {
  const t = await resolveTarget(ctx, p, { address });
  const named = await namedReaders(ctx.db, p.orgId, readers);
  await ctx.db.transaction(async (tx) => {
    await tx.query('insert into restrictions (org_id, workspace_id, target_kind, target_id, readers, set_by) values ($1, $2, $3, $4, $5, $6)', [p.orgId, t.workspace.id, t.kind, t.id, JSON.stringify(named), p.userId]);
    await refreshAfter(tx, p.orgId, t);
  });
}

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
  - id: plans
    kind: doc
    title: Plans
    file: pages/plans.md
`;

const GUIDE = '# Guide\n\nShoppers buy here.\n\n## Prices {#prices}\n\nThe margin is forty percent.\n\n## Returns {#returns}\n\nThirty days.\n';
const PLANS = '# Plans\n\nWe open a second store.\n';

const shopWorld = world(async (t) => {
  const ada = await t.bearer('ada');
  const bo = await t.bearer('bo');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop/members', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bo@example.com', role: 'author' }] }) })).status).toBe(200);
  const made = await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: YAML, pages: { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS } }) });
  expect(made.status).toBe(201);
  const slug = (made.body['document'] as { slug: string }).slug;
  return { ada, bo, doc: `shop/${slug}` };
});

async function shop() {
  const t = await shopWorld();
  const { ada, bo, doc } = t.made;
  return { t, ada, bo, a: await agent(t, ada.headers), b: await agent(t, bo.headers), doc };
}

describe('a narrowing left where it stands keeps a thing to its readers', () => {
  test('a restricted document leaves no trace for anyone else: list, read, find, outline, and export', async () => {
    const { t, ada, bo, a, b, doc } = await shop();
    await narrow(t.ctx, ada.principal, doc, ['ada@example.com']);

    expect(await a.call('vantage_read', { addresses: [doc] })).toContain('Guide Book');
    expect((await b.attempt('vantage_read', { addresses: [doc] })).text).toMatch(/no document/);
    expect(await b.call('vantage_outline', { address: 'shop' })).not.toContain(doc.split('/')[1]);
    expect(await b.call('vantage_find', { query: 'margin', in: 'shop' })).not.toContain('forty');
    const listed = (await t.json('/api/v1/workspaces/shop/documents', { headers: bo.headers })).body['documents'] as unknown[];
    expect(listed).toHaveLength(0);
    expect((await t.json(`/api/v1/workspaces/${doc}/pages?path=pages/guide.md`, { headers: bo.headers })).status).toBe(404);
    const whole = await t.json('/api/v1/workspaces/shop/export', { headers: bo.headers });
    expect(whole.status).toBe(403);
    expect(JSON.stringify(whole.body)).toContain('restricted from you');
    // One document's export answers as it does for a document that is not there.
    const one = await t.app.request(`/api/v1/workspaces/shop/export?document=${doc.split('/')[1]}`, { headers: bo.headers });
    const none = await t.app.request('/api/v1/workspaces/shop/export?document=nothing-here', { headers: bo.headers });
    expect((await one.arrayBuffer()).byteLength).toBe((await none.arrayBuffer()).byteLength);

    await t.ctx.db.query('delete from restrictions');
    expect(await b.call('vantage_read', { addresses: [doc] })).toContain('Guide Book');
  });

  test('a restricted page is gone with the view that shows it, and its document text holds', async () => {
    const { t, ada, a, b, doc } = await shop();
    await narrow(t.ctx, ada.principal, `${doc}/pages/plans.md`, ['ada@example.com']);

    const yaml = await b.call('vantage_read', { addresses: [doc] });
    expect(yaml).toContain('id: guide');
    expect(yaml).not.toContain('plans');
    expect((await b.attempt('vantage_read', { addresses: [`${doc}/pages/plans.md`] })).text).toMatch(/no page/);
    expect(await b.call('vantage_find', { query: 'second store', in: doc })).not.toContain('second store');
    expect(await a.call('vantage_read', { addresses: [`${doc}/pages/plans.md`] })).toContain('second store');

    // A writer who reads it narrowed cannot save that reading over the whole.
    const refused = await b.attempt('vantage_write', { writes: [{ address: doc, text: yaml.replace(/^[\s\S]*?\ntitle:/, 'title:').replace('title: Guide Book', 'title: Guide') }] });
    expect(refused.isError).toBe(true);
    expect(await a.call('vantage_read', { addresses: [`${doc}/pages/plans.md`] })).toContain('second store');
  });

  test('a page or a section of a guide restricted from a reader shows in the guide', async () => {
    const { t, ada, bo } = await shop();
    const yaml = 'title: Shop guide\nguide:\n  parts:\n    - { name: All, pages: [guide, plans] }\nviews:\n  - { id: guide, kind: doc, title: Guide, file: pages/guide.md }\n  - { id: plans, kind: doc, title: Plans, file: pages/plans.md }\n';
    expect((await t.json('/api/v1/workspaces/shop/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Manual', yaml, pages: { 'pages/guide.md': GUIDE, 'pages/plans.md': PLANS } }) })).status).toBe(201);
    await narrow(t.ctx, ada.principal, 'shop/manual/pages/plans.md', ['ada@example.com']);
    await narrow(t.ctx, ada.principal, 'shop/manual/pages/guide.md#prices', ['ada@example.com']);
    const read = async (page: string, headers: Record<string, string>) => t.json(`/api/v1/help/${page}?guide=shop/manual`, { headers });
    expect((await read('plans', ada.headers)).status).toBe(200);
    expect((await read('plans', bo.headers)).status).toBe(404);
    expect(JSON.stringify((await read('guide', ada.headers)).body)).toContain('Prices');
    expect(JSON.stringify((await read('guide', bo.headers)).body)).toMatch(/^(?!.*(Prices|forty)).*Returns/);
  });

  test('a restricted section is cut from its page, heading and all, and the page holds against a narrowed writer', async () => {
    const { t, ada, bo, a, b, doc } = await shop();
    await narrow(t.ctx, ada.principal, `${doc}/pages/guide.md#prices`, ['ada@example.com']);

    const page = await b.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] });
    expect(page).toContain('Returns');
    expect(page).not.toContain('Prices');
    expect(page).not.toContain('forty');
    expect(await a.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] })).toContain('forty');

    const refused = await b.attempt('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'Thirty days.', new: 'Sixty days.' }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/sections restricted/);
    // The browser's page editor reads and saves a page whole, so it opens for neither act (VAN-3046).
    const { id } = (await t.ctx.db.query<{ id: string }>('select id from documents'))[0]!;
    const shown = await t.json(`/api/v1/documents/${id}/page/guide`, { headers: bo.headers });
    expect(shown.status).toBe(403);
    expect(JSON.stringify(shown.body)).not.toContain('forty');
    expect((await t.json(`/api/v1/documents/${id}/page/guide`, { method: 'PUT', headers: bo.headers, body: JSON.stringify({ markdown: 'Mine.', base: 'x' }) })).status).toBe(403);
  });

  test('nothing narrows a thing now: restrict and open name areas, and a thing kept from a writer cannot be marked by them', async () => {
    const { t, ada, a, b, doc } = await shop();
    for (const act of ['restrict', 'open']) {
      const refused = await a.attempt('vantage_access', { act, address: doc, readers: ['ada@example.com'] });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('vantage_workspaces action area');
    }
    expect(await t.ctx.db.query('select 1 as x from restrictions')).toEqual([]);
    await narrow(t.ctx, ada.principal, doc, ['ada@example.com']);
    expect((await b.attempt('vantage_access', { act: 'mark', address: doc })).text).toMatch(/not found/);
    expect(await a.call('vantage_access', { act: 'show', address: 'shop' })).toContain(`restricted: ${doc.split('/')[1]} (1 readers)`);
  });
});

describe('the viewer and search read what the reader may', () => {
  test('a reader with a section kept from them gets a bundle drawn without it; the shared search text never holds it', async () => {
    const { t, ada, bo, doc } = await shop();
    await narrow(t.ctx, ada.principal, `${doc}/pages/guide.md#prices`, ['ada@example.com']);
    await createWorker(t.ctx).drain();
    const bundle = async (headers: Record<string, string>): Promise<string> => {
      const res = await t.app.request(`/w/${doc}/api/bundle`, { headers });
      expect(res.status).toBe(200);
      return res.text();
    };
    const whole = await bundle(ada.headers);
    expect(whole).not.toContain('"pending":true');
    const narrowed = await bundle(bo.headers);
    expect(narrowed).toContain('Thirty days');
    expect(narrowed).not.toContain('forty percent');
    expect(narrowed).not.toContain('Prices');
    expect(narrowed).toContain('"version"');

    const searched = await t.ctx.db.query<{ hit: boolean }>("select search @@ plainto_tsquery('english', 'margin forty') as hit from documents where slug = $1", [doc.split('/')[1]]);
    expect(searched[0]!.hit).toBe(false);
  });
});

describe('the guard holds what a save adds that looks sensitive', () => {
  test('a matching line holds its version, the steward reads what matched, a pass clears it, and a save with no match is not held', async () => {
    const { a, doc } = await shop();
    expect((await a.attempt('vantage_access', { act: 'patterns', address: 'shop', patterns: ['@nothing'] })).text).toMatch(/not a shape/);
    await a.call('vantage_access', { act: 'patterns', address: 'shop', patterns: ['@ip', 'project falcon'] });

    await a.call('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'Thirty days.', new: 'Thirty days. Call 10.0.0.12 for Project Falcon.' }] });
    const shown = await a.call('vantage_access', { act: 'show', address: 'shop' });
    expect(shown).toContain('held (1)');
    expect(shown).toContain('pages/guide.md:');
    expect(shown).toContain('matches @ip');
    const version = /version (\S+), held/.exec(shown)![1]!;

    await a.call('vantage_access', { act: 'pass', address: doc, version });
    expect(await a.call('vantage_access', { act: 'show', address: 'shop' })).not.toContain('held (');

    // A save that adds nothing that matches is not held, and marks are listed.
    await a.call('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'Thirty days. Call 10.0.0.12 for Project Falcon.', new: 'Sixty days.' }] });
    await a.call('vantage_access', { act: 'mark', address: `${doc}/pages/guide.md#prices` });
    const marked = await a.call('vantage_access', { act: 'show', address: 'shop' });
    expect(marked).not.toContain('held (');
    expect(marked).toContain(`sensitive: ${doc.split('/')[1]}/pages/guide.md#prices`);
  });
});
