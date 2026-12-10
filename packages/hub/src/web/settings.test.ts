/** Settings under one nav: every page and admin section answers beside it, old addresses redirect, and the hub honors each preference it stores. */
import { describe, expect, test } from 'bun:test';
import { bootOf, frameOf, pageModel, spaceSettings, testApp } from '../testing.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { putBudget } from '../tracking/budget.ts';

const page = async (t: Awaited<ReturnType<typeof testApp>>, path: string, headers: Record<string, string>): Promise<{ status: number; html: string; location: string | null }> => {
  const r = await t.app.request(path, { headers, redirect: 'manual' });
  return { status: r.status, html: await r.text(), location: r.headers.get('location') };
};

describe('settings', () => {
  test('every settings page answers under the one nav, and every admin room under the rooms', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Beacon' }) });
    for (const path of ['/settings', '/settings/preferences', '/settings/notifications', '/settings/tokens', '/settings/spaces/beacon', '/admin/people-and-agents', '/admin/keys', '/admin/workspaces', '/admin/organization', '/admin/money', '/admin/connectors', '/admin/settings']) {
      const r = await page(t, path, { ...me.headers, [PAGE_HEADER]: '1' });
      expect(r.status, path).toBe(200);
      if (r.html.startsWith('{')) {
        // A page the app draws carries the nav in its model.
        const nav = (JSON.parse(r.html) as PageModel).settings;
        expect([path, path.startsWith('/admin') ? 'admin' in (nav?.on ?? {}) : nav?.spaces.map((s) => s.slug)]).toEqual([path, path.startsWith('/admin') ? true : ['beacon']]);
        continue;
      }
      expect(r.html, path).toContain('<nav class="st-nav" aria-label="Settings">');
      expect(r.html, path).toContain('Spaces you own');
      expect(r.html, path).toContain('href="/admin/money"');
    }
  });

  test('a person who is not an admin is refused the rooms and the Control room', async () => {
    const t = await testApp();
    await t.bearer('ada', { admin: true });
    const me = await t.bearer('sam');
    expect((await page(t, '/admin/money', me.headers)).status).toBe(403);
    expect((await page(t, '/hub', me.headers)).status).toBe(403);
    expect((await page(t, '/admin', me.headers)).status).toBe(403);
  });

  test('old addresses redirect: the account, the console search, and the workspace tabs that are settings now', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Beacon' }) });
    expect((await page(t, '/account', me.headers)).location).toBe('/settings/tokens');
    // Governance's rules are the Organization room's tab, and its approvals are Records and standards.
    expect((await page(t, '/governance', me.headers)).location).toBe('/admin/organization?tab=rules');
    expect((await page(t, '/admin/governance', me.headers)).location).toBe('/admin/records');
    expect((await page(t, '/admin/access?person=u1', me.headers)).location).toBe('/admin/organization?tab=access&person=u1');
    expect((await page(t, '/admin?q=bea', me.headers)).location).toBe('/admin/workspaces?q=bea');
    for (const [tab, at] of [['members', 'sp-members'], ['connectors', 'sp-connectors'], ['publications', 'sp-pubs'], ['settings', 'sp-general'], ['activity', 'sp-activity']]) {
      const r = await page(t, `/w/beacon?tab=${tab}`, me.headers);
      expect(r.status).toBe(301);
      expect(r.location).toBe(`/settings/spaces/beacon#${at}`);
    }
  });

  test("a space's settings list its members for an author and keep them from a reader", async () => {
    const t = await testApp();
    const owner = await t.bearer('ada');
    const reader = await t.bearer('sam');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Beacon' }) });
    await t.json('/api/v1/workspaces/beacon/grants', { method: 'POST', headers: owner.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: reader.principal.userId }) });
    const own = await pageModel(t, '/settings/spaces/beacon', owner.headers, 'space-settings');
    expect(own.view.members).toBeDefined();
    expect(own.settings?.sections.map((s) => s.id)).toContain('sp-members');
    const seen = await spaceSettings(t, 'beacon', reader.headers);
    expect(seen.members).toBeUndefined();
  });

  test('agent spend sums the costs runs report, by agent and by space', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Beacon' }) });
    await t.json('/api/v1/workspaces/beacon/documents', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Plan kind', yaml: 'title: Plan\nkind: { prefix: PLN, name: Plan, base: work-item }\nviews: []\n' }) });
    const item = (await t.json('/api/v1/items', { method: 'PUT', headers: { ...me.headers, 'idempotency-key': 'k1' }, body: JSON.stringify({ kind: 'PLN', title: 'Ship it' }) })).body as { key: string };
    const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'beacon', client: 'claude-code', host: 'laptop' });
    const { plaintext } = await createToken(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, kind: 'personal', name: 'beacon on laptop', agentId: agent.id });
    const run = { authorization: `Bearer ${plaintext}`, 'x-vantage-run': 'r1' };
    await t.json(`/api/v1/items/${item.key}/hold`, { method: 'POST', headers: { ...run, 'idempotency-key': 'k2' }, body: JSON.stringify({ claim: 60 }) });
    await t.json(`/api/v1/items/${item.key}/release`, { method: 'POST', headers: { ...run, 'idempotency-key': 'k3' }, body: JSON.stringify({ run: { summary: 'Done.', proof: [], cost: { amount: 2.5, currency: 'USD' } } }) });
    await putBudget(t.ctx.db, me.principal.orgId, { subject: { agent: agent.id }, measure: 'money', amount: 20, currency: 'USD', span: 'month', setBy: me.principal.userId });
    const spend = (await pageModel(t, '/admin/money', me.headers, 'admin-money')).view.spend;
    expect(spend.byAgent[0]).toMatchObject({ name: 'beacon on laptop', spent: '$2.50', budgets: [{ text: 'Budget 20 USD this month, and 2.50 USD is used', reached: false }] });
    expect(spend.bySpace.map((l) => [l.name, l.spent])).toEqual([['Beacon', '$2.50']]);
  });
});

