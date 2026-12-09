/** The Floor's pages (VAN-5017): the Floor, the agents list, an agent, its delegation editor, a run, and the old Runs addresses leading to the Floor. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import type { ViewKind } from './views.ts';
import type { FloorView } from './floor-page.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { put } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { beat } from '../tracking/liveness.ts';
import { grantStanding } from '../tracking/standing-write.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('ada');
  const other = await t.bearer('stranger');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, me.principal.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }, { id: 'yard', name: 'Yard', kind: 'program', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, me.principal.orgId, wsId, 'shop');
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const run = (id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
  await beat(t.ctx, run('run-a'), { repository: 'github.com/example/shop', branch: 'cache' });
  await claim(t.ctx, run('run-a'), 'ADA-1', undefined, 'c1');
  await claim(t.ctx, run('run-b'), 'ADA-2', undefined, 'c2');
  await finish(t.ctx, run('run-b'), 'ADA-2', { run: { summary: 'Reads go through the cache.', proof: ['commit 4242abc'], cost: { amount: 2.4, currency: 'USD' } } }, 'f1');
  await grantStanding(t.ctx, me.principal, { agent: agent.id, scope: 'shop', policy: ['file', 'link'], never: ['close'], ends: nextYear });
  const get = async (path: string, who = me) => {
    const r = await t.app.request(path, { headers: who.headers });
    return { status: r.status, location: r.headers.get('location') };
  };
  const page = <K extends ViewKind>(path: string, kind: K, who = me) => pageModel(t, path, who.headers, kind);
  return { t, me, other, ws, agent, get, page };
}

const runIds = (v: FloorView): string[] => [...v.working, ...v.stopped].flatMap((g) => g.runs.map((r) => r.id));

describe("the Floor's pages", () => {
  test('the Floor draws a card per run, grouped by agent, with the finished ones folded', async () => {
    const { page } = await seeded();
    const floor = await page('/floor', 'floor');
    expect(floor.place).toEqual({ kind: 'runs' });
    const v = floor.view;
    expect(v.sentence).toBe('1 agent at work on 1 run. $2.40 spent.');
    expect(v.working.map((g) => [g.name, g.runs.map((r) => [r.id, r.claimed])])).toEqual([['shop · laptop-1', [['run-a', true]]]]);
    expect(v.finished.map((r) => r.summary)).toEqual(['Reads go through the cache.']);
    expect(runIds((await page('/floor?owner=me', 'floor')).view)).toEqual(['run-a']);
    expect(runIds((await page('/floor?scope=shop', 'floor')).view)).toEqual(['run-a']);
    const elsewhere = (await page('/floor?scope=elsewhere', 'floor')).view;
    expect([runIds(elsewhere), elsewhere.filtered]).toEqual([[], true]);
  });

  test("the Program row holds only the programs the reader's own spaces sit under", async () => {
    const { page, other } = await seeded();
    const mine = (await page('/floor', 'floor')).view;
    expect(mine.programs.map((o) => o.href)).toEqual(['/floor', '/floor?scope=shop']);
    expect((await page('/floor', 'floor', other)).view.programs).toEqual([]);
  });

  test('a reader who sees none of its items sees no run and no agent', async () => {
    const { get, page, other, agent } = await seeded();
    const v = (await page('/floor', 'floor', other)).view;
    expect([runIds(v), v.finished]).toEqual([[], []]);
    expect((await page('/agents', 'agents', other)).view.empty).toBe('No agents yet. Connect one from Account.');
    expect((await get(`/agents/${agent.id}`, other)).status).toBe(404);
  });

  test('the agents list and an agent page: what it holds, its runs, its spend, and its delegations', async () => {
    const { page, agent } = await seeded();
    const list = (await page('/agents', 'agents')).view;
    expect(list.rows.map((r) => [r.name, r.statusText, r.month])).toEqual([['shop · laptop-1', 'working, 1 run', '$2.40']]);
    expect((await page('/agents?status=idle', 'agents')).view.empty).toBe('No agent matches these filters.');
    const v = (await page(`/agents/${agent.id}`, 'agent')).view;
    expect(v.sub[0]).toStartWith('Acts for ada');
    expect(v.stopAll).toEqual(['run-a']);
    expect(v.runs.map((r) => r.id).sort()).toEqual(['run-a', 'run-b']);
    expect(v.delegations.map((d) => [d.alone.length, d.never.length, d.edit])).toEqual([[2, 1, `/agents/${agent.id}/delegations/1`]]);
  });

  test('the delegation editor: one control per act, presets, and the plain words', async () => {
    const { get, page, agent } = await seeded();
    const edit = (await page(`/agents/${agent.id}/delegations/1`, 'delegation')).view;
    expect(edit.acts).toHaveLength(13);
    expect(edit.presets.map((p) => p.id)).toContain('board');
    expect(edit.fixed?.where).toBe('Shop');
    expect([edit.stands.file, edit.stands.close, edit.stands.rule]).toEqual(['alone', 'never', 'ask']);
    // Agents may not rule by default, so ruling is held at Ask first.
    expect(edit.ruleLock).toBe('Rules here keep decisions for people (by default)');
    const fresh = (await page(`/agents/${agent.id}/delegations/new`, 'delegation')).view;
    expect(fresh.scopes.map((r) => r.value)).toContain('shop');
    expect(fresh.kinds.map((r) => r.value)).toEqual(['ada/shop-work']);
    expect((await get(`/agents/${agent.id}/delegations/9`)).status).toBe(404);
  });

  test('a run page: its steps folded, what it changed, and its proof', async () => {
    const { page } = await seeded();
    const done = (await page('/runs/run-b', 'run')).view;
    expect(done.items.map((i) => i.key.k)).toEqual(['ADA-2']);
    expect(done.steps.length).toBeGreaterThan(0);
    expect(done.proofs.map((x) => x.proof)).toEqual(['commit 4242abc']);
    expect(done.floor).toBeNull();
    const live = (await page('/runs/run-a', 'run')).view;
    expect(live.facts.where).toBe('github.com/example/shop, branch cache');
    expect(live.floor?.claimed).toBe(true);
  });

  test('the old Runs addresses lead to the Floor with the same narrowing', async () => {
    const { get, page, ws } = await seeded();
    expect(await get('/runs/~')).toMatchObject({ status: 301, location: '/floor' });
    expect(await get('/runs/estate')).toMatchObject({ status: 301, location: '/floor' });
    expect(await get(`/runs/${ws.slug}`)).toMatchObject({ status: 301, location: `/floor?space=${ws.slug}` });
    expect(await get('/runs/shop')).toMatchObject({ status: 301, location: '/floor?scope=shop' });
    expect(await get('/runs/shop?run=run-b')).toMatchObject({ status: 301, location: '/runs/run-b' });
    expect(await get(`/w/${ws.slug}?tab=runs`)).toMatchObject({ status: 301, location: `/floor?space=${ws.slug}` });
    expect(runIds((await page(`/floor?space=${ws.slug}`, 'floor')).view)).toEqual(['run-a']);
  });
});
