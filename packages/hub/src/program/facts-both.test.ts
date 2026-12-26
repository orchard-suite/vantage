/** A program read in one pass (VAN-0003): a tree whole and its own work beside it, as their own reads answer. */
import { expect, test } from 'bun:test';
import { settleModels, world } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { put } from '../tracking/write.ts';
import { linesUpOf, programFactsBoth, programFactsOf } from './facts.ts';

const PROGRAMS = ['checkout', 'payments', 'search'];

/** A department over three programs, a payments space under it that keeps its own work, and work filed at each. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const a = ada.principal;
  const home = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const doc = async (slug: string, yaml: string) => expect((await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  await doc(home.slug, 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n');
  await doc(home.slug, 'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item, parts: [SW] }\nviews: []\n');
  await replaceScopes(t.ctx.db, a.orgId, 'hub', [
    { id: 'shop', name: 'Shop', kind: 'department', steward: 'ada@example.com', facets: [], topics: {}, profile: {} },
    ...PROGRAMS.map((id) => ({ id, name: id, kind: 'program', parent: 'shop', steward: 'ada@example.com', facets: [], profile: {}, topics: {} })),
  ]);
  await setWorkspaceScope(t.ctx.db, a.orgId, (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [home.slug]))[0]!.id, 'shop');
  expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Payments', slug: 'pay' }) })).status).toBe(201);
  await t.ctx.db.query("update workspaces set scope = 'shop', program = 'payments' where slug = 'pay'");
  await doc('pay', 'title: Pay work\nkind: { prefix: PAYW, name: Pay work, base: work-item }\nviews: []\n');
  const due = { due: '2026-01-05' };
  await put(t.ctx, a, { kind: 'SW', title: 'The department keeps this', labels: due }, 'o1');
  await put(t.ctx, a, { kind: 'SW', title: 'Search keeps no space', labels: due, scope: 'search' }, 'o2');
  await put(t.ctx, a, { kind: 'PAYW', title: 'Kept in the payments space', labels: due, scope: 'payments' }, 'o3');
  await put(t.ctx, a, { kind: 'PLAN', title: 'Lined up for checkout', scope: 'checkout' }, 'o4');
  return { a };
});

test('one pass reads each scope whole and its own work beside it, as each read alone answers, and the whole read says what lines up', async () => {
  const t = await shop();
  const { a } = t.made;
  const now = new Date();
  const scopes = ['shop', ...PROGRAMS];
  const [both, whole, own, lined] = await Promise.all([programFactsBoth(t.ctx, a, scopes, scopes, now), programFactsOf(t.ctx, a, scopes, now), programFactsOf(t.ctx, a, scopes, now, true), linesUpOf(t.ctx, a, scopes)]);
  for (const s of scopes) {
    expect([both.whole.get(s), both.own.get(s)]).toEqual([whole.get(s), own.get(s)]);
    expect(both.whole.get(s)!.roadmap.length > 0).toBe(lined.has(s));
  }
  // The department's own work leaves out what the payments space keeps; its tree still counts it.
  expect([both.whole.get('shop')!.overdue.total, both.own.get('shop')!.overdue.total]).toEqual([3, 2]);
  expect([lined.has('checkout'), lined.has('search')]).toEqual([true, false]);
});

test('the parts the worker keeps for each space answer as the live read does, merged across spaces, follow a save, and are what the read takes', async () => {
  const t = await shop();
  const { a } = t.made;
  const scopes = ['shop', ...PROGRAMS];
  // A reader who stewards nothing reads by their spaces alone.
  const bea = (await t.bearer('bea')).principal;
  const read = async () => ({ ...(await programFactsBoth(t.ctx, a, scopes, scopes)), bea: await programFactsOf(t.ctx, bea, scopes) });
  /** The same read with nothing kept, as a hub reads it before the worker built the cells. */
  const live = async () => {
    const [mark] = await t.ctx.db.query<{ position: string; version: number }>("delete from feed_bookmarks where name = 'program-cells' returning position, version");
    try {
      return await read();
    } finally {
      await t.ctx.db.query("insert into feed_bookmarks (name, position, version) values ('program-cells', $1, $2)", [mark!.position, mark!.version]);
    }
  };
  await settleModels(t.ctx);
  const cells = Number((await t.ctx.db.query<{ n: number }>('select count(*)::int as n from program_cells'))[0]!.n);
  expect(cells).toBeGreaterThan(0);
  expect(await read()).toEqual(await live());
  await put(t.ctx, a, { kind: 'PAYW', title: 'Late in payments too', labels: { due: '2026-01-02' }, scope: 'payments' }, 'o5');
  // Two initiatives in a lineup, one with its parts in another space.
  const epic = (await put(t.ctx, a, { kind: 'PLAN', title: 'Faster checkout', scope: 'checkout', labels: { horizon: 'now' } }, 'o6')).key;
  await put(t.ctx, a, { kind: 'SW', title: 'Cache the prices', parent: epic }, 'o7');
  await put(t.ctx, a, { kind: 'SW', title: 'Drop the second redirect', parent: epic }, 'o8');
  const later = (await put(t.ctx, a, { kind: 'PLAN', title: 'Saved carts', scope: 'checkout', labels: { horizon: 'later' } }, 'o9')).key;
  await put(t.ctx, a, { kind: 'SW', title: 'Keep a cart a week', parent: later }, 'o10');
  await settleModels(t.ctx);
  const [kept, fresh] = [await read(), await live()];
  expect(kept).toEqual(fresh);
  expect(kept.whole.get('shop')!.next.flatMap((x) => x.free.map((f) => f.title))).toEqual(['Keep a cart a week']);
  expect(kept.whole.get('shop')!.overdue.rows.map((r) => r.title)).toEqual(['Late in payments too', 'The department keeps this', 'Search keeps no space', 'Kept in the payments space']);
  // The read takes the kept rows, never the live read behind them.
  await t.ctx.db.query(`update program_cells set data = '{"pages":{}}'`);
  expect((await read()).whole.get('shop')!.overdue.total).toBe(0);
});
