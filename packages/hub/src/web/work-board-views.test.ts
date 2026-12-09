/** A workspace's one board and its shared named views (VAN-3101): the columns are the lifecycle, a view slices and shapes it for everyone, and only the reader's last view is theirs. */
import { describe, expect, test } from 'bun:test';
import { testApp, workPage } from '../testing.ts';
import type { WorkView } from './work-page.ts';

const titles = (w: WorkView): string[] => (w.list?.source.rows ?? []).map((r) => r.title);
const column = (w: WorkView, name: string) => w.list?.source.groupings.find((g) => g.id === 'state')?.groups.find((c) => c.text === name);

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, labels: [{ name: size, type: choice, choices: [S, M, L] }] }\nviews: []\n';
const ALL_STATES = { columns: [{ name: 'To do', states: ['open'] }, { name: 'Working', states: ['doing', 'review'] }, { name: 'Set aside', states: ['dropped'] }, { name: 'Done', states: ['done'] }] };

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const sam = await t.bearer('sam');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string };
  await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: sam.principal.userId }) });
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop kind', yaml: KIND }) })).status).toBe(201);
  const make = async (title: string, size: string, owner?: string) => (await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title, labels: { size }, ...(owner ? { owner } : {}) }) })).body;
  await make('Checkout is fast', 'M');
  await make('Refunds settle the same day', 'L', 'sam@example.com');
  const page = (who: { headers: Record<string, string> }, q = ''): Promise<WorkView> => workPage(t, `/w/${ws.slug}?tab=work&kind=SHOP&view=board${q}`, who.headers);
  const view = (who: { headers: Record<string, string> }, id: string, body: unknown, method = 'PUT') => t.json(`/api/v1/workspaces/${ws.slug}/boards/SHOP/views/${id}`, { method, headers: who.headers, body: JSON.stringify(body) });
  return { t, ada, sam, ws, page, view };
}

describe("a workspace's one board and its shared views (VAN-3101)", () => {
  test("the board's columns are the lifecycle, whatever anyone's display or the space's default says", async () => {
    const { t, ws, page, ada } = await seeded();
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ 'display.board': { [`${ws.slug}/shop-kind`]: { group: 'owner' } } }) });
    await t.json(`/api/v1/workspaces/${ws.slug}/displays/SHOP`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ view: 'board', display: { group: 'l-size' } }) });
    const board = await page(ada);
    expect(board.list?.display).toMatchObject({ view: 'board', group: 'state' });
    expect(board.list?.source.options.columns).toBe('state');
    expect(column(board, 'Open')?.drop).toEqual({ move: 'open' });
  });

  test('an author saves a view everyone picks; it narrows by its query and folds states into named columns that hold them all', async () => {
    const { page, view, ada, sam } = await seeded();
    expect((await view(sam, 'large', { name: 'Large' })).status).toBe(403);
    expect((await view(ada, 'bad', { name: 'Bad', columns: [{ name: 'Only open', states: ['open'] }] })).body['error']).toContain('sit in none');
    expect((await view(ada, 'bad', { name: 'Bad', columns: [{ name: 'A', states: ['open', 'nope'] }] })).body['error']).toContain('not a state of this kind');
    expect((await view(ada, 'large', { name: 'Large work', query: 'label: size=L', ...ALL_STATES })).status).toBe(200);
    const seen = await page(sam, '&bv=large');
    expect(seen.board?.label).toBe('View: Large work');
    expect(titles(seen)).toEqual(['Refunds settle the same day']);
    expect(column(seen, 'Working')?.note).toBe('Holds Doing, In review');
    expect(seen.board?.remember).toBe('large');
    expect(seen.board?.said).toContain('Made by ada');
    expect(seen.board?.save).toBeUndefined();
    expect(seen.board?.remove).toBeUndefined();
    expect((await page(ada, '&bv=large')).board?.remove?.name).toBe('Large work');
  });

  test('Mine shows the reader their own items, and the last view a reader opened is the one they open next', async () => {
    const { t, ws, page, view, ada, sam } = await seeded();
    const mine = await page(sam, '&mine=1');
    expect(titles(mine)).toEqual(['Refunds settle the same day']);
    expect(mine.board?.mine.on).toBe(true);
    await view(ada, 'large', { name: 'Large work', query: 'label: size=L' });
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: sam.headers, body: JSON.stringify({ 'board.view': { [`${ws.slug}/shop-kind`]: 'large' } }) });
    expect((await page(sam)).board?.label).toBe('View: Large work');
    expect((await page(sam, '&bv=all')).board?.label).toBe('View: Whole board');
    expect((await view(ada, 'large', {}, 'DELETE')).status).toBe(200);
    expect((await page(sam)).board?.label).toBe('View: Whole board');
  });

  test("a mirror's authors keep its views while its content is locked", async () => {
    const { t, ws, view, ada } = await seeded();
    await t.ctx.db.query('update workspaces set read_only = true where id = $1', [ws.id]);
    expect((await view(ada, 'large', { name: 'Large work', query: 'label: size=L' })).status).toBe(200);
  });

  test("a writer adds an item in a column or a lane's cell, and a reader or a locked mirror offers no plus", async () => {
    const { t, ws, page, ada, sam } = await seeded();
    const board = await page(ada);
    expect(board.list?.source.add).toEqual({ kind: `${ws.slug}/shop-kind`, start: 'open' });
    expect(column(board, 'Doing')?.drop).toEqual({ move: 'doing' });
    expect((await page(sam)).list?.source.add).toBeUndefined();
    // What the plus calls: make the item, then move it to the column's state.
    const made = (await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title: 'Made in place', labels: { size: 'S' } }) })).body as { key: string };
    expect(made.key).toBe('SHOP-3');
    expect((await t.json(`/api/v1/items/${made.key}/move`, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to: 'doing' }) })).status).toBe(200);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ 'display.board': { [`${ws.slug}/shop-kind`]: { lanes: 'l-size' } } }) });
    const laned = await page(ada);
    expect(laned.list?.display.lanes).toBe('l-size');
    expect(laned.list?.source.groupings.find((g) => g.id === 'l-size')?.groups.find((g) => g.id === 'S')?.drop).toEqual({ label: 'size', value: 'S' });
    expect(laned.list?.source.add).toEqual({ kind: `${ws.slug}/shop-kind`, start: 'open' });
    await t.ctx.db.query('update workspaces set read_only = true where id = $1', [ws.id]);
    expect((await page(ada)).list?.source.add).toBeUndefined();
  });
});
