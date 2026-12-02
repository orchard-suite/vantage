/** The Floor's pages (VAN-5017): the Floor, the agents list, an agent, its delegation editor, a run, and the old Runs addresses leading to the Floor. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { put } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { beat } from '../tracking/liveness.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { writerOf } from './writer.ts';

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
  await claim(t.ctx, run('run-a'), 'SW-1', undefined, 'c1');
  await claim(t.ctx, run('run-b'), 'SW-2', undefined, 'c2');
  await finish(t.ctx, run('run-b'), 'SW-2', { run: { summary: 'Reads go through the cache.', proof: ['commit 4242abc'], cost: { amount: 2.4, currency: 'USD' } } }, 'f1');
  await grantStanding(t.ctx, me.principal, { agent: agent.id, scope: 'shop', policy: ['file', 'link'], never: ['close'], ends: nextYear });
  const get = async (path: string, who = me) => {
    const r = await t.app.request(path, { headers: who.headers });
    return { status: r.status, location: r.headers.get('location'), html: r.status === 200 ? await r.text() : '' };
  };
  return { t, me, other, ws, agent, get };
}

describe("the Floor's pages", () => {
  test('the Floor draws a card per run, grouped by agent, with the finished ones folded', async () => {
    const { get } = await seeded();
    const { html } = await get('/floor');
    expect(html).toContain('<a class="rb" href="/floor" data-rail="floor" aria-current="page"');
    expect(html).toContain('1 agent at work on 1 run. $2.40 spent.');
    expect(html).toContain('class="fcard" data-run="run-a"');
    expect(html).toContain('data-run-act="stop"');
    expect(html).toContain('Finished today');
    expect(html).toContain('Reads go through the cache.');
    expect((await get('/floor?owner=me')).html).toContain('data-run="run-a"');
    expect((await get('/floor?scope=shop')).html).toContain('data-run="run-a"');
    expect((await get('/floor?scope=elsewhere')).html).toContain('No agent is at work here right now.');
  });

  test("the Program row holds only the programs the reader's own spaces sit under", async () => {
    const { get, other } = await seeded();
    const mine = (await get('/floor')).html;
    expect(mine).toContain('href="/floor?scope=shop"');
    expect(mine).not.toContain('href="/floor?scope=yard"');
    const theirs = (await get('/floor', other)).html;
    expect(theirs).not.toContain('scope=shop');
    expect(theirs).not.toContain('<span>Program</span>');
  });

  test('a reader who sees none of its items sees no run and no agent', async () => {
    const { get, other, agent } = await seeded();
    expect((await get('/floor', other)).html).not.toContain('data-run=');
    expect((await get('/agents', other)).html).toContain('No agent acts on anything you can see yet.');
    expect((await get(`/agents/${agent.id}`, other)).status).toBe(404);
  });

  test('the agents list and an agent page: what it holds, its runs, its spend, and its delegations', async () => {
    const { get, agent } = await seeded();
    const list = (await get('/agents')).html;
    expect(list).toContain('shop · laptop-1');
    expect(list).toContain('working, 1 run');
    expect(list).toContain('$2.40');
    expect((await get('/agents?status=idle')).html).toContain('No agent matches these filters.');
    const page = (await get(`/agents/${agent.id}`)).html;
    expect(page).toContain('Acts for ada');
    expect(page).toContain('Stop all runs');
    expect(page).toContain('class="ag-run"');
    expect(page).toContain('<h4>May, alone</h4>');
    expect(page).toContain('<h4>Never</h4>');
    expect(page).toContain(`/agents/${agent.id}/delegations/1`);
  });

  test('the delegation editor: one control per act, presets, and the plain words', async () => {
    const { get, agent } = await seeded();
    const edit = (await get(`/agents/${agent.id}/delegations/1`)).html;
    expect(edit.match(/class="dg-act"/g)?.length).toBe(13);
    expect(edit).toContain('data-name="act:close"');
    expect(edit).toContain('data-preset="board"');
    expect(edit).toContain('may file an item and link items alone in Shop');
    expect(edit).toContain('It never close an item with no proof and no change for a stated time, not even in a proposal.');
    // Agents may not rule by default, so ruling is held at Ask first.
    expect(edit).toContain('The ruling policy here does not let agents rule (by default)');
    const fresh = (await get(`/agents/${agent.id}/delegations/new`)).html;
    expect(fresh).toContain('value="scope:shop"');
    expect(fresh).toContain('value="kind:SW"');
    expect((await get(`/agents/${agent.id}/delegations/9`)).status).toBe(404);
  });

  test('a run page: its steps folded, what it changed, and its proof', async () => {
    const { get } = await seeded();
    const { html } = await get('/runs/run-b');
    expect(html).toContain('What it changed');
    expect(html).toContain('class="rn-steps"');
    expect(html).toContain('commit 4242abc');
    const live = (await get('/runs/run-a')).html;
    expect(live).toContain('github.com/example/shop, branch cache');
    expect(live).toContain('data-run-act="stop"');
  });

  test('the old Runs addresses lead to the Floor with the same narrowing', async () => {
    const { get, ws } = await seeded();
    expect(await get('/runs/~')).toMatchObject({ status: 301, location: '/floor' });
    expect(await get('/runs/estate')).toMatchObject({ status: 301, location: '/floor' });
    expect(await get(`/runs/${ws.slug}`)).toMatchObject({ status: 301, location: `/floor?space=${ws.slug}` });
    expect(await get('/runs/shop')).toMatchObject({ status: 301, location: '/floor?scope=shop' });
    expect(await get('/runs/shop?run=run-b')).toMatchObject({ status: 301, location: '/runs/run-b' });
    expect(await get(`/w/${ws.slug}?tab=runs`)).toMatchObject({ status: 301, location: `/floor?space=${ws.slug}` });
    expect((await get(`/floor?space=${ws.slug}`)).html).toContain('data-run="run-a"');
  });

  test('every activity line names who wrote it: a person, an agent, or proof', () => {
    expect(writerOf('ada@example.com: moved todo → doing')).toEqual({ kind: 'person', label: 'ada@example.com' });
    expect(writerOf('shop on laptop-1 for ada@example.com under delegations/1 from ada@example.com: linked relates')).toEqual({ kind: 'agent', label: 'shop on laptop-1' });
    expect(writerOf('the hub: done, now proven, by its proof')).toEqual({ kind: 'proof' });
  });
});
