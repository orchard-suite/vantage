/** The Sprout room: the settings saved from a form into the same text, by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { personLimits, setPersonLimits } from '../revise/limits.ts';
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
    const view = async () => (await pageModel(t, '/admin/sprout/models/text', ada, 'admin-sprout')).view;
    const put = (body: unknown, headers = ada) => t.json('/api/v1/admin/sprout-settings', { method: 'PUT', headers, body: JSON.stringify(body) });
    // Records are on in the text, which the form does not hold; the form's save keeps them.
    const text = (await view()).settings.text.replace('mode: private', 'mode: records').replace(/readers: \[\]/, 'readers: [grace@example.com]');
    expect(JSON.stringify((await t.json('/api/v1/text/write', { method: 'POST', headers: ada, body: JSON.stringify({ writes: [{ address: 'sprout', text }] }) })).body)).toContain('saved');
    const read = (await view()).form;
    const body = { version: read.version, web: { on: false, allow: [], block: ['example.com'] }, desk_read: { on: true, usd_max: 0.5 }, limits: { daily_usd: 3, monthly_usd: 50, org_monthly_usd: 400 }, turns: { turn_usd: 1.5, turn_steps: 30, big_job_usd: 15, big_job_steps: 300 }, keep_days: 60, persona: 'default', skills: { workspaces: ['harbor'], chief: '' }, seat: { name: 'Bought helper', usd_month: 30, bought: 12, not_renewed: null } };
    expect((await put(body, other)).status).toBe(403);
    const saved = await put(body);
    expect([saved.status, saved.body['status']]).toEqual([200, 'saved']);
    const after = await view();
    expect([after.form.web.block, after.form.limits, after.form.keepDays, after.form.turns]).toEqual([['example.com'], { daily: 3, monthly: 50, org: 400 }, 60, { usd: 1.5, steps: 30, bigJobUsd: 15, bigJobSteps: 300 }]);
    expect(after.settings.text).toContain('grace@example.com');
    expect((await put(body)).status).toBe(409);
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from audit where what = 'sprout.settings.save'"))[0]!.n).toBeGreaterThanOrEqual(1);
  });

  test('one person\'s own limit leaves everyone\'s alone, never turns a person who is off back on, and is an admin\'s alone', async () => {
    const t = await room();
    const { ada, other } = t.made;
    const at = '/api/v1/admin/sprout/limits/people';
    const put = (body: unknown, headers = ada) => t.json(at, { method: 'PUT', headers, body: JSON.stringify(body) });
    const [grace] = await t.ctx.db.query<{ id: string; org_id: string; email: string }>('select id, org_id, email from users where email like $1', ['grace%']);
    const own = () => personLimits(t.ctx.db, grace!.org_id);
    expect((await put({ who: grace!.email, daily: 100, monthly: null }, other)).status).toBe(403);
    expect((await put({ who: grace!.email, daily: 100, monthly: null })).status).toBe(200);
    expect(await own()).toMatchObject([{ userId: grace!.id, dailyUsd: 100, blocked: false }]);
    expect((await t.json(`${at}/${grace!.id}`, { method: 'DELETE', headers: other })).status).toBe(403);
    expect((await t.json(`${at}/${grace!.id}`, { method: 'DELETE', headers: ada })).status).toBe(200);
    expect(await own()).toEqual([]);
    await setPersonLimits(t.ctx.db, grace!.org_id, grace!.id, grace!.id, { blocked: true });
    await put({ who: grace!.id, daily: 20, monthly: 200 });
    await t.json(`${at}/${grace!.id}`, { method: 'DELETE', headers: ada });
    expect(await own()).toMatchObject([{ blocked: true }]);
  });
});
