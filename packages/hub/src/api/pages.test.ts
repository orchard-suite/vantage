import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';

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

/** An author's personal space with the Guide Book saved once, its guide page attached. */
const book = world(async (t) => {
  const { headers } = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const created = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers, body: JSON.stringify({ yaml: YAML, pages: { 'pages/guide.md': PAGE } }) });
  expect(created.status).toBe(201);
  return { headers, ws, v1: (created.body['version'] as { id: string }).id };
});

async function hub() {
  const t = await book();
  const { headers, ws, v1 } = t.made;
  const post = (path: string, body: unknown, method = 'POST') => t.json(`/api/v1/workspaces/${ws}${path}`, { method, headers, body: JSON.stringify(body) });
  const read = (path = 'pages/guide.md') => t.app.request(`/api/v1/workspaces/${ws}/documents/guide-book/pages?path=${path}`, { headers });
  return { t, headers, ws, v1, post, read };
}

describe('pages over the API', () => {
  test('a document is checked whole, a save refuses errors, and pages are read and written alone', async () => {
    const { t, headers, ws, v1, post, read } = await hub();
    const bad = { yaml: YAML.replace('Guide Book', 'Bad Book'), pages: { 'pages/guide.md': 'The [[gone]] takes orders.' } };
    const checked = await post('/check', { ...bad, scores: true });
    expect((checked.body['errors'] as { message: string }[]).map((e) => e.message).join(' ')).toContain('box gone');
    const refused = await post('/documents', bad);
    expect(refused.status).toBe(422);
    expect((refused.body['details'] as { errors: unknown[] }).errors).not.toEqual([]);

    expect(((await t.json(`/api/v1/workspaces/${ws}/documents/guide-book/pages`, { headers })).body['pages'] as { path: string }[]).map((p) => p.path)).toEqual(['pages/guide.md']);
    const first = await read();
    expect(await first.text()).toContain('takes orders');
    expect(first.headers.get('x-vantage-version')).toBe(v1);
    expect((await post('/documents/guide-book/pages', { pages: { 'pages/guide.md': 'See [nothing](view:nowhere).' }, expectedVersion: v1 }, 'PUT')).status).toBe(422);
    const wrote = await post('/documents/guide-book/pages', { pages: { 'pages/guide.md': '## Orders {#orders}\n\nThe [[orders-api]] takes orders and refunds.\n' }, expectedVersion: v1 }, 'PUT');
    expect(wrote.body['status']).toBe('saved');
    expect(await (await read()).text()).toContain('refunds');
    expect((await post('/documents/guide-book/pages', { pages: { 'pages/guide.txt': 'x' } }, 'PUT')).status).toBe(400);
    expect((await t.app.request('/api/v1/guide')).status).toBe(401);
  });

  test('a page sent back with the version comment a read put on it is stored without it', async () => {
    const { t, headers, ws, v1, post, read } = await hub();
    const page = '## Orders\n\nThe [[orders-api]] takes orders.\n';
    expect((await post('/documents', { yaml: YAML.replace('Guide Book', 'Guide Two'), pages: { 'pages/guide.md': `<!-- version: 01ABC page: pages/guide.md -->\n${page}` } })).status).toBe(201);
    expect(await (await t.app.request(`/api/v1/workspaces/${ws}/documents/guide-two/pages?path=pages/guide.md`, { headers })).text()).toBe(page);
    const wrote = await post('/documents/guide-book/pages', { pages: { 'pages/guide.md': `<!-- version: ${v1} page: pages/guide.md -->\r\n${page}<!-- version: kept page: as written -->\n` }, expectedVersion: v1 }, 'PUT');
    expect(wrote.status).toBe(200);
    expect(await (await read()).text()).toBe(`${page}<!-- version: kept page: as written -->\n`);
  });

  test('a page no doc view names, or a doc view whose file is not attached, is refused with its path, and nothing is saved', async () => {
    const { t, headers, ws, v1, post } = await hub();
    const stray = await post('/documents/guide-book/pages', { pages: { 'pages/guide.md': 'The [[orders-api]] takes refunds.\n', 'pages/stray.md': '# Stray\n' }, expectedVersion: v1 }, 'PUT');
    expect(stray.status).toBe(400);
    expect(String(stray.body['error'] ?? stray.body['message'])).toContain('pages/stray.md');
    const full = await post('/documents', { yaml: YAML.replace('Guide Book', 'Full Book'), pages: { 'pages/guide.md': 'x\n', 'pages/other.md': 'y\n' } });
    expect(full.status).toBe(400);
    expect(String(full.body['error'] ?? full.body['message'])).toContain('pages/other.md');
    const unattached = await post('/documents', { yaml: YAML.replace('Guide Book', 'Bare Book') });
    expect(unattached.status).toBe(422);
    expect(JSON.stringify(unattached.body)).toContain('pages/guide.md');
    const edit = await post('/documents/guide-book/edits', { operations: [{ op: 'add', path: 'views', value: { id: 'runbook', kind: 'doc', title: 'Runbook', file: 'pages/runbook.md' } }] });
    expect(edit.status).toBe(400);
    expect(String(edit.body['error'] ?? edit.body['message'])).toContain('pages/runbook.md');
    expect(((await t.json(`/api/v1/workspaces/${ws}/documents/guide-book/versions`, { headers })).body['versions'] as unknown[]).length).toBe(1);
    expect((await post('/documents/guide-book/edits', { operations: [{ op: 'set', path: 'views.guide.title', value: 'The Guide' }] })).status).toBe(200);
  });
});
