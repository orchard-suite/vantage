/** Sprout's admin page (VAN-5042 point 19): its settings as text with every change audited, and use, spend, and health from counts alone. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { createConversation, deleteConversations, enqueue } from '../sprout/store.ts';
import { recordTurn } from '../sprout/usage.ts';
import { monthKey } from '../day.ts';
import { CHIEF_OF_STAFF } from '../sprout/instructions.ts';

describe("Sprout's admin page", () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<TestApp['bearer']>>;
  let bob: Awaited<ReturnType<TestApp['bearer']>>;
  let slug: string;
  let conversation: string;

  beforeAll(async () => {
    t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' } });
    admin = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    slug = ((await t.json('/api/v1/workspaces', { headers: bob.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    const owner = { orgId: bob.principal.orgId, userId: bob.principal.userId };
    conversation = (await createConversation(t.ctx.db, owner, 'claude-test')).id;
    const tokens = { input: 100, output: 20, cacheRead: 300, cacheWrite: 0 };
    // One turn asked from a workspace's page, one from nowhere, and one cut short at a limit.
    const asked = await enqueue(t.ctx.db, conversation, 'hi', { page: { href: `/w/${slug}/shop`, title: 'Shop' } });
    await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-test', outcome: 'done', tokens, costUsd: 0.02, message: asked });
    await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-test', outcome: 'done', tokens, costUsd: 0.01 });
    await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-other', outcome: 'stopped', tokens, costUsd: 0.005, limit: 'cost' });
    await t.ctx.db.query("insert into sprout_skill_uses (id, org_id, namespace, name, conversation_id, user_id) values ('use_1', $1, 'estate', 'house-style', $2, $3)", [owner.orgId, conversation, owner.userId]);
  });
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('shows the chief of staff that ships with Vantage, and a copy saved as the estate\'s own skill becomes a choice for its slot', async () => {
    const before = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view.form.skills;
    expect(before.shipped).toBe(CHIEF_OF_STAFF);
    expect(before.chiefs).not.toContain('estate:chief-of-staff');
    const text = `---\nname: chief-of-staff\ndescription: Plans a person's day as their chief of staff, across every program they run.\n---\n\n${CHIEF_OF_STAFF}\n`;
    const r = await t.json('/api/v1/text/write', { method: 'POST', headers: admin.headers, body: JSON.stringify({ writes: [{ address: 'skills/estate/chief-of-staff', text }] }) });
    expect((r.body['results'] as { status: string }[])[0]!.status).toBe('saved');
    expect((await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view.form.skills.chiefs).toContain('estate:chief-of-staff');
  });

  test('is for admins only', async () => {
    expect((await t.app.request('/admin/sprout', { headers: bob.headers })).status).toBe(403);
    expect((await t.app.request('/api/v1/admin/sprout-use.csv', { headers: bob.headers })).status).toBe(403);
  });

  test('splits use and spend by person, workspace, model, and skill, by day and month, and counts health', async () => {
    const m = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    expect(m.use.total).toStartWith('$0.04 for 3 turns');
    expect(m.use.byPerson.map((r) => [r.name, r.turns])).toEqual([['bob', '3 turns']]);
    expect(m.use.byWorkspace.map((r) => [r.key === 'none' ? 'none' : 'ws', r.usd])).toEqual([
      ['ws', '$0.02'],
      ['none', '$0.02'],
    ]);
    expect(m.use.byModel.map((r) => r.name)).toEqual(['claude-test', 'claude-other']);
    expect(m.use.bySkill.map((s) => [s.name, s.uses])).toEqual([['estate:house-style', '1 use']]);
    expect(m.use.days).toHaveLength(1);
    expect(m.use.months.find((b) => b.current)?.href).toBe(`/admin/sprout?tab=use&month=${monthKey(new Date())}`);
    const health = Object.fromEntries(m.health.map((h) => [h.label, h.value]));
    expect(health).toMatchObject({ Turns: '3', 'Cut short': '1', Failed: '0', 'From the cache': '75%' });
    expect(m.runs[0]).toMatchObject({ value: 'A Claude subscription', tone: 'good' });
    expect(m.runs.find((f) => f.label === 'Conversations')).toMatchObject({ value: 'Private' });
    expect(m.powers.lacks).toContain('searching or reading the web');
  });

  test('exports the month as CSV, a line per day, person, workspace, and model', async () => {
    const csv = await (await t.app.request(`/api/v1/admin/sprout-use.csv?month=${monthKey(new Date())}`, { headers: admin.headers })).text();
    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('day,person,workspace,model,turns,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,usd');
    expect(lines.slice(1).map((l) => l.split(',').slice(2, 5))).toEqual([
      ['', 'claude-other', '1'],
      ['', 'claude-test', '1'],
      [slug, 'claude-test', '1'],
    ]);
  });

  test('reads no conversation: the numbers outlive the conversations they came from', async () => {
    const before = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    await deleteConversations(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId }, [conversation]);
    const after = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    expect(after.use).toEqual(before.use);
    expect(after.health.find((h) => h.label === 'Turns')).toEqual(before.health.find((h) => h.label === 'Turns'));
  });

  test('holds the settings as the text at sprout, and audits each change with what it was before', async () => {
    const m = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    expect(m.settings.address).toBe('sprout');
    expect(m.settings.text).toContain('keep_days: 90');
    expect(m.settings.text).toContain('org_monthly_usd: null');
    const text = m.settings.text.replace('keep_days: 90', 'keep_days: 30').replace('org_monthly_usd: null', 'org_monthly_usd: 500').replace(/monthly_usd: null/, 'monthly_usd: 50');
    const write = async (body: string) => (await t.json('/api/v1/text/write', { method: 'POST', headers: admin.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: body }] }) })).body['results'] as { status: string }[];
    expect((await write(text))[0]!.status).toBe('saved');
    expect((await write(text))[0]!.status).toBe('unchanged');
    const audit = await t.ctx.db.query<{ what: string; details: { before: unknown; after: unknown } }>("select what, details from audit where what in ('ai.limits.set', 'sprout.retention.set') order by what");
    expect(audit.map((a) => [a.what, a.details.before, a.details.after])).toEqual([
      ['ai.limits.set', { dailyUsd: 5, monthlyUsd: null, orgMonthlyUsd: null }, { dailyUsd: 5, monthlyUsd: 50, orgMonthlyUsd: 500 }],
      ['sprout.retention.set', 90, 30],
    ]);
    const again = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    expect(again.settings.text).toContain('keep_days: 30');
    expect(again.use.total).toContain('kept 30 days');
  });

  test('refuses limits that break their rule, and changes nothing', async () => {
    const m = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    const r = await t.json('/api/v1/text/write', { method: 'POST', headers: admin.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: m.settings.text.replace('org_monthly_usd: 500', 'org_monthly_usd: 10') }] }) });
    expect(JSON.stringify(r.body)).toContain('limits');
    expect((await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view.settings.text).toContain('org_monthly_usd: 500');
  });

  test('turns records on through the same text, by email, and opens the kept-conversations page to a reader alone', async () => {
    const m = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    expect(m.settings.text).toContain('mode: private');
    const write = async (body: string) => (await t.json('/api/v1/text/write', { method: 'POST', headers: admin.headers, body: JSON.stringify({ writes: [{ address: 'sprout', text: body }] }) })).body;
    const on = (readers: string) => m.settings.text.replace('mode: private', 'mode: records').replace(/readers: \[\]/, `readers: [${readers}]`).replace(/floor_days: 0/, 'floor_days: 365');
    expect(JSON.stringify(await write(on('nobody@example.com')))).toContain('nobody@example.com is nobody in this organization');
    expect(JSON.stringify(await write(on('bob@example.com')))).toContain('saved');
    const again = (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    expect(again.settings.text).toContain('bob@example.com');
    expect(again.runs.find((f) => f.label === 'Conversations')).toMatchObject({ value: 'Kept as records' });
    expect((await pageModel(t, '/sprout/records', bob.headers, 'sprout-records')).view).toMatchObject({ mode: 'records', reader: true });
    expect((await pageModel(t, '/sprout/records', admin.headers, 'sprout-records')).view).toMatchObject({ reader: false });
    expect((await t.app.request('/api/sprout/records?why=Audit', { headers: admin.headers })).status).toBe(403);
    expect((await t.app.request('/api/sprout/records?why=Audit', { headers: bob.headers })).status).toBe(200);
  });
  test("keeps the personas: each one's state, teams, live version, and every version, changed by the writes its buttons send", async () => {
    const view = async () => (await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout')).view;
    const write = async (address: string, text: string) => JSON.stringify((await t.json('/api/v1/text/write', { method: 'POST', headers: admin.headers, body: JSON.stringify({ writes: [{ address, text }] }) })).body);
    expect((await view()).personas.rows).toMatchObject([{ name: 'default', on: true, open: 'everyone', live: 'No text yet', isDefault: true, history: [] }]);
    // Add, then open it to one team: the header the page writes keeps the text.
    expect(await write('instructions/persona/engineer', '')).toContain('saved');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Harbor' }) });
    const team = (await view()).personas.teams.find((w) => w.name === 'Harbor');
    expect(team).toBeDefined();
    expect(await write('instructions/persona/engineer', `---\non: true\nteams: [${team!.slug}]\n---\n`)).toContain('saved');
    const engineer = (await view()).personas.rows.find((r) => r.name === 'engineer');
    expect(engineer).toMatchObject({ on: true, teams: [team!.slug], open: team!.name, isDefault: false, text: { address: 'instructions/persona/engineer' } });
    // Make it the default through the settings text.
    const m = await view();
    expect(await write('sprout', m.settings.text.replace(/^persona: .*$/m, 'persona: engineer'))).toContain('saved');
    expect((await view()).personas.rows.find((r) => r.name === 'engineer')?.isDefault).toBe(true);
    expect(await write('sprout', (await view()).settings.text.replace(/^persona: .*$/m, 'persona: default'))).toContain('saved');
  });
});
