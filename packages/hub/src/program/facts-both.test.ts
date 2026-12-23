/** A program read in one pass (VAN-0003): a tree whole and its own work beside it, as their own reads answer. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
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
