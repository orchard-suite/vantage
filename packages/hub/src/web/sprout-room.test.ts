/** The Sprout room: the settings saved from a form into the same text, by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';

/** An admin, a person with no role, and the Harbor team space. */
const room = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Harbor', kind: 'team' }) });
  return { ada, other: (await t.bearer('grace')).headers };
});

describe('the Sprout room', () => {
  test('the form saves into the same text with the rest kept, refuses a form read before a change, and is an admin\'s alone', async () => {
    const t = await room({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' } });
    const { ada, other } = t.made;
    const view = async () => (await pageModel(t, '/admin/sprout?tab=settings', ada, 'admin-sprout')).view;
    const put = (body: unknown, headers = ada) => t.json('/api/v1/admin/sprout-settings', { method: 'PUT', headers, body: JSON.stringify(body) });
    // Records are on in the text, which the form does not hold; the form's save keeps them.
    const text = (await view()).settings.text.replace('mode: private', 'mode: records').replace(/readers: \[\]/, 'readers: [grace@example.com]');
    expect(JSON.stringify((await t.json('/api/v1/text/write', { method: 'POST', headers: ada, body: JSON.stringify({ writes: [{ address: 'sprout', text }] }) })).body)).toContain('saved');
    const read = (await view()).form;
    const body = { version: read.version, web: { on: false, allow: [], block: ['example.com'] }, desk_read: { on: true, usd_max: 0.5 }, limits: { daily_usd: 3, monthly_usd: 50, org_monthly_usd: 400 }, turns: { turn_usd: 1.5, turn_steps: 30, background_usd: 15, background_steps: 300 }, keep_days: 60, persona: 'default', skills: { workspaces: ['harbor'], chief: '' }, seat: { name: 'Bought helper', usd_month: 30, bought: 12, not_renewed: null } };
    expect((await put(body, other)).status).toBe(403);
    const saved = await put(body);
    expect([saved.status, saved.body['status']]).toEqual([200, 'saved']);
    const after = await view();
    expect([after.form.web.block, after.form.limits, after.form.keepDays, after.form.turns]).toEqual([['example.com'], { daily: 3, monthly: 50, org: 400 }, 60, { usd: 1.5, steps: 30, backgroundUsd: 15, backgroundSteps: 300 }]);
    expect(after.settings.text).toContain('grace@example.com');
    expect((await put(body)).status).toBe(409);
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from audit where what = 'sprout.settings.save'"))[0]!.n).toBeGreaterThanOrEqual(1);
  });
});
