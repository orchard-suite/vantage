/** The Money room's total counts every priced run, and a run with no cost is named as a defect. */
import { describe, expect, test } from 'bun:test';
import { bare, pageModel } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';

describe('the Money room', () => {
  test('one total across what the hub pays for, short by each run that reported no cost, which is named with its item', async () => {
    const t = await bare();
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
    const m = (await pageModel(t, '/admin/money', me.headers, 'admin-money')).view.money;
    expect(m.total).toBe('$2.50');
    expect(m.sources.find((s) => s.id === 'agents')?.amount).toBe('$2.50');
    expect(m.unpriced.agents.map((a) => a.key)).toEqual([item.key]);
  });
});
