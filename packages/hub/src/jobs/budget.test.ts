/** An install's budget (VAN-3119): an amount over a rolling window, set by its owner or an admin, answered on the runtime's read-back, and moved there from a monthly figure. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { seeded } from './fixture.ts';
import { installJob } from './install-write.ts';
import { rebuildInstall } from './install.ts';
import { windowMs } from './budget.ts';

describe('install budgets', () => {
  test('a window is whole days or hours, at most 90 days', () => {
    expect(windowMs('7d')).toBe(7 * 86_400_000);
    expect(windowMs('36h')).toBe(36 * 3_600_000);
    expect(windowMs('90d')).toBe(90 * 86_400_000);
    for (const bad of ['91d', '0d', '7', 'week', '1.5d', '-1d']) expect(windowMs(bad)).toBeUndefined();
  });

  test('an admin sets, raises, and takes off a budget, the runtime reads it back, and a bare monthly number is refused', async () => {
    const { t, ada } = await seeded();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    const minted = await t.json('/api/v1/tokens', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'runtime reader', kind: 'automation', workspace: 'shop-floor', role: 'viewer', agent: 'Graft' }) });
    const reader = { authorization: `Bearer ${minted.body['token'] as string}` };
    const back = async (): Promise<unknown> => (await t.json(`/api/v1/installs/${tidy.id}`, { headers: reader })).body['budget'];
    expect(await back()).toBeNull();
    const patch = (budget: unknown) => t.json(`/api/v1/installs/${tidy.id}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ budget }) });
    expect((await patch({ amount: 100, per: '7d' })).body).toMatchObject({ budget: { amount: 100, per: '7d' } });
    expect(await back()).toEqual({ amount: 100, per: '7d' });
    await patch({ amount: 20, per: '36h' });
    expect(await back()).toEqual({ amount: 20, per: '36h' });
    for (const bad of [25, { amount: 25 }, { amount: 25, per: '120d' }, { amount: -1, per: '7d' }, { amount: 5, per: '7d', currency: 'USD' }]) expect((await patch(bad)).status).toBe(400);
    expect(await back()).toEqual({ amount: 20, per: '36h' });
    await patch(null);
    expect(await back()).toBeNull();
    const { folded, stored } = await rebuildInstall(t.ctx.db, ada.principal.orgId, tidy.id);
    expect(folded).toEqual(stored!);
  });

  test('the migration turns a monthly budget into 30 days, on the row, its events, and a rule', async () => {
    const { t, ada } = await seeded();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', budget: { amount: 12, per: '7d' } });
    const db = t.ctx.db;
    // Put the install back as a hub before the migration kept it.
    await db.exec("alter table job_installs alter column budget type numeric using (budget ->> 'amount')::numeric");
    await db.query("update job_install_events set data = jsonb_set(data, '{budget}', to_jsonb(12)) where install_id = $1", [tidy.id]);
    await db.query("insert into job_rules (id, org_id, template, fit, settings, made_by) values ('rule-1', $1, 'tidy-up', 'team', $2, $3)", [ada.principal.orgId, JSON.stringify({ budget: 8, acts: 'suggest' }), ada.principal.userId]);
    await db.exec(readFileSync(join(import.meta.dir, '../../migrations/0125_install_budget_window.sql'), 'utf8'));
    const { folded, stored } = await rebuildInstall(db, ada.principal.orgId, tidy.id);
    expect(stored!.budget).toEqual({ amount: 12, per: '30d' });
    expect(folded).toEqual(stored!);
    expect((await db.query<{ settings: unknown }>("select settings from job_rules where id = 'rule-1'"))[0]!.settings).toEqual({ budget: { amount: 8, per: '30d' }, acts: 'suggest' });
  });
});
