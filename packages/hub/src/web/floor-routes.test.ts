/** The Floor's pages (VAN-5017): the Floor, the agents list, an agent, its delegation editor, a run, and the old Runs addresses leading to the Floor. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import type { ViewKind } from './views.ts';
import type { FloorView } from './floor-page.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { note, put } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { link } from '../tracking/link-write.ts';
import { beat, nameRun } from '../tracking/liveness.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { dayOf, dayText } from '../day.ts';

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

/** The runs the page shows that did not finish: today's lanes at work, waiting, or stopped, and the ones that stopped on an earlier day. */
const runIds = (v: FloorView): string[] => [...v.day.rows.filter((r) => r.state !== 'finished').map((r) => r.id), ...v.earlier.map((r) => r.id)];
const words = (v: FloorView): string => v.head.map((p) => p.text).join('');

describe("the Floor's pages", () => {
  test('Agents counts the runs at work, and lays the day out with the items each run held (VANW-1357)', async () => {
    const { page } = await seeded();
    const floor = await page('/floor', 'floor');
    expect(floor.place).toEqual({ kind: 'runs' });
    const v = floor.view;
    expect(words(v)).toBe('1 working, and 2 ran today.');
    expect(v.head.find((p) => p.tone)).toEqual({ text: '1 working', tone: 'working' });
    // The runs that need someone come first, then those at work, stopped, and finished.
    expect(v.day.rows.map((r) => [r.id, r.key, r.state, r.claimed])).toEqual([
      ['run-a', 'ADA-1', 'working', true],
      ['run-b', 'ADA-2', 'finished', false],
    ]);
    // A lane is the session's life, with a bar for each item it held; one it still holds is open.
    expect(v.day.rows.map((r) => r.spans.map((s) => [s.key, s.open]))).toEqual([[['ADA-1', true]], [['ADA-2', false]]]);
    for (const r of v.day.rows) for (const x of [r.life, ...r.spans]) expect(0 <= x.from && x.from <= x.to && x.to <= 1).toBe(true);
    // The whole day, its working hours lit.
    expect([v.day.hours.length, v.day.hours.filter((h) => h.work).map((h) => h.label)[0]]).toEqual([25, '8 AM']);
    expect(v.day.work.from).toBeLessThan(v.day.work.to);
    expect(runIds((await page('/floor?owner=me', 'floor')).view)).toEqual(['run-a']);
    expect(runIds((await page('/floor?scope=shop', 'floor')).view)).toEqual(['run-a']);
    const elsewhere = (await page('/floor?scope=elsewhere', 'floor')).view;
    expect([runIds(elsewhere), elsewhere.filtered]).toEqual([[], true]);
  });

  test('the lanes group under their programs on asking, and the choice stays in every filter', async () => {
    const { page } = await seeded();
    const v = (await page('/floor?group=program', 'floor')).view;
    expect(v.group).toBe('program');
    expect(v.day.rows.map((r) => r.program)).toEqual(['Shop', 'Shop']);
    expect(v.groups.map((g) => [g.label, g.pressed])).toEqual([['One list', false], ['By program', true]]);
    expect(v.programs.map((o) => o.href)).toEqual(['/floor?group=program', '/floor?scope=shop&group=program']);
  });

  test('a run whose turn is its person reads as waiting on them, and its next act puts it back to work', async () => {
    const { t, me, page } = await seeded();
    expect((await t.json('/api/v1/runs/run-a/turn', { method: 'POST', headers: me.headers, body: JSON.stringify({ turn: 'person' }) })).status).toBe(200);
    const v = (await page('/floor', 'floor')).view;
    expect(words(v)).toBe('1 waits on you, and 2 ran today.');
    expect(v.day.rows[0]?.state).toBe('waits');
    expect(v.day.rows[0]?.status).toStartWith('waits on you since');
  });

  test('a run a person stopped stays on the day as stopped, with Resume', async () => {
    const { t, me, page } = await seeded();
    expect((await t.json('/api/v1/runs/run-a/stop', { method: 'POST', headers: me.headers })).status).toBe(200);
    const v = (await page('/floor', 'floor')).view;
    expect(words(v)).toBe('1 stopped, and 2 ran today.');
    const lane = v.day.rows.find((r) => r.id === 'run-a');
    expect([lane?.state, lane?.resume, lane?.restart?.url, lane?.href]).toEqual(['stopped', true, '/api/v1/runs/run-a/resume', '/runs/run-a']);
    expect(v.earlier).toEqual([]);
  });

  test('a run that stopped on an earlier day leaves the day for the side panel, with its last act and Restart', async () => {
    const { t, me, page } = await seeded();
    expect((await t.json('/api/v1/runs/run-a/stop', { method: 'POST', headers: me.headers })).status).toBe(200);
    await t.ctx.db.query("update runs set started_at = now() - interval '2 days', last_at = now() - interval '2 days', seen_at = now() - interval '2 days' where id = 'run-a'");
    const v = (await page('/floor', 'floor')).view;
    expect(v.day.rows.map((r) => r.id)).toEqual(['run-b']);
    expect(v.earlier.map((r) => [r.id, r.key, r.notes])).toEqual([['run-a', 'ADA-1', '/runs/run-a']]);
    expect(v.earlier[0]?.last).toBeTruthy();
  });

  test('a day that is over pages in by its date: its runs, its words, and no now; the calendar marks each day agents worked (VANW-1365)', async () => {
    const { t, get, page } = await seeded();
    await t.ctx.db.query("update runs set started_at = now() - interval '50 hours', last_at = now() - interval '49 hours', seen_at = now() - interval '49 hours' where id = 'run-b'");
    const then = dayOf(Date.now() - 49 * 3_600_000);
    const today = (await page('/floor', 'floor')).view;
    expect(today.day.rows.map((r) => r.id)).toEqual(['run-a']);
    expect(today.pager.active).toContain(then);
    expect(today.pager.prev?.href).toBe(`/floor?day=${then}`);
    expect(today.pager.next).toBeUndefined();
    const v = (await page(`/floor?day=${then}&group=program`, 'floor')).view;
    expect(v.day.rows.map((r) => [r.id, r.tag, r.person])).toEqual([['run-b', 'done', { id: expect.any(String), name: 'ada' }]]);
    expect(v.day.now).toBeNull();
    expect(words(v)).toBe(`1 ran ${((x) => (x === 'yesterday' ? x : `on ${x}`))(dayText(then))}.`);
    expect(v.pager.next?.href).toBe('/floor?group=program');
    expect(v.groups[0]?.href).toBe(`/floor?day=${then}`);
    expect(v.earlier).toEqual([]);
    expect((await get('/floor?day=Tuesday')).status).toBe(400);
  });

  test("the Program picker holds only the programs the reader's own spaces sit under", async () => {
    const { page, other } = await seeded();
    const mine = (await page('/floor', 'floor')).view;
    expect(mine.programs.map((o) => [o.label, o.href])).toEqual([['Every program', '/floor'], ['Shop', '/floor?scope=shop']]);
    expect((await page('/floor', 'floor', other)).view.programs).toEqual([]);
  });

  test('every session has a lane: one with no item by what its person asked, an act as a mark, and a job apart (VANW-1387)', async () => {
    const { t, me, other, ws, agent, page } = await seeded();
    const run = (id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
    await t.ctx.db.query(
      `insert into job_installs (id, org_id, workspace_id, template, mode, trigger, installed_by, installed_at, position)
       select 'ins_1', org_id, id, 'close-shipped', 'workspace', '{"on":"hand"}'::jsonb, $2, now(), 1 from workspaces where slug = $1`,
      [ws.slug, me.principal.userId],
    );
    await beat(t.ctx, run('sess-1'), undefined);
    await nameRun(t.ctx, run('sess-1'), 'sess-1', 'Why is the checkout test flaky?');
    await note(t.ctx, run('sess-2'), 'ADA-1', 'The cache key leaves out the currency.', 'n1');
    await link(t.ctx, { ...run('job-ins_1-01'), background: { kind: 'routine', ref: 'ins_1' } }, 'ADA-2', { rel: 'relates', target: 'ADA-1' }, 'l1');
    const v = (await page('/floor', 'floor')).view;
    expect(words(v)).toBe('1 working, 1 idle, and 4 ran today. 1 job ran.');
    const by = new Map(v.day.rows.map((r) => [r.id, r]));
    expect([...by.keys()].sort()).toEqual(['run-a', 'run-b', 'sess-1', 'sess-2']);
    expect([by.get('sess-1')!.title, by.get('sess-1')!.key, by.get('sess-1')!.spans.length]).toEqual(['Why is the checkout test flaky?', undefined, 0]);
    expect(by.get('sess-2')!.marks.map((m) => m.words)).toEqual([expect.stringContaining('ADA-1')]);
    // A job's line is the routine by name, with the item it touched as its key.
    expect(v.day.jobs.map((r) => [r.id, r.job, r.title, r.key, r.marks.length])).toEqual([['job-ins_1-01', 'routine', 'close-shipped', 'ADA-2', 1]]);
    // Narrowed to a program, only what worked on its items is listed; and no other person sees a session that touched none.
    expect((await page('/floor?scope=shop', 'floor')).view.day.rows.map((r) => r.id).sort()).toEqual(['run-a', 'run-b', 'sess-2']);
    expect((await page('/floor', 'floor', other)).view.day.rows).toEqual([]);
    // Its page opens for its person.
    expect((await page('/runs/sess-1', 'run')).place).toBeDefined();
    expect((await t.app.request('/runs/sess-1', { headers: other.headers })).status).toBe(404);
  });

  test('a reader who sees none of its items sees no run and no agent', async () => {
    const { get, page, other, agent } = await seeded();
    const v = (await page('/floor', 'floor', other)).view;
    expect([runIds(v), v.day.rows, words(v)]).toEqual([[], [], 'No agent ran today.']);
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
