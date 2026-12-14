/** The Money room: one total across what the hub pays for, every budget as a meter, runs with no cost as defects, and the old addresses that open it. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { putBudget } from '../tracking/budget.ts';

async function hubWithRuns() {
  const t = await testApp();
  const me = await t.bearer('ada', { admin: true });
  await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Beacon' }) });
  await t.json('/api/v1/workspaces/beacon/documents', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Plan kind', yaml: 'title: Plan\nkind: { prefix: PLN, name: Plan, base: work-item }\nviews: []\n' }) });
  const item = (await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'k1' }, body: JSON.stringify({ kind: 'PLN', title: 'Ship it' }) })).body as { key: string };
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'beacon', client: 'claude-code', host: 'laptop' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'personal', name: 'beacon on laptop', agentId: agent.id });
  const run = (r: string, k: string) => ({ authorization: `Bearer ${plaintext}`, 'x-vantage-run': r, 'idempotency-key': k });
  await t.json(`/api/v1/items/${item.key}/hold`, { method: 'POST', headers: run('r1', 'k2'), body: JSON.stringify({ claim: 60 }) });
  await t.json(`/api/v1/items/${item.key}/release`, { method: 'POST', headers: run('r1', 'k3'), body: JSON.stringify({ run: { summary: 'Done.', proof: [], cost: { amount: 2.5, currency: 'USD' } } }) });
  await t.json(`/api/v1/items/${item.key}/hold`, { method: 'POST', headers: run('r2', 'k4'), body: JSON.stringify({ claim: 60 }) });
  await t.json(`/api/v1/items/${item.key}/release`, { method: 'POST', headers: run('r2', 'k5'), body: JSON.stringify({ run: { summary: 'Done again.', proof: [] } }) });
  return { t, me, agent, item };
}

describe('the Money room', () => {
  test('one total across agents, jobs, Sprout, and the hub model, each with its share', async () => {
    const { t, me } = await hubWithRuns();
    const m = (await pageModel(t, '/admin/money', me.headers, 'admin-money')).view.money;
    expect(m.total).toBe('$2.50');
    expect(m.sources.map((s) => [s.id, s.amount, s.share])).toEqual([
      ['agents', '$2.50', 100],
      ['jobs', '$0.00', 0],
      ['sprout', '$0.00', 0],
      ['model', '$0.00', 0],
    ]);
    expect(m.totalLine).toContain('1 piece of agent work reported no cost, so the total is short.');
  });

  test('every budget system shows as meters: model limits, caps, job budgets, load budgets, and initiative budgets', async () => {
    const { t, me, agent } = await hubWithRuns();
    await putBudget(t.ctx.db, me.principal.orgId, { subject: { agent: agent.id }, measure: 'money', amount: 2, currency: 'USD', span: 'month', setBy: me.principal.userId });
    await putBudget(t.ctx.db, me.principal.orgId, { subject: { house: true }, measure: 'money', amount: 10, currency: 'USD', span: 'month', setBy: me.principal.userId });
    expect((await t.json('/api/v1/admin/ai-limits', { method: 'PUT', headers: me.headers, body: JSON.stringify({ dailyUsd: null, monthlyUsd: 5, orgMonthlyUsd: 50 }) })).status).toBe(200);
    expect((await t.json('/api/v1/admin/load/budgets', { method: 'PUT', headers: me.headers, body: JSON.stringify({ calls: { '*': { warn: 1000 } } }) })).status).toBe(200);
    const m = (await pageModel(t, '/admin/money', me.headers, 'admin-money')).view.money;
    expect(m.budgets.map((g) => g.id)).toEqual(['model', 'caps', 'installs', 'load', 'outcomes']);
    const by = Object.fromEntries(m.budgets.map((g) => [g.id, g]));
    expect(by['model']!.meters[0]).toMatchObject({ name: 'The whole organization', used: '$0.00 of $50.00 this month', pct: 0, tone: 'ok' });
    expect(by['caps']!.meters.map((x) => [x.name, x.used, x.tone])).toEqual([
      ['Every agent in the house', '2.50 USD of 10 USD this month', 'ok'],
      ['beacon on laptop', '2.50 USD of 2 USD this month', 'bad'],
    ]);
    expect(by['caps']!.meters[1]!.pct).toBe(100);
    expect(by['load']!.meters[0]).toMatchObject({ name: 'Calls: Every one', tone: 'ok' });
    expect(by['load']!.meters[0]!.used).toContain('of 1,000 calls this hour, a warning only');
    expect(by['installs']!.none).toBe('No catalog meters the jobs.');
    expect(by['outcomes']!.none).toBe('No initiative has a budget.');
  });

  test('a run with no cost shows as a defect, with the agent that ran it and its last item', async () => {
    const { t, me, item } = await hubWithRuns();
    const u = (await pageModel(t, '/admin/money', me.headers, 'admin-money')).view.money.unpriced;
    expect(u.agents).toHaveLength(1);
    expect(u.agents[0]).toMatchObject({ agent: 'beacon on laptop', runs: '1 piece of work', key: item.key, href: `/w/beacon/work/${item.key}` });
    expect(u.line).toContain('1 piece of work by 1 agent ended in');
  });

  test('Agent spend and Model use open the Money room at their part, keeping the month', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const go = async (path: string) => (await t.app.request(path, { headers: me.headers, redirect: 'manual' })).headers.get('location');
    expect(await go('/admin/spend?months=12&month=2026-11')).toBe('/admin/money?month=2026-11&months=12#spend');
    expect(await go('/admin/revisions?month=2026-11')).toBe('/admin/money?month=2026-11#mu');
    expect(await go('/admin/spend')).toBe('/admin/money#spend');
    const reader = await t.bearer('sam');
    expect((await t.app.request('/admin/spend', { headers: reader.headers, redirect: 'manual' })).status).toBe(403);
  });
});
