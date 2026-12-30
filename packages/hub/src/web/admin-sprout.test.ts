/** Sprout's admin page (VAN-5042 point 19): its settings as text with every change audited, and use, spend, and health from counts alone. */
import { SHARED_HOST } from '../sprout/hosts.ts';
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { createConversation, deleteConversations, enqueue } from '../sprout/store.ts';
import { recordTurn } from '../sprout/usage.ts';
import { problemName } from './sprout-console/trouble.ts';
import { SPROUT_PAGES, SPROUT_UNDER } from './sprout-paths.ts';
import { actOf } from '../sprout/watch/act-name.ts';
import { foldTurns } from '../sprout/watch/fold.ts';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate, MIGRATIONS_DIR, readMigrations } from '../db/migrate.ts';
import { blankDatabase } from '../db/test-server.ts';
import { silentLogger } from '../log.ts';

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
    // Each answer is in its person's own counts once, however often the fold runs: the admins' one page adds these up.
    await foldTurns(t.ctx);
    expect(await t.ctx.db.query('select what, key, n, round(total::numeric, 3)::float8 as total from sprout_person_counts order by what, key')).toEqual([{ what: 'app', key: 'mail', n: 12, total: 6 }, { what: 'hub', key: 'hub', n: 9, total: 0.095 }, { what: 'model', key: 'claude-other', n: 1, total: 0.005 }, { what: 'model', key: 'claude-test', n: 8, total: 0.09 }]);
    const reader = await t.bearer('rae', { system: 'reader' });
    const id = (await t.ctx.db.query<{ id: string }>('select id from sprout_problems'))[0]!.id;
    const paths = ['', ...SPROUT_PAGES.map((x) => `/${x}`), ...Object.keys(SPROUT_UNDER).map((x) => `/${x}`), `/failures/${id}`, `/help/${owner.userId}`, '/voice/card/rules'];
    for (const path of paths) for (const headers of [admin, reader.headers]) expect([path, (await t.app.request(`/admin/sprout${path}`, { headers })).status]).toEqual([path, 200]);
    expect((await t.app.request('/api/v1/admin/sprout-use.csv', { headers: reader.headers })).status).toBe(200);
    expect((await t.json('/api/v1/admin/sprout/settings', { method: 'PATCH', headers: reader.headers, body: JSON.stringify({ set: { 'web.on': true } }) })).status).toBe(403);
  });

  test('one cause is one problem and one line, whichever call or door it broke, and a background job is never called people', async () => {
    const door = (path: string, tool = 'mcp__hub-person__call') => actOf(tool, { method: 'GET', path });
    expect([door('/api/v1/text/read'), door('/text/read', 'mcp__hub__call'), door('/text/read', 'mcp__grader__call'), actOf('mcp__plugin_vantage_vantage__vantage_read', {})].map((a) => `${a?.app}/${a?.act}`)).toEqual(Array(4).fill('vantage/vantage_read'));
    expect([['books', 'books_connection'], ['books-ask', 'ask'], ['mail', 'search']].map(([app, act]) => problemName({ app: app!, acts: [act!] }, (a) => a.replace('-', ' ')))).toEqual(['books connection', 'books ask', 'mail search']);
    const t = await hub();
    const { admin, owner } = t.made;
    const job = (await createConversation(t.ctx.db, owner, 'claude-test', SHARED_HOST)).id;
    await t.ctx.db.query("update sprout_conversation_rows set job_run = 'run_1' where id = $1", [job]);
    const acts = ['vantage_read', 'POST /items/{}/holds', 'POST /items/{}/notes'];
    const fail = (act: string) => ({ at: new Date(), app: 'vantage', act, kind: 'refused' as const, code: '400', fields: [], past: false });
    const turn = { ...owner, conversationId: job, model: 'claude-test', outcome: 'done' as const, tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.01 };
    for (let i = 0; i < 6; i++) await recordTurn(t.ctx.db, { ...turn, did: { acts: Object.fromEntries(acts.map((a) => [`vantage/${a}`, { calls: 2, errors: 1 }])), fails: acts.map(fail), parts: {}, again: false } });
    await foldTurns(t.ctx);
    const open = await t.ctx.db.query<{ app: string; kind: string; acts: string[] }>('select app, kind, acts from sprout_problems');
    expect(open.map((p) => [p.app, p.kind, [...p.acts].sort()])).toEqual([['vantage', 'refused', [...acts].sort()]]);
    const home = JSON.stringify((await pageModel(t, '/admin/sprout', admin, 'sprout-console')).view);
    expect(home.match(/1 time in 2/g)).toHaveLength(1);
    expect(home).toContain('Only background jobs hit it this week, 18 times.');
    // Fails read later may be older: the problem is dated from the first of them, back to when one like it last closed.
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    await t.ctx.db.query("insert into sprout_problems (id, org_id, app, kind, acts, state, began_at, last_at, closed_at) values ('shut', $1, 'vantage', 'refused', '{vantage_read}', 'closed', $2, $2, $3)", [owner.orgId, ago(6), ago(4)]);
    await recordTurn(t.ctx.db, { ...turn, did: { acts: { 'vantage/vantage_read': { calls: 2, errors: 2 } }, fails: [5, 3].map((d) => ({ ...fail('vantage_read'), at: ago(d) })), parts: {}, again: false } });
    await foldTurns(t.ctx);
    const began = (await t.ctx.db.query<{ at: Date }>("select began_at as at from sprout_problems where state <> 'closed'"))[0]!.at;
    expect(Math.round((Date.now() - new Date(began).getTime()) / 86_400_000)).toBe(3);
    // A second way it fails adds a problem, and still no second line for the app.
    await recordTurn(t.ctx.db, { ...turn, did: { acts: { 'vantage/vantage_find': { calls: 9, errors: 9 } }, fails: Array.from({ length: 9 }, () => ({ ...fail('vantage_find'), kind: 'down' as const })), parts: {}, again: false } });
    await foldTurns(t.ctx);
    expect(JSON.stringify((await pageModel(t, '/admin/sprout', admin, 'sprout-console')).view)).toContain('Vantage fails in 2 ways');
  });

  test("the migration folds each cause's many problems into its oldest, with its calls and their counts under one name", async () => {
    const before = mkdtempSync(join(tmpdir(), 'vantage-migrate-'));
    for (const m of readMigrations().filter((x) => x.name < '0370')) copyFileSync(join(MIGRATIONS_DIR, m.name), join(before, m.name));
    const db = await blankDatabase();
    await migrate(db, silentLogger, before);
    await db.query("insert into orgs (id, name, slug) values ('o', 'Acme', 'acme')");
    await db.query("insert into sprout_day_counts (org_id, day, what, key, n, total) values ('o', '2026-12-28', 'act', 'vantage/GET /api/v1/text/read', 3, 1), ('o', '2026-12-28', 'act', 'vantage/GET /text/read', 4, 2), ('o', '2026-12-28', 'act', 'vantage/vantage_read', 5, 0), ('o', '2026-12-28', 'act', 'mail/search', 2, 2), ('o', '2026-12-28', 'act', 'grader/GET /api/v1/text/read', 1, 1)");
    const problem = (id: string, app: string, act: string, kind: string, state: string, day: number) => db.query('insert into sprout_problems (id, org_id, app, act, kind, state, began_at, last_at, closed_at) values ($1, $2, $3, $4, $5, $6, $7, $7, $8)', [id, 'o', app, act, kind, state, `2026-12-${day}`, state === 'closed' ? `2026-12-${day}` : null]);
    await problem('p1', 'vantage', 'GET /api/v1/text/read', 'refused', 'fixing', 22);
    await problem('p2', 'vantage', 'GET /text/read', 'refused', 'open', 24);
    await problem('p3', 'vantage', 'POST /api/v1/items/{}/holds', 'refused', 'open', 23);
    await problem('p4', 'web', 'fetch', 'other', 'open', 23);
    await problem('p5', 'vantage', 'vantage_read', 'refused', 'closed', 20);
    await problem('p6', 'grader', 'GET /jobs/grades', 'refused', 'open', 26);
    await problem('p7', 'grader', 'GET /api/v1/jobs/grades', 'missing', 'open', 26);
    for (const id of ['p1', 'p2', 'p4', 'p6']) await db.query("insert into sprout_incidents (id, org_id, kind, what, says) values ('i' || $1, 'o', 'app', 'x/' || $1, $1)", [id]);
    await migrate(db, silentLogger);
    expect(await db.query('select key, n, total from sprout_day_counts order by key')).toEqual([{ key: 'mail/search', n: 2, total: 2 }, { key: 'vantage/vantage_read', n: 13, total: 4 }]);
    expect(await db.query('select id, state, acts from sprout_problems order by id')).toEqual([
      { id: 'p1', state: 'open', acts: ['GET /jobs/grades', 'POST /items/{}/holds', 'vantage_read'] },
      { id: 'p4', state: 'closed', acts: ['open_page'] },
      { id: 'p5', state: 'closed', acts: ['vantage_read'] },
      { id: 'p7', state: 'open', acts: ['GET /jobs/grades'] },
    ]);
    expect(await db.query('select says, what from sprout_incidents order by id')).toEqual([{ says: 'p1', what: 'vantage/refused' }, { says: 'p4', what: 'web/other' }]);
    await db.close();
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
