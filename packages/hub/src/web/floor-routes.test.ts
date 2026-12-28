/** Builders' Today on Orchestrate (VAN-5017, VAN-5059): which sessions get a lane, and who may see a run or an agent. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world, type TestApp } from '../testing.ts';
import type { FloorView } from './floor-page.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { note, put } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { link } from '../tracking/link-write.ts';
import { beat, nameRun } from '../tracking/liveness.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** Ada's agent at work: run-a holds ADA-1, run-b finished ADA-2, a conversation that only sat open, one that only noted, and a routine's job. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const grace = await t.bearer('grace');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }, { id: 'yard', name: 'Yard', kind: 'program', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'shop');
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const run = (id: string): Principal => ({ ...ada.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
  await claim(t.ctx, run('run-a'), 'ADA-1', undefined, 'c1');
  await claim(t.ctx, run('run-b'), 'ADA-2', undefined, 'c2');
  await finish(t.ctx, run('run-b'), 'ADA-2', { run: { summary: 'Reads go through the cache.', proof: ['commit 4242abc'] } }, 'f1');
  await t.ctx.db.query(
    `insert into job_installs (id, org_id, workspace_id, template, mode, trigger, installed_by, installed_at, position)
     select 'ins_1', org_id, id, 'close-shipped', 'workspace', '{"on":"hand"}'::jsonb, $2, now(), 1 from workspaces where slug = $1`,
    [ws.slug, ada.principal.userId],
  );
  await beat(t.ctx, run('sess-1'), undefined);
  await nameRun(t.ctx, run('sess-1'), 'sess-1', 'Why is the checkout test flaky?');
  await note(t.ctx, run('sess-2'), 'ADA-1', 'The cache key leaves out the currency.', 'n1');
  await link(t.ctx, { ...run('job-ins_1-01'), background: { kind: 'routine', ref: 'ins_1' } }, 'ADA-2', { rel: 'relates', target: 'ADA-1' }, 'l1');
  return { ada: ada.headers, grace: grace.headers, agent: agent.id };
});

const lanes = (v: FloorView): string[] => v.day.rows.map((r) => r.id).sort();

/** The day as Orchestrate reads it, with the filters after `?`. */
async function today(t: TestApp, who: Record<string, string>, q = ''): Promise<FloorView> {
  const r = await t.json(`/orchestrate/today${q ? `?${q}` : ''}`, { headers: who });
  expect(r.status).toBe(200);
  return r.body as unknown as FloorView;
}

describe("Builders' Today", () => {
  test('a session has a lane once it claimed: a conversation has none, a job is apart, and owner and program narrow it (VANW-1416)', async () => {
    const t = await shop();
    const floor = async (q = '') => today(t, t.made.ada, q);
    const v = await floor();
    expect(v.day.rows.map((r) => [r.id, r.key, r.state, r.claimed])).toEqual([['run-a', 'ADA-1', 'working', true], ['run-b', 'ADA-2', 'finished', false]]);
    expect(v.day.jobs.map((r) => [r.id, r.job, r.title, r.key])).toEqual([['job-ins_1-01', 'routine', 'close-shipped', 'ADA-2']]);
    expect(lanes(await floor('scope=shop'))).toEqual(['run-a', 'run-b']);
    expect(lanes(await floor('scope=yard'))).toEqual([]);
    expect(lanes(await floor('owner=me'))).toEqual(['run-a', 'run-b']);
  });

  test("a session with no claim shows to its own person and to nobody else: a reader who sees none of its items sees no lane, no agent, no conversation, and no program", async () => {
    const t = await shop();
    expect((await today(t, t.made.ada)).day.rows.find((r) => r.id === 'run-b')?.claimed).toBe(false);
    const v = await today(t, t.made.grace);
    expect([v.day.rows, v.day.jobs, v.earlier, v.programs]).toEqual([[], [], [], []]);
    // Not even when Grace asks for everyone's.
    for (const q of ['', '?owner=all']) expect((await pageModel(t, `/settings/agents${q}`, t.made.grace, 'agents')).view).toMatchObject({ none: true, computers: [], apps: [], helpers: [], others: [] });
    const [mine] = (await pageModel(t, '/settings/agents', t.made.ada, 'agents')).view.computers;
    expect([mine?.title, mine?.status, mine?.work.holds, mine?.when]).toEqual(['laptop-1', 'working', ['ADA-1'], 'Now']);
    for (const path of [`/agents/${t.made.agent}`, '/runs/sess-1', '/runs/run-a']) expect([path, (await t.app.request(path, { headers: t.made.grace })).status]).toEqual([path, 404]);
    expect((await t.app.request('/runs/sess-1', { headers: t.made.ada })).status).toBe(200);
  });

  test('an old Agents address opens who is at work now on Orchestrate, with the same narrowing', async () => {
    const t = await shop();
    const at = async (path: string) => (await t.app.request(path, { headers: t.made.ada })).headers.get('location');
    expect(await at('/floor?owner=me')).toBe('/orchestrate?owner=me&tab=plans&at=now');
    expect(await at('/floor?space=shop&day=2026-01-02')).toBe('/w/shop/orchestrate?day=2026-01-02&tab=plans&at=now');
    // The day's own links stay on the page they sit on.
    expect((await today(t, t.made.ada, 'at=/orchestrate&mode=ours')).groups[1]?.href).toBe('/orchestrate?mode=ours&tab=plans&at=now&group=program');
  });
});
