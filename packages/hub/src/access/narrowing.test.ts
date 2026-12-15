/** Access narrows inside a workspace, and a guard holds what a save adds that looks sensitive (VAN-2012). */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';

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

describe('a restriction keeps a thing to its readers', () => {
  test('a restricted document leaves no trace for anyone else: list, read, find, outline, and export', async () => {
    const { t, bo, a, b, doc } = await shop();
    await a.call('vantage_access', { act: 'restrict', address: doc, readers: ['ada@example.com'] });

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

    await a.call('vantage_access', { act: 'open', address: doc });
    expect(await b.call('vantage_read', { addresses: [doc] })).toContain('Guide Book');
  });

  test('a restricted page is gone with the view that shows it, and its document text holds', async () => {
    const { a, b, doc } = await shop();
    await a.call('vantage_access', { act: 'restrict', address: `${doc}/pages/plans.md`, readers: ['ada@example.com'] });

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

  test('a restricted section is cut from its page, heading and all, and the page holds against a narrowed writer', async () => {
    const { a, b, doc } = await shop();
    await a.call('vantage_access', { act: 'restrict', address: `${doc}/pages/guide.md#prices`, readers: ['ada@example.com'] });

    const page = await b.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] });
    expect(page).toContain('Returns');
    expect(page).not.toContain('Prices');
    expect(page).not.toContain('forty');
    expect(await a.call('vantage_read', { addresses: [`${doc}/pages/guide.md`] })).toContain('forty');

    const refused = await b.attempt('vantage_patch', { edits: [{ address: `${doc}/pages/guide.md`, old: 'Thirty days.', new: 'Sixty days.' }] });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/sections restricted/);
  });

  test('a thing kept from a writer cannot be narrowed or marked by them, and a setter always reads what they restrict', async () => {
    const { a, b, doc } = await shop();
    await a.call('vantage_access', { act: 'restrict', address: doc, readers: ['ada@example.com'] });
    expect((await b.attempt('vantage_access', { act: 'restrict', address: doc, readers: ['bo@example.com'] })).text).toMatch(/not found/);
    expect((await b.attempt('vantage_access', { act: 'mark', address: doc })).text).toMatch(/not found/);

    await a.call('vantage_access', { act: 'open', address: doc });
    await b.call('vantage_access', { act: 'restrict', address: `${doc}/pages/plans.md`, readers: ['ada@example.com'] });
    expect(await b.call('vantage_read', { addresses: [`${doc}/pages/plans.md`] })).toContain('second store');
    const shown = await a.call('vantage_access', { act: 'show', address: 'shop' });
    expect(shown).toContain(`restricted: ${doc.split('/')[1]}/pages/plans.md (2 readers)`);
  });
});

describe('the viewer and search read what the reader may', () => {
  test('a reader with a section kept from them gets a bundle drawn without it; the shared search text never holds it', async () => {
    const { t, ada, bo, a, doc } = await shop();
    await a.call('vantage_access', { act: 'restrict', address: `${doc}/pages/guide.md#prices`, readers: ['ada@example.com'] });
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
