/** The organization's default preferences, the time zone and week start, the rail's badges, the limits on agents, and the Overview's health. */
import { describe, expect, test } from 'bun:test';
import { bootOf, frameOf, pageModel, settleModels, testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { readLayered } from '../prefs/repo.ts';
import { reached } from '../tracking/budget.ts';

type App = Awaited<ReturnType<typeof testApp>>;
const html = async (t: App, path: string, headers: Record<string, string>): Promise<string> => (await t.app.request(path, { headers })).text();

describe('the organization default layer', () => {
  test("a person's own value wins, then the admin's default for everyone, then the built-in one, and each row says which", async () => {
    const t = await testApp();
    const admin = await t.bearer('ada', { admin: true });
    const sam = await t.bearer('sam');
    expect((await t.json('/api/v1/admin/prefs', { method: 'PUT', headers: sam.headers, body: JSON.stringify({ 'look.density': 'compact' }) })).status).toBe(403);
    expect((await t.json('/api/v1/admin/prefs', { method: 'PUT', headers: admin.headers, body: JSON.stringify({ 'look.density': 'compact', 'dates.clock': '24' }) })).status).toBe(200);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: sam.headers, body: JSON.stringify({ 'dates.clock': '12' }) });
    const l = await readLayered(t.ctx.db, sam.principal.userId);
    expect([l.prefs['look.density'], l.sources['look.density']]).toEqual(['compact', 'organization']);
    expect([l.prefs['dates.clock'], l.sources['dates.clock']]).toEqual(['12', 'yours']);
    expect(l.sources['names.show']).toBe('default');
    const page = (await pageModel(t, '/settings/preferences', sam.headers, 'prefs')).view;
    expect([page.tier, page.api, page.prefs['look.density'], page.sources['look.density'], page.sources['dates.clock']]).toEqual(['you', '/api/v1/me/prefs', 'compact', 'organization', 'yours']);
    const org = await pageModel(t, '/settings/preferences?tier=organization', admin.headers, 'prefs');
    expect([org.title, org.view.tier, org.view.api, org.view.sources['look.density'], org.view.sources['names.show']]).toEqual(['Default preferences', 'organization', '/api/v1/admin/prefs', 'organization', 'default']);
    expect(org.settings?.sections.map((s) => s.id)).toEqual(['start', 'inbox', 'today', 'mine', 'appearance', 'time', 'keys']);
    // Only an admin opens the organization's tier; anyone else reads their own.
    expect((await pageModel(t, '/settings/preferences?tier=organization', sam.headers, 'prefs')).view.tier).toBe('you');
    expect((await t.json('/api/v1/admin/prefs/look.density', { method: 'DELETE', headers: admin.headers })).status).toBe(200);
    expect((await readLayered(t.ctx.db, sam.principal.userId)).prefs['look.density']).toBe('comfortable');
  });
});

describe("Sprout's standing instructions", () => {
  test("are written on Preferences where the hub runs Sprout, on the reader's own tier, and ride on no page's frame", async () => {
    const t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
    // Ada signs in first, so she is the hub's admin.
    const ada = { 'x-forwarded-user': 'ada@example.com', origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    expect((await t.json('/api/v1/me/prefs', { method: 'PUT', headers: ada, body: JSON.stringify({ 'sprout.instructions': 'Answer in French.' }) })).status).toBe(200);
    const page = await pageModel(t, '/settings/preferences', ada, 'prefs');
    expect([page.view.sprout, page.view.prefs['sprout.instructions'], page.view.sources['sprout.instructions']]).toEqual([{ max: 4000, deskRead: false, personas: { open: ['default'], org: 'default' } }, 'Answer in French.', 'yours']);
    expect(page.settings?.sections.map((s) => s.id)).toEqual(['start', 'inbox', 'today', 'mine', 'appearance', 'time', 'keys', 'sprout', 'views', 'away']);
    const org = await pageModel(t, '/settings/preferences?tier=organization', ada, 'prefs');
    expect([org.view.tier, org.view.sprout, org.view.prefs['sprout.instructions']]).toEqual(['organization', undefined, '']);
    expect(org.settings?.sections.map((s) => s.id)).toEqual(['start', 'inbox', 'today', 'mine', 'appearance', 'time', 'keys']);
    expect((await frameOf(t, ada)).shell.prefs).not.toHaveProperty('sprout.instructions');
    // A hub with no model credential runs no Sprout, and shows no place to write to one.
    const bare = await testApp();
    const me = await bare.bearer('ada');
    const none = await pageModel(bare, '/settings/preferences', me.headers, 'prefs');
    expect(none.view.sprout).toBeUndefined();
    expect(none.settings?.sections.map((s) => s.id)).toEqual(['start', 'inbox', 'today', 'mine', 'appearance', 'time', 'keys', 'views', 'away']);
  });
});

describe('time zone and week start', () => {
  test('a zone of the reader’s own rides on the shell; an unknown zone is refused', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    expect((await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'time.zone': 'Mars/Olympus' }) })).status).toBe(400);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'time.zone': 'Europe/Berlin' }) });
    expect((await frameOf(t, me.headers)).shell.prefs['time.zone']).toBe('Europe/Berlin');
    expect((await pageModel(t, '/settings/preferences', me.headers, 'prefs')).view.zones).toContain('Europe/Berlin');
  });

});

