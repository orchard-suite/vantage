/** Sprout's admin page (VAN-5042 point 19): its settings as text with every change audited, and use, spend, and health from counts alone. */
import { SHARED_HOST } from '../sprout/hosts.ts';
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { createConversation, deleteConversations, enqueue } from '../sprout/store.ts';
import { recordTurn } from '../sprout/usage.ts';
import { SPROUT_PAGES, SPROUT_UNDER } from './sprout-paths.ts';
import { foldTurns } from '../sprout/watch/fold.ts';

/** An admin, and a person with one conversation of three turns: one asked from a space's page, one from nowhere, one cut short at a limit. */
const used = world(async (t) => {
  const admin = await t.bearer('ada', { admin: true });
  const grace = await t.bearer('grace');
  const slug = ((await t.json('/api/v1/workspaces', { headers: grace.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const owner = { orgId: grace.principal.orgId, userId: grace.principal.userId };
  const conversation = (await createConversation(t.ctx.db, owner, 'claude-test', SHARED_HOST)).id;
  const tokens = { input: 100, output: 20, cacheRead: 300, cacheWrite: 0 };
  const asked = await enqueue(t.ctx.db, conversation, 'hi', { page: { href: `/w/${slug}/shop`, title: 'Shop' } });
  await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-test', outcome: 'done', tokens, costUsd: 0.02, message: asked });
  await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-test', outcome: 'done', tokens, costUsd: 0.01 });
  await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-other', outcome: 'stopped', tokens, costUsd: 0.005, limit: 'cost' });
  await foldTurns(t.ctx);
  return { admin: admin.headers, grace: grace.headers, owner, conversation };
});
const hub = () => used({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' } });

describe("Sprout's admin page", () => {
  test('is for admins only, and records mode opens the kept conversations to the reader it names alone', async () => {
    const t = await hub();
    const { admin, grace } = t.made;
    expect((await t.app.request('/admin/sprout', { headers: grace })).status).toBe(403);
    expect((await t.app.request('/api/v1/admin/sprout-use.csv', { headers: grace })).status).toBe(403);
    const text = (await pageModel(t, '/admin/sprout/models/text', admin, 'admin-sprout')).view.settings.text;
    const write = async (body: string) => JSON.stringify((await t.json('/api/v1/text/write', { method: 'POST', headers: admin, body: JSON.stringify({ writes: [{ address: 'sprout', text: body }] }) })).body);
    const on = (readers: string) => text.replace('mode: private', 'mode: records').replace(/readers: \[\]/, `readers: [${readers}]`).replace(/floor_days: 0/, 'floor_days: 365');
    expect(await write(on('nobody@example.com'))).toContain('nobody@example.com is nobody in this organization');
    expect(await write(on('grace@example.com'))).toContain('saved');
    expect((await pageModel(t, '/sprout/records', grace, 'sprout-records')).view).toMatchObject({ mode: 'records', reader: true });
    expect((await pageModel(t, '/sprout/records', admin, 'sprout-records')).view).toMatchObject({ reader: false });
    expect((await t.app.request('/api/sprout/records?why=Audit', { headers: admin })).status).toBe(403);
    expect((await t.app.request('/api/sprout/records?why=Audit', { headers: grace })).status).toBe(200);
  });

  test('audits each change to the settings with what it was before, and refuses limits that break their rule, changing nothing', async () => {
    const t = await hub();
    const { admin } = t.made;
    const settings = async () => (await pageModel(t, '/admin/sprout/models/text', admin, 'admin-sprout')).view.settings.text;
    const write = async (body: string) => (await t.json('/api/v1/text/write', { method: 'POST', headers: admin, body: JSON.stringify({ writes: [{ address: 'sprout', text: body }] }) })).body;
    const text = (await settings()).replace('keep_days: 90', 'keep_days: 30').replace('org_monthly_usd: null', 'org_monthly_usd: 500').replace(/monthly_usd: null/, 'monthly_usd: 50');
    expect(((await write(text))['results'] as { status: string }[])[0]!.status).toBe('saved');
    expect(((await write(text))['results'] as { status: string }[])[0]!.status).toBe('unchanged');
    const audit = await t.ctx.db.query<{ what: string; details: { before: unknown; after: unknown } }>("select what, details from audit where what in ('ai.limits.set', 'sprout.retention.set') order by what");
    expect(audit.map((a) => [a.what, a.details.before, a.details.after])).toEqual([
      ['ai.limits.set', { dailyUsd: 5, monthlyUsd: null, orgMonthlyUsd: null }, { dailyUsd: 5, monthlyUsd: 50, orgMonthlyUsd: 500 }],
      ['sprout.retention.set', 90, 30],
    ]);
    expect(JSON.stringify(await write(text.replace('org_monthly_usd: 500', 'org_monthly_usd: 10')))).toContain('limits');
    expect(await settings()).toContain('org_monthly_usd: 500');
  });

  test('opens a problem and a person, and gives a System reader every page and no act', async () => {
    const t = await hub();
    const { admin, owner, conversation } = t.made;
    for (let i = 0; i < 6; i++) await recordTurn(t.ctx.db, { ...owner, conversationId: conversation, model: 'claude-test', outcome: 'done', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01, did: { acts: { 'mail/search': { calls: 2, errors: 1 } }, fails: [{ at: new Date(), app: 'mail', act: 'search', kind: 'refused', code: '400', fields: [], past: false }], parts: {}, again: false } });
    await foldTurns(t.ctx);
    const reader = await t.bearer('rae', { system: 'reader' });
    const id = (await t.ctx.db.query<{ id: string }>('select id from sprout_problems'))[0]!.id;
    const paths = ['', ...SPROUT_PAGES.map((x) => `/${x}`), ...Object.keys(SPROUT_UNDER).map((x) => `/${x}`), `/failures/${id}`, `/help/${owner.userId}`, '/voice/card/rules'];
    for (const path of paths) for (const headers of [admin, reader.headers]) expect([path, (await t.app.request(`/admin/sprout${path}`, { headers })).status]).toEqual([path, 200]);
    expect((await t.app.request('/api/v1/admin/sprout-use.csv', { headers: reader.headers })).status).toBe(200);
    expect((await t.json('/api/v1/admin/sprout/settings', { method: 'PATCH', headers: reader.headers, body: JSON.stringify({ set: { 'web.on': true } }) })).status).toBe(403);
  });

  test("a chief of staff's turns are told apart from every other chat's, in the page and the export, though the chat is deleted", async () => {
    const t = await hub();
    const { admin, owner } = t.made;
    for (let i = 0; i < 5; i++) {
      const who = { orgId: owner.orgId, userId: (await t.bearer(`chief${i}`)).principal.userId };
      const chief = (await createConversation(t.ctx.db, who, 'claude-test', SHARED_HOST)).id;
      await t.ctx.db.query('update sprout_conversation_rows set day = current_date where id = $1', [chief]);
      const turn = { ...who, model: 'claude-test', outcome: 'done' as const, tokens: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0 } };
      await recordTurn(t.ctx.db, { ...turn, conversationId: chief, costUsd: 2 });
      await recordTurn(t.ctx.db, { ...turn, conversationId: (await createConversation(t.ctx.db, who, 'claude-test', SHARED_HOST)).id, costUsd: 1 });
      await deleteConversations(t.ctx.db, who, [chief]);
    }
    const page = JSON.stringify((await pageModel(t, '/admin/sprout/cost', admin, 'sprout-console')).view);
    expect(page).toContain('The chief gave 5 of the 13 answers.');
    expect(page).toContain('$10.00');
    expect(await (await t.app.request('/api/v1/admin/sprout-use.csv', { headers: admin })).text()).toMatch(/,chief,1,/);
    // Those who used it and have it no more are not among "used it" of the people who have it.
    await t.json('/api/v1/admin/sprout/everyone-else', { method: 'PUT', headers: admin, body: JSON.stringify({ when: 'never' }) });
    expect(JSON.stringify((await pageModel(t, '/admin/sprout', admin, 'sprout-console')).view)).toContain('"0 of 0"');
  });

  test('reads no conversation: the numbers outlive the conversations they came from', async () => {
    const t = await hub();
    const { admin, owner, conversation } = t.made;
    const numbers = async () => JSON.stringify([(await pageModel(t, '/admin/sprout/cost', admin, 'sprout-console')).view, (await pageModel(t, '/admin/sprout/service', admin, 'sprout-console')).view]);
    const before = await numbers();
    expect(before).toContain('3 this month');
    await deleteConversations(t.ctx.db, owner, [conversation]);
    expect(await numbers()).toBe(before);
  });
});
