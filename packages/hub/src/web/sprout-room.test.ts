/** The Sprout room: its tabs, the settings saved from a form into the same text, the instruction layers as one stack, and Sprout's tools folded in. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';

describe('the Sprout room', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  let bob: Awaited<ReturnType<TestApp['bearer']>>;
  const room = async (path: string) => (await pageModel(t, path, ada.headers, 'admin-sprout')).view;
  const put = (body: unknown) => t.json('/api/v1/admin/sprout-settings', { method: 'PUT', headers: ada.headers, body: JSON.stringify(body) });
  const write = (address: string, text: string) => t.json('/api/v1/text/write', { method: 'POST', headers: ada.headers, body: JSON.stringify({ writes: [{ address, text }] }) });

  beforeAll(async () => {
    t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' } });
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Harbor', kind: 'team' }) });
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('opens on its overview, with a tab for each part', async () => {
    const m = await room('/admin/sprout');
    expect([m.tab, m.tabs.map((x) => x.id)]).toEqual(['overview', ['overview', 'settings', 'instructions', 'personas', 'tools', 'use']]);
    expect((await room('/admin/sprout?month=2026-11')).tab).toBe('use');
  });

  test('the form reads the settings, saves into the same text with the rest kept, and refuses a form read before a change', async () => {
    const f = (await room('/admin/sprout?tab=settings')).form;
    expect([f.web.on, f.deskRead.on, f.keepDays, f.persona, f.skills.teams.map((x) => x.slug)]).toEqual([false, false, 90, 'default', ['harbor']]);
    // Records are on in the text, which the form does not hold; the form's save keeps them.
    const text = (await room('/admin/sprout?tab=settings')).settings.text.replace('mode: private', 'mode: records').replace(/readers: \[\]/, 'readers: [bob@example.com]');
    expect(JSON.stringify((await write('sprout', text)).body)).toContain('saved');
    const read = (await room('/admin/sprout?tab=settings')).form;
    expect(read.kept).toContain('Conversations are kept as records.');
    const body = { version: read.version, web: { on: false, allow: [], block: ['example.com'] }, desk_read: { on: true, usd_max: 0.5 }, limits: { daily_usd: 3, monthly_usd: 50, org_monthly_usd: 400 }, turns: { turn_usd: 1.5, turn_steps: 30, background_usd: 15, background_steps: 300 }, keep_days: 60, persona: 'default', skills: { workspaces: ['harbor'], chief: '' }, seat: { name: 'Bought helper', usd_month: 30, bought: 12, not_renewed: null } };
    const saved = await put(body);
    expect([saved.status, saved.body['status']]).toEqual([200, 'saved']);
    const after = await room('/admin/sprout?tab=settings');
    expect([after.form.web.block, after.form.deskRead, after.form.limits, after.form.keepDays, after.form.skills.workspaces, after.form.seat]).toEqual([['example.com'], { on: true, usdMax: 0.5 }, { daily: 3, monthly: 50, org: 400 }, 60, ['harbor'], { name: 'Bought helper', usdMonth: 30, bought: 12, notRenewed: null }]);
    expect(after.settings.text).toContain('bob@example.com');
    // What one turn may spend is Sprout's now (VAN-2034), saved into the hub's policy.
    expect(after.form.turns).toEqual({ usd: 1.5, steps: 30, backgroundUsd: 15, backgroundSteps: 300 });
    expect((await put(body)).status).toBe(409);
    const audit = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from audit where what = 'sprout.settings.save'");
    expect(audit[0]!.n).toBeGreaterThanOrEqual(2);
    expect((await t.json('/api/v1/admin/sprout-settings', { method: 'PUT', headers: bob.headers, body: JSON.stringify({ ...body, version: after.form.version }) })).status).toBe(403);
  });

  test('the instruction layers stand as one stack, top to bottom, each with its version and reach', async () => {
    await write('instructions/harbor', 'Answer in short lines.');
    const s = (await room('/admin/sprout?tab=instructions')).stack;
    expect(s.map((l) => l.id)).toEqual(['kernel', 'estate', 'persona-default', 'ws-harbor', 'person']);
    expect(s.find((l) => l.id === 'ws-harbor')).toMatchObject({ title: 'Workspace: Harbor', version: expect.stringMatching(/^Version 1, \d{4}-\d{2}-\d{2}$/), tone: 'info' });
    await write('instructions', 'Say who you are first.');
    expect((await room('/admin/sprout?tab=instructions')).stack.find((l) => l.id === 'estate')).toMatchObject({ version: expect.stringMatching(/^Version \d+, live since /), reach: 'Every conversation, from the next one that starts', tone: 'good' });
  });

  test("Sprout's tools are its tools tab, and the old address opens it", async () => {
    const m = await room('/admin/sprout?tab=tools');
    expect(m.toolsPage?.notes.length).toBeGreaterThan(0);
    expect((await room('/admin/sprout')).toolsPage).toBeUndefined();
    const old = await t.app.request('/admin/tools', { headers: ada.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/admin/sprout?tab=tools']);
  });
});