/** An agent of the person, with a run header, and a kind to work in. */
async function agentAt(t: App, me: Awaited<ReturnType<App['bearer']>>): Promise<{ run: (n: string) => Record<string, string>; agentId: string; key: string }> {
  await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Beacon' }) });
  await t.json('/api/v1/workspaces/beacon/documents', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Plan kind', yaml: 'title: Plan\nkind: { prefix: PLN, name: Plan, base: work-item }\nviews: []\n' }) });
  const key = ((await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'k0' }, body: JSON.stringify({ kind: 'PLN', title: 'Ship it' }) })).body as { key: string }).key;
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'beacon', client: 'claude-code', host: 'laptop' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'personal', name: 'beacon on laptop', agentId: agent.id });
  return { run: (n) => ({ authorization: `Bearer ${plaintext}`, 'x-vantage-run': n, 'idempotency-key': `${n}-${Math.random()}` }), agentId: agent.id, key };
}

describe('rail badges', () => {
  test('Agents counts the reader’s agents at work, Inbox what waits on them; when badged hides an empty one', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const a = await agentAt(t, me);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'rail.agents': 'badged', 'rail.inbox': 'badged' }) });
    const before = await frameOf(t, me.headers);
    expect([before.shell.prefs['rail.agents'], before.shell.prefs['rail.inbox'], before.shell.badges]).toEqual(['badged', 'badged', { inbox: 0, agents: 0 }]);
    await t.json(`/api/v1/items/${a.key}/hold`, { method: 'POST', headers: a.run('r1'), body: JSON.stringify({ claim: 60 }) });
    expect((await frameOf(t, me.headers)).shell.badges.agents).toBe(1);
  });
});

