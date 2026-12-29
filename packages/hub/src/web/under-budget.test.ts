/** A department's Overview reads the spaces under it together (VAN-5059 point 12): it sends as many statements for two programs under it as for four. */
import { expect, test } from 'bun:test';
import { world, settleModels, type TestApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';

const PROGRAMS = ['checkout', 'payments', 'search', 'support'];

/** A department over `n` programs, each with its own space that keeps work, goals, and records; the department's page as ada. */
async function department(t: TestApp, n: number): Promise<{ home: string }> {
  const ada = await t.bearer('ada');
  const send = async (method: string, path: string, body: unknown): Promise<void> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    expect(r.status).toBeLessThan(300);
  };
  const programs = PROGRAMS.slice(0, n);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [
    { id: 'shop', name: 'Shop', kind: 'department', steward: 'ada@example.com', facets: [], topics: {}, profile: {} },
    ...programs.map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), kind: 'program', parent: 'shop', steward: 'ada@example.com', facets: [], profile: {}, topics: {} })),
  ]);
  const home = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string }[])[0]!;
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, home.id, 'shop');
  await send('POST', `/workspaces/${home.slug}/documents`, { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' });
  for (const [i, id] of programs.entries()) {
    const p = `P${i}`;
    await send('POST', '/workspaces', { name: `Team ${id}`, slug: id });
    await t.ctx.db.query("update workspaces set scope = 'shop', program = $1 where slug = $1", [id]);
    await send('POST', `/workspaces/${id}/documents`, { yaml: `title: ${id} work\nkind: { prefix: ${p}W, name: ${id} work, base: work-item }\nviews: []\n` });
    await send('POST', `/workspaces/${id}/documents`, { yaml: `title: ${id} goals\nkind: { prefix: ${p}G, name: ${id} goals, base: goal }\nviews: []\n` });
    await send('POST', `/workspaces/${id}/registries`, { prefix: `${p}R`, name: `${id} records` });
    await send('PUT', '/items', { kind: `${p}W`, title: `Work for ${id}`, scope: id });
  }
  await t.app.request('/', { headers: ada.headers });
  await settleModels(t.ctx);
  return { home: home.slug };
}

/** How many statements one request of the department's Overview sends, and how many areas its Under it card names a first move for. */
async function overview(t: TestApp, home: string): Promise<{ statements: number; named: number }> {
  const ada = await t.bearer('ada');
  const db = t.ctx.db;
  let sent = 0;
  const counted = { ...db, query: ((text: string, params?: readonly unknown[]) => (sent++, db.query(text, params))) as typeof db.query };
  Object.assign(t.ctx, { db: counted, dbRead: counted });
  const r = await t.app.request(`/w/${home}?tab=overview`, { headers: { ...ada.headers, 'x-vantage-page': '1' } });
  const page = await r.json();
  Object.assign(t.ctx, { db, dbRead: db });
  expect(r.status).toBe(200);
  const under = page.view.board.widgets.find((w: { kind: string }) => w.kind === 'space-under').data.under.rows as { next?: unknown }[];
  return { statements: sent, named: under.filter((u) => u.next).length };
}

const two = world(async (t) => department(t, 2));
const four = world(async (t) => department(t, 4));

test("a department's Overview sends as many statements for four programs under it as for two", async () => {
  const [a, b] = [await two(), await four()];
  const small = await overview(a, a.made.home);
  const large = await overview(b, b.made.home);
  expect([small.named, large.named]).toEqual([2, 4]);
  expect(large.statements).toBe(small.statements);
});
