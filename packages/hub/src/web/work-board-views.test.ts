/** A workspace's one board and its shared named views (VAN-3101): only an author saves or removes a view, everyone picks one, and only the reader's last view is theirs. */
import { describe, expect, test } from 'bun:test';
import { world, workPage, type TestApp } from '../testing.ts';
import type { WorkView } from './work-page.ts';

type Headers = Record<string, string>;
const titles = (w: WorkView): string[] => (w.list?.source.rows ?? []).map((r) => r.title);

const KIND = 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, labels: [{ name: size, type: choice, choices: [S, M, L] }] }\nviews: []\n';
const ALL_STATES = { columns: [{ name: 'To do', states: ['open'] }, { name: 'Working', states: ['doing', 'review'] }, { name: 'Set aside', states: ['dropped'] }, { name: 'Done', states: ['done'] }] };

/** Ada writes the Shop space; Grace reads it. Two items, one Grace's. */
const shop = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const grace = await t.bearer('grace');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Shop' }) })).body as { slug: string; id: string };
  await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: ada, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: grace.principal.userId }) });
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Shop kind', yaml: KIND }) })).status).toBe(201);
  for (const [title, size, owner] of [['Checkout is fast', 'M'], ['Refunds settle the same day', 'L', 'grace@example.com']]) {
    await t.json('/api/v1/items', { method: 'PUT', headers: { ...ada, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'SHOP', title, labels: { size }, ...(owner ? { owner } : {}) }) });
  }
  return { ada, grace: grace.headers, slug: ws.slug, id: ws.id };
});

const page = (t: TestApp & { made: { slug: string } }, who: Headers, q = ''): Promise<WorkView> => workPage(t, `/w/${t.made.slug}?tab=work&kind=SHOP&view=board${q}`, who);
const view = (t: TestApp & { made: { slug: string } }, who: Headers, id: string, body: unknown, method = 'PUT') => t.json(`/api/v1/workspaces/${t.made.slug}/boards/SHOP/views/${id}`, { method, headers: who, body: JSON.stringify(body) });
const lock = (t: TestApp & { made: { id: string } }) => t.ctx.db.query('update workspaces set read_only = true where id = $1', [t.made.id]);

describe("a space's one board and its shared views (VAN-3101)", () => {
  test('only an author saves or removes a view, even in a locked mirror; a reader picks it, sees only what it finds, and opens it next time', async () => {
    const t = await shop();
    const { ada, grace, slug } = t.made;
    expect((await view(t, grace, 'large', { name: 'Large' })).status).toBe(403);
    expect((await view(t, ada, 'bad', { name: 'Bad', columns: [{ name: 'Only open', states: ['open'] }] })).status).toBe(400);
    expect((await view(t, ada, 'bad', { name: 'Bad', columns: [{ name: 'A', states: ['open', 'nope'] }] })).status).toBe(400);
    await lock(t);
    expect((await view(t, ada, 'large', { name: 'Large work', query: 'label: size=L', ...ALL_STATES })).status).toBe(200);
    const seen = await page(t, grace, '&bv=large');
    expect([titles(seen), seen.board?.remember]).toEqual([['Refunds settle the same day'], 'large']);
    expect([seen.board?.save, seen.board?.remove]).toEqual([undefined, undefined]);
    expect((await page(t, ada, '&bv=large')).board?.remove?.name).toBe('Large work');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: grace, body: JSON.stringify({ 'board.view': { [`${slug}/shop-kind`]: 'large' } }) });
    expect(titles(await page(t, grace))).toEqual(['Refunds settle the same day']);
    expect((await view(t, grace, 'large', {}, 'DELETE')).status).toBe(403);
    expect((await view(t, ada, 'large', {}, 'DELETE')).status).toBe(200);
    expect(titles(await page(t, grace))).toHaveLength(2);
  });

  test('a writer is offered the add in a column or a lane, and a reader or a locked mirror is not', async () => {
    const t = await shop();
    const { ada, grace, slug } = t.made;
    const add = { kind: `${slug}/shop-kind`, start: 'open' };
    expect((await page(t, ada)).list?.source.add).toEqual(add);
    expect((await page(t, grace)).list?.source.add).toBeUndefined();
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada, body: JSON.stringify({ 'display.board': { [`${slug}/shop-kind`]: { lanes: 'l-size' } } }) });
    expect((await page(t, ada)).list?.source.add).toEqual(add);
    await lock(t);
    expect((await page(t, ada)).list?.source.add).toBeUndefined();
  });
});