describe('the Inbox badge', () => {
  test("is the Inbox queue's own count of asks, and moves with it", async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const bob = await t.bearer('bob');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' }) });
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
    const call = async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<void> => {
      const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}`);
    };
    const ask = async (title: string, key: string): Promise<void> => {
      await call(ada.headers, 'PUT', '/items', { kind: 'SW', title, owner: 'ada@example.com' });
      await call(bob.headers, 'POST', `/items/${key}/hold`, { person: 'me' });
      await call(bob.headers, 'POST', `/items/${key}/move`, { to: 'doing' });
      await call(bob.headers, 'POST', `/items/${key}/move`, { ask: `Is ${title} done?`, header: 'A question', why: 'The work waits on it.', words: true });
    };
    await ask('Cache the prices', 'ADA-1');
    await call(ada.headers, 'POST', `/workspaces/${ws.slug}/registries`, { prefix: 'SHOP', name: 'Shop decisions' });
    await call(bob.headers, 'POST', '/registries/SHOP/decisions', { title: 'Prices are cached', status: 'proposed', category: 3, decidedOn: '2026-11-20', context: 'Why.', decision: 'Prices are cached for a day.', consequences: 'What follows.' });
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com' };
    const both = async (): Promise<[number, number]> => {
      const { page, frame } = bootOf(await html(t, '/inbox', browser));
      if (page.view.kind !== 'desk') throw new Error(`the Inbox drew ${page.view.kind}`);
      return [page.view.desk.counts.all, frame.shell.badges.inbox];
    };
    // A first read, with no row yet, reads the sources; the worker builds the row for the next.
    const [desk, badge] = await both();
    expect(desk).toBeGreaterThanOrEqual(2);
    expect(badge).toBe(desk);
    await settleModels(t.ctx);
    expect(await both()).toEqual([desk, desk]);
    await ask('Warm the cache', 'ADA-2');
    await settleModels(t.ctx);
    const [after, badgeAfter] = await both();
    expect(after).toBe(desk + 1);
    expect(badgeAfter).toBe(after);
    // Another page reads the same row; another person's change shows once the worker folds it.
    const railOn = async (path: string): Promise<number> => bootOf(await html(t, path, browser)).frame.shell.badges.inbox;
    expect(await railOn('/library')).toBe(after);
    await ask('Warm the plates', 'ADA-3');
    expect(await railOn('/library')).toBe(after);
    await settleModels(t.ctx);
    expect(await railOn('/library')).toBe(after + 1);
    // A reader whose badge counts upkeep too sees the asks and the upkeep, on the Inbox and on every other page.
    await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Count the till', owner: 'ada@example.com', labels: { due: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) } });
    await settleModels(t.ctx);
    await call(ada.headers, 'PUT', '/me/prefs', { 'badge.counts': 'all' });
    const { page, frame } = bootOf(await html(t, '/inbox', browser));
    if (page.view.kind !== 'desk') throw new Error(`the Inbox drew ${page.view.kind}`);
    const { all, check } = page.view.desk.counts;
    expect(check).toBeGreaterThan(0);
    expect(frame.shell.badges.inbox).toBe(all + check);
    expect(await railOn('/library')).toBe(all + check);
  });
});

describe('limits on agents', () => {
  test("a person's limit and the house's cap stop a claim the way an agent's budget does, and Agent spend shows them", async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const a = await agentAt(t, me);
    await t.json(`/api/v1/items/${a.key}/hold`, { method: 'POST', headers: a.run('r1'), body: JSON.stringify({ claim: 60 }) });
    await t.json(`/api/v1/items/${a.key}/release`, { method: 'POST', headers: a.run('r1'), body: JSON.stringify({ run: { summary: 'Done.', proof: [], cost: { amount: 6, currency: 'USD' } } }) });
    expect((await t.json('/api/v1/admin/limits', { method: 'PUT', headers: me.headers, body: JSON.stringify({ people: [{ person: me.principal.userId, amount: 5, currency: 'USD' }] }) })).status).toBe(200);
    const hit = await reached(t.ctx.db, me.principal.orgId, { agentId: a.agentId, personId: me.principal.userId });
    expect(hit?.whose).toBe('person');
    const claim = await t.json(`/api/v1/items/${a.key}/hold`, { method: 'POST', headers: a.run('r2'), body: JSON.stringify({ claim: 60 }) });
    expect(claim.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(claim.body)).toContain('limit an admin set');
    await t.json('/api/v1/admin/limits', { method: 'PUT', headers: me.headers, body: JSON.stringify({ people: [{ person: me.principal.userId, amount: null }], house: { amount: 3, currency: 'USD' } }) });
    expect((await reached(t.ctx.db, me.principal.orgId, { agentId: a.agentId, personId: me.principal.userId }))?.whose).toBe('house');
    const spend = (await pageModel(t, '/admin/spend', me.headers, 'admin-spend')).view;
    expect(spend.limits.house).toEqual({ used: '$6.00 of $3.00 this month, reached', over: true, amount: 3, currency: 'USD' });
    const text = (await t.json('/api/v1/budgets', { headers: me.headers })).body['text'] as string;
    expect(text).toContain('- house: 3 USD a month');
  });
});

describe('the Overview', () => {
  test('says how the hub answers from what the process measures, and that request times are not kept here', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const health = (await pageModel(t, '/admin', me.headers, 'admin-overview')).view.health;
    expect(health.parts[0]?.text).toMatch(/^Database \d+ ms$/);
    expect(health.words).toBe('Every part answers');
  });
});