describe('preferences the hub honors', () => {
  test('density, key hints, and the date form ride on the shell; a hidden rail place leaves the rail', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    const pick = (p: Awaited<ReturnType<typeof frameOf>>['shell']['prefs']) => [p['look.density'], p['keys.hints'], p['dates.form'], p['dates.clock'], p['rail.agents'], p['rail.library']];
    expect(pick((await frameOf(t, me.headers)).shell.prefs)).toEqual(['comfortable', true, 'relative', '12', 'show', 'show']);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'look.density': 'compact', 'keys.hints': false, 'dates.form': 'year', 'dates.clock': '24', 'rail.agents': 'hide', 'rail.library': 'hide' }) });
    expect(pick((await frameOf(t, me.headers)).shell.prefs)).toEqual(['compact', false, 'year', '24', 'hide', 'hide']);
  });

  test('a preference the person set is marked theirs, with a way back to the default', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'look.density': 'compact' }) });
    expect((await pageModel(t, '/settings/preferences', me.headers, 'prefs')).view.sources['look.density']).toBe('yours');
    const back = await t.json('/api/v1/me/prefs/look.density', { method: 'DELETE', headers: me.headers });
    expect(back.status).toBe(200);
    expect((back.body['prefs'] as Record<string, unknown>)['look.density']).toBe('comfortable');
    expect((await t.json('/api/v1/me/prefs/look.width', { method: 'DELETE', headers: me.headers })).status).toBe(400);
  });

  test('the start page opens the space a person picked when they come from outside the hub, and Today from inside it', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Beacon' }) });
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'start.page': 'space:beacon' }) });
    expect((await page(t, '/', { ...me.headers, 'sec-fetch-site': 'none' })).location).toBe('/w/beacon');
    expect((await page(t, '/', { ...me.headers, 'sec-fetch-site': 'same-origin' })).status).toBe(200);
  });

  test('names read as the person picked in rows', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    await t.ctx.db.query("update users set display_name = 'Ada Example' where id = $1", [me.principal.userId]);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'names.show': 'first' }) });
    const f = await frameOf(t, me.headers);
    expect([f.shell.prefs['names.show'], f.people['ada@example.com']]).toEqual(['first', 'Ada Example']);
  });

  test('a first run meets the Welcome until the person skips it', async () => {
    const t = await testApp();
    const me = await t.bearer('newcomer');
    expect(bootOf((await page(t, '/', me.headers)).html).page.view.kind).toBe('welcome');
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'welcome.seen': true }) });
    expect(bootOf((await page(t, '/', me.headers)).html).page.view.kind).toBe('start');
  });
});
