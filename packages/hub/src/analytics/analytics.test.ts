/** Analytics (VAN-3081): the counted facts are kept from the item log, read at every zoom over only what the reader may open, as text and on the tab. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { move } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { answerQuestion, ask } from '../tracking/questions.ts';
import { put } from '../tracking/write.ts';
import { dayOf } from '../day.ts';
import { weekStart } from '../insights/work-facts.ts';
import { refreshFacts, spans } from './count.ts';
import { gatherFacts } from '../insights/facts.ts';
import { analyticsOf, lensOf, zoomOf } from './read.ts';
import { analyticsThing } from './text.ts';

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada', { admin: false });
  const bob = await t.bearer('bob', { admin: false });
  const boss = await t.bearer('boss', { admin: true });
  const space = async (who: typeof ada, prefix: string): Promise<{ slug: string; id: string }> => {
    const ws = ((await t.json('/api/v1/workspaces', { headers: who.headers })).body['workspaces'] as { slug: string }[]).find((w) => w.slug.startsWith(who.principal.subject))!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
    return { slug: ws.slug, id: (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id };
  };
  const a = await space(ada, 'SW');
  const b = await space(bob, 'BW');
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'Payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  for (const w of [a, b]) await setWorkspaceScope(t.ctx.db, ada.principal.orgId, w.id, 'payments');
  const agentOf = async (who: typeof ada, run: string): Promise<Principal> => {
    const ag = await createAgent(t.ctx.db, { orgId: who.principal.orgId, userId: who.principal.userId, name: `${who.principal.subject}-agent`, client: 'claude-code', host: 'laptop-1' });
    return { ...who.principal, agent: { id: ag.id, label: `${who.principal.subject}-agent on laptop-1` }, surface: 'mcp', run };
  };
  return { t, ada, bob, boss, a, b, adaAgent: await agentOf(ada, 'run-ada-1'), bobAgent: await agentOf(bob, 'run-bob-1') };
}

/** An agent takes an item, starts it, and finishes it done. */
async function ship(t: Awaited<ReturnType<typeof seeded>>['t'], agent: Principal, key: string, n: string): Promise<void> {
  await claim(t.ctx, agent, key, undefined, `c-${n}`);
  await move(t.ctx, agent, key, { to: 'doing' }, `d-${n}`);
  await finish(t.ctx, agent, key, { move: 'done', run: { summary: 'Done.', proof: ['commit abc1234'], cost: { amount: 1.5, currency: 'USD' } } }, `f-${n}`);
}

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('analytics', () => {
  test('the facts count runs, items worked, shipped with claim to shipped, came back, asks, and approvals; a recount agrees', async () => {
    const { t, ada, bob, adaAgent } = await seeded();
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug like 'ada%'", [bob.principal.userId]);
    for (const [i, title] of ['Cache the prices', 'Read the cache', 'Retire the reports'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title, labels: { size: 'small' } }, `p${i}`);
    await ship(t, adaAgent, 'ADA-1', '1');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing', note: 'The cache misses.' }, 'r1');
    await claim(t.ctx, adaAgent, 'ADA-2', undefined, 'c2');
    await move(t.ctx, adaAgent, 'ADA-2', { to: 'doing' }, 'd2');
    await ask(t.ctx, adaAgent, 'ADA-2', 'Which region?', 'q2', { header: 'A question', why: 'The work waits on it.', words: true });
    await answerQuestion(t.ctx, ada.principal, 'ADA-2', { text: 'East.' }, 'a2');
    await claim(t.ctx, adaAgent, 'ADA-3', undefined, 'c3');
    await move(t.ctx, adaAgent, 'ADA-3', { to: 'doing' }, 'd3');
    await move(t.ctx, adaAgent, 'ADA-3', { to: 'review', note: 'Ready for a look.' }, 'f3');
    await move(t.ctx, bob.principal, 'ADA-3', { to: 'done' }, 'ok3');
    await refreshFacts(t.ctx.db, ada.principal.orgId);
    const facts = async (): Promise<string[]> => (await t.ctx.db.query<{ fact: string; ref: string; ms: boolean }>("select fact, coalesce(i.key, f.ref) as ref, f.value is not null as ms from work_facts f left join items i on i.id = f.item_id order by fact, ref")).map((r) => `${r.fact} ${r.ref}${r.ms ? ' timed' : ''}`);
    const first = await facts();
    expect(first).toEqual(['approval ADA-3 timed', 'ask ADA-2 timed', 'came-back ADA-1', 'run run-ada-1', 'shipped ADA-1 timed', 'shipped ADA-3 timed', 'spend ADA-1 timed', 'worked ADA-1', 'worked ADA-2', 'worked ADA-3']);
    // The nightly net recounts the same days and finds the same facts.
    await refreshFacts(t.ctx.db, ada.principal.orgId, { net: true });
    expect(await facts()).toEqual(first);
    const a = await analyticsOf(t.ctx, ada.principal, await zoomOf(t.ctx, ada.principal, '~'), lensOf(undefined));
    expect(a.totals).toMatchObject({ runs: 1, worked: 3, shipped: 2, cameBack: 1, asks: 1, approvals: 1 });
    expect(a.agents.map((r) => [r.name, r.machine, r.runs, r.shipped])).toEqual([['ada-agent', 'laptop-1', 1, 2]]);
    expect(a.bySize.map((k) => [k.address, k.sizes.map((s) => [s.size, s.n])])).toEqual([['ada/sw-work', [['small', 2]]]]);
    // The detectors read the same facts: the item that came back, and what its run cost.
    const f = await gatherFacts(t.ctx.db, ada.principal.orgId);
    expect(f.cameBack.map((x) => [x.item, x.times, x.agent])).toEqual([['ADA-1', 1, 'ada-agent on laptop-1']]);
    expect(f.spend.map((x) => [x.currency, x.amounts[x.amounts.length - 1], x.top[0]?.key])).toEqual([['USD', 1.5, 'ADA-1']]);
  });

  test("a member's counts never include a workspace they cannot open, at any zoom; the estate is for Platform admins and org readers", async () => {
    const { t, ada, bob, boss, b, adaAgent, bobAgent } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    for (const [i, title] of ['Bill the order', 'Send the receipt'].entries()) await put(t.ctx, bob.principal, { kind: 'BW', title }, `b${i}`);
    await ship(t, adaAgent, 'ADA-1', 'a1');
    await ship(t, bobAgent, 'BOB-1', 'b1');
    await ship(t, bobAgent, 'BOB-2', 'b2');
    const read = async (p: Principal, zoom: string, part?: string) => analyticsOf(t.ctx, p, await zoomOf(t.ctx, p, zoom), lensOf(part));
    // Both workspaces serve the scope payments; ada reads only her own.
    for (const zoom of ['~', 'payments']) expect((await read(ada.principal, zoom)).totals).toMatchObject({ runs: 1, shipped: 1 });
    expect((await read(bob.principal, 'payments')).totals).toMatchObject({ runs: 1, shipped: 2 });
    expect((await refusal(read(ada.principal, b.slug))).status).toBe(404);
    expect((await refusal(read(ada.principal, 'estate'))).status).toBe(403);
    const estate = await read(boss.principal, 'estate');
    expect(estate.totals).toMatchObject({ runs: 2, shipped: 3 });
    // An org reader reads the estate too, and changes nothing there.
    const carol = await t.bearer('carol', { admin: false });
    await t.ctx.db.query('update users set is_reader = true where id = $1', [carol.principal.userId]);
    expect((await read({ ...carol.principal, reader: true }, 'estate')).totals).toMatchObject({ runs: 2, shipped: 3 });
    expect(estate.workspaces.map((w) => w.shipped).sort()).toEqual([1, 2]);
    // An admin's own workspaces are theirs, not the estate.
    expect((await read(boss.principal, '~')).totals.shipped).toBe(0);
    // Once bob shares his workspace with ada she reads it too.
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'viewer' from workspaces where slug like 'bob%'", [ada.principal.userId]);
    expect((await read(ada.principal, '~')).totals).toMatchObject({ runs: 2, shipped: 3 });
    // Mine keeps her own runs and agents.
    expect((await read(ada.principal, '~', 'mine')).totals).toMatchObject({ runs: 1, shipped: 1 });
  });

  test('analytics/<zoom> answers as text with the calls that read on, and a breakdown read whole', async () => {
    const { t, ada, adaAgent } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', labels: { size: 'medium' } }, 'p1');
    await ship(t, adaAgent, 'ADA-1', '1');
    const week = weekStart(dayOf());
    const text = await analyticsThing(t.ctx, ada.principal, '~', undefined);
    const lines = text.split('\n');
    expect(lines[0]).toStartWith(`analytics/~#week:${week}: your workspaces, everyone, the week from`);
    expect(lines[1]).toContain('earlier: vantage_read analytics/~#week:');
    expect(lines[1]).toContain(`yours: vantage_read analytics/~#mine,week:${week}`);
    expect(text).toContain('- items shipped: 1 (+1 on the week before)');
    expect(text).toContain('- medium: 1 item, median');
    expect(text).toContain('- ada-agent on laptop-1: 1 run, 1 shipped');
    expect((await analyticsThing(t.ctx, ada.principal, '~', `mine,week:${week},agents`)).split('\n')).toContain('## By agent (1)');
    expect((await refusal(analyticsThing(t.ctx, ada.principal, '~', 'fortnight'))).status).toBe(400);
    const read = await t.json(`/api/v1/text/read?address=${encodeURIComponent('analytics/~')}`, { headers: ada.headers });
    expect(read.status).toBe(200);
  });

  test('the Analytics tab draws the same answer, with a zoom picker that offers the estate only to Platform admins', async () => {
    const { t, ada, boss, a, adaAgent } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', labels: { size: 'large' } }, 'p1');
    await ship(t, adaAgent, 'ADA-1', '1');
    const week = weekStart(dayOf());
    const page = await pageModel(t, `/w/${a.slug}?tab=analytics`, ada.headers, 'analytics');
    const v = page.view.analytics!;
    expect(page.view.work?.tabs.find((x) => x.current)?.label).toBe('Analytics');
    expect(v.sizes.map((k) => k.kind)).toEqual(['SW work']);
    expect(v.tables[0]!.rows.map((r) => r.name).join()).toContain('ada-agent');
    expect(v.whose.find((x) => x.text === 'Mine')?.href).toBe(`/w/${a.slug}?tab=analytics&p=mine%2Cweek%3A${week}`);
    expect(v.zooms.map((z) => z.href)).toEqual([`/w/${a.slug}?tab=analytics&p=week%3A${week}`, `/analytics/~?p=week%3A${week}`]);
    expect((await t.app.request('/analytics/estate', { headers: ada.headers })).status).toBe(403);
    const estate = await pageModel(t, '/analytics/estate', boss.headers, 'analytics');
    expect(estate.view.title).toBe('Analytics: the estate');
    expect(estate.view.analytics!.zooms.find((z) => z.on)?.text).toBe('Estate');
    const api = await t.json('/api/v1/analytics/~?p=mine', { headers: ada.headers });
    expect(api.status).toBe(200);
    expect(String(api.body['text'])).toStartWith(`analytics/~#mine,week:${week}: your workspaces, your own runs and agents`);
  });

  test("claim to shipped by size lists each kind's own sizes under that kind, in the kind's order, never one mixed list", async () => {
    const { t, ada, a, adaAgent } = await seeded();
    const yaml = 'title: SR work\nkind: { prefix: SR, name: Shop roadmap, base: work-item, labels: [{ name: size, type: choice, choices: [XS, S, M, L] }] }\nviews: []\n';
    expect((await t.json(`/api/v1/workspaces/${a.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    for (const [i, [kind, size]] of ([['SW', 'large'], ['SW', 'small'], ['SR', 'L'], ['SR', 'S'], ['SR', 'L']] as const).entries()) await put(t.ctx, ada.principal, { kind, title: `Item ${i}`, labels: { size } }, `p${i}`);
    for (const [i, key] of ['ADA-1', 'ADA-2', 'ADA-3', 'ADA-4', 'ADA-5'].entries()) await ship(t, adaAgent, key, String(i));
    const answer = await analyticsOf(t.ctx, ada.principal, await zoomOf(t.ctx, ada.principal, '~'), lensOf(undefined));
    expect(answer.bySize.map((k) => [k.address, k.sizes.map((s) => [s.size, s.n])])).toEqual([
      ['ada/sr-work', [['S', 1], ['L', 2]]],
      ['ada/sw-work', [['small', 1], ['large', 1]]],
    ]);
    const text = await analyticsThing(t.ctx, ada.principal, '~', undefined);
    expect(text).toContain('- Shop roadmap (ada/sr-work)\n  - S: 1 item, median');
    expect(text).toContain('- SW work (ada/sw-work)\n  - small: 1 item, median');
    expect(text).toContain('1 run, 5 shipped');
    expect(text).toContain('no waits');
    expect(text).not.toContain('0 waits');
  });

  test('a refresh recounts only the days new events fall on, and today', () => {
    expect(spans(['2026-11-03', '2026-11-01', '2026-11-02', '2026-11-05', '2026-11-02'])).toEqual([
      ['2026-11-01', '2026-11-04'],
      ['2026-11-05', '2026-11-06'],
    ]);
  });

  test('the estate zoom stays fast over a large estate', async () => {
    const { t, boss } = await seeded();
    const org = boss.principal.orgId;
    const spaces = 300;
    await t.ctx.db.query(`insert into workspaces (id, org_id, kind, name, slug, settings) select 'wsx' || g, $1, 'team', 'Team ' || g, 'team-' || g, '{}'::jsonb from generate_series(1, ${spaces}) g`, [org]);
    // About a year of facts for an estate of tens of thousands of items: 200,000 rows.
    await t.ctx.db.query(
      `insert into work_facts (org_id, day, fact, workspace_id, scope, item_id, user_id, agent_id, size, ref, value, unit)
       select $1, current_date - (g % 365), (array['run','worked','shipped','release','came-back','ask','approval','shipped'])[1 + g % 8], 'wsx' || (1 + g % ${spaces}), 'scope-' || (g % 40), 'item-' || (g % 80000), 'user-' || (g % 200), 'agent-' || (g % 60), (array['XS','S','M','L'])[1 + g % 4], 'ref-' || g, (g % 5000) * 60000.0, 'ms'
         from generate_series(1, 200000) g`,
      [org],
    );
    await refreshFacts(t.ctx.db, org);
    // Last week whole: the refresh counted today again from the log, which holds none of the fixture.
    const lastWeek = new Date(Date.parse(`${weekStart(dayOf())}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
    const started = performance.now();
    const a = await analyticsOf(t.ctx, boss.principal, await zoomOf(t.ctx, boss.principal, 'estate'), lensOf(`week:${lastWeek}`));
    const ms = performance.now() - started;
    expect(a.zoom.workspaces.length).toBeGreaterThan(spaces);
    expect(a.totals.shipped).toBeGreaterThan(500);
    expect(ms).toBeLessThan(500);
  });
});
