/** The Work tab's display (VAN-5017): a reader's own is kept per place and view, an author sets the default for everyone, and the reader's own wins over it. */
import { describe, expect, test } from 'bun:test';
import { testApp, workPage } from '../testing.ts';
import type { WorkView } from './work-page.ts';

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, labels: [{ name: size, type: choice, choices: [S, M, L] }] }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const sam = await t.bearer('sam');
  const ws = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string });
  await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: sam.principal.userId }) });
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop kind', yaml: KIND }) })).status).toBe(201);
  for (const title of ['Checkout is fast', 'Refunds settle the same day']) await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title, labels: { size: 'M' } }) });
  const page = (who: { headers: Record<string, string> }, q = ''): Promise<WorkView> => workPage(t, `/w/${ws.slug}?tab=work&kind=SHOP${q}`, who.headers);
  const view = async (who: { headers: Record<string, string> }, q = '') => (await page(who, q)).list?.display.view;
  return { t, ada, sam, ws, page, view };
}

describe('the work display', () => {
  test('a kind opens on Focus, and each view draws from the one engine', async () => {
    const { page, view, ada } = await seeded();
    const focus = await page(ada);
    expect(focus.list?.display.view).toBe('focus');
    const board = await page(ada, '&view=board');
    expect(board.list?.display.view).toBe('board');
    expect(board.list?.source.rows.map((r) => r.title)).toContain('Checkout is fast');
    expect(await view(ada, '&view=list')).toBe('list');
    const table = (await page(ada, '&view=table')).list;
    expect(table?.display.view).toBe('table');
    expect(table?.source.props.filter((p) => table.display.props.includes(p.id)).map((p) => p.text)).toContain('Size');
    // Backlog is Ranked now (VAN-3168), and an old Backlog link opens it.
    expect(await view(ada, '&view=ranked')).toBe('ranked');
    expect(await view(ada, '&view=backlog')).toBe('ranked');
    expect(board.list?.source.mount?.ranked?.view).toBe(true);
    expect(await view(ada, '&view=tree')).toBe('tree');
    // A work kind draws no timeline: its outcomes are in a roadmap kind (VAN-3125). An old Path link opens the default.
    expect(board.list?.source.options.views).not.toContain('timeline');
    expect(await view(ada, '&view=path')).toBe('focus');
  });

  test('Focus shows what waits on you, what moves, and what has not started, a few rows each, each item once, and counts the rest', async () => {
    const { t, page, ada } = await seeded();
    const call = (who: { headers: Record<string, string> }, path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: { ...who.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect((await call(ada, '/items/SHOP-1/move', { to: 'doing' })).status).toBeLessThan(300);
    expect((await call(ada, '/items/SHOP-2/move', { ask: 'Which size is it?', header: 'A question', why: 'The work waits on it.', words: true })).status).toBeLessThan(300);
    const f = (await page(ada)).list?.source.focus;
    expect(f?.sections.map((s) => [s.id, s.title, s.keys, s.total])).toEqual([
      // Started work nobody holds moves only when its owner carries it on, so the fold names them (ORC-4026).
      ['yours', 'Waiting on you', ['SHOP-2', 'SHOP-1'], 2],
      ['moving', 'Moving now', [], 0],
      // SHOP-2 waits on the reader, so it shows there alone (VAN-5044).
      ['up', 'Not started', [], 0],
    ]);
    expect(f?.sections[0]?.asks?.['SHOP-2']).toBe('Which size is it?');
    expect(f?.shelf.map((x) => [x.text, x.n])).toEqual([]);
  });

  test("a reader's own display opens next time, and Reset leaves the space's default", async () => {
    const { t, page, view, ada, ws } = await seeded();
    const put = (body: unknown) => t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada.headers, body: JSON.stringify(body) });
    expect((await put({ 'display.view': { [`${ws.slug}/shop-kind`]: 'list' }, 'display.list': { [`${ws.slug}/shop-kind`]: { group: 'none', density: 'compact' } } })).status).toBe(200);
    const mine = await page(ada);
    expect(mine.list?.display).toMatchObject({ view: 'list', group: 'none', density: 'compact' });
    expect(mine.pop?.display.source).toBe('mine');
    expect((await put({ 'display.view': {}, 'display.list': {} })).status).toBe(200);
    expect(await view(ada)).toBe('focus');
  });

  test("an author sets the default for everyone, a viewer may not, and a reader's own still wins", async () => {
    const { t, page, view, ada, sam, ws } = await seeded();
    const share = (who: { headers: Record<string, string> }, list: string, body: unknown) => t.json(`/api/v1/workspaces/${ws.slug}/displays/${list}`, { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
    expect((await share(sam, 'SHOP', { view: 'table', display: { order: 'updated' } })).status).toBe(403);
    expect((await share(ada, 'NOPE', { view: 'table', display: {} })).status).toBe(400);
    expect((await share(ada, 'SHOP', { view: 'table', display: { order: 'updated', density: 'compact' } })).status).toBe(200);
    const seen = await page(sam);
    expect(seen.list?.display).toMatchObject({ view: 'table', order: 'updated', density: 'compact' });
    expect(seen.pop?.display.source).toBe('shared');
    expect(seen.pop?.sharedApi).toBeUndefined();
    expect((await page(ada)).pop?.sharedApi).toBe(`/api/v1/workspaces/${ws.slug}/displays/shop-kind`);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: sam.headers, body: JSON.stringify({ 'display.view': { [`${ws.slug}/shop-kind`]: 'list' } }) });
    expect(await view(sam)).toBe('list');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/displays`, { headers: sam.headers })).body['displays']).toEqual({ [`${ws.slug}/shop-kind`]: { view: 'table', views: { table: { order: 'updated', density: 'compact' } } } });
  });
});
