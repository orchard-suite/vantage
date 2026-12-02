/** The Work tab's display (VAN-5017): a reader's own is kept per place and view, an author sets the default for everyone, and the reader's own wins over it. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, labels: [{ name: size, type: choice, choices: [S, M, L] }] }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const sam = await t.bearer('sam');
  const ws = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string });
  await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: sam.principal.userId }) });
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop kind', yaml: KIND }) })).status).toBe(201);
  for (const title of ['Checkout is fast', 'Refunds settle the same day']) await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title, labels: { size: 'M' } }) });
  const page = async (who: { headers: Record<string, string> }, q = ''): Promise<string> => (await t.app.request(`/w/${ws.slug}?tab=work&kind=SHOP${q}`, { headers: who.headers })).text();
  return { t, ada, sam, ws, page };
}

describe('the work display', () => {
  test('a kind opens on its board by state, and each view draws from the one engine', async () => {
    const { page, ada } = await seeded();
    const board = await page(ada);
    expect(board).toContain('class="ls ls-board');
    expect(board).toContain('Checkout is fast');
    expect(await page(ada, '&view=list')).toContain('class="ls ls-list');
    expect(await page(ada, '&view=table')).toContain('role="columnheader">Size');
    expect(await page(ada, '&view=backlog')).toContain('class="ls ls-backlog');
    expect(await page(ada, '&view=tree')).toContain('class="ls ls-tree');
    expect(await page(ada, '&view=path')).toContain('data-look="path" data-query="{}" data-memory');
  });

  test("a reader's own display opens next time, and Reset leaves the space's default", async () => {
    const { t, page, ada, ws } = await seeded();
    const put = (body: unknown) => t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada.headers, body: JSON.stringify(body) });
    expect((await put({ 'display.view': { [`${ws.slug}/SHOP`]: 'list' }, 'display.list': { [`${ws.slug}/SHOP`]: { group: 'none', density: 'compact' } } })).status).toBe(200);
    const mine = await page(ada);
    expect(mine).toContain('class="ls ls-list compact"');
    expect(mine).toContain('one list');
    expect(mine).toContain('Yours alone');
    expect((await put({ 'display.view': {}, 'display.list': {} })).status).toBe(200);
    expect(await page(ada)).toContain('class="ls ls-board');
  });

  test("an author sets the default for everyone, a viewer may not, and a reader's own still wins", async () => {
    const { t, page, ada, sam, ws } = await seeded();
    const share = (who: { headers: Record<string, string> }, list: string, body: unknown) => t.json(`/api/v1/workspaces/${ws.slug}/displays/${list}`, { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
    expect((await share(sam, 'SHOP', { view: 'table', display: { order: 'updated' } })).status).toBe(403);
    expect((await share(ada, 'NOPE', { view: 'table', display: {} })).status).toBe(400);
    expect((await share(ada, 'SHOP', { view: 'table', display: { order: 'updated', density: 'compact' } })).status).toBe(200);
    const seen = await page(sam);
    expect(seen).toContain('class="ls ls-table compact"');
    expect(seen).not.toContain('data-display-share>Set default for everyone');
    expect(await page(ada)).toContain('data-display-share>Set default for everyone');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: sam.headers, body: JSON.stringify({ 'display.view': { [`${ws.slug}/SHOP`]: 'list' } }) });
    expect(await page(sam)).toContain('class="ls ls-list');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/displays`, { headers: sam.headers })).body['displays']).toEqual({ [`${ws.slug}/SHOP`]: { view: 'table', views: { table: { order: 'updated', density: 'compact' } } } });
  });
});
