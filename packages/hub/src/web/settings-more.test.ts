/** The organization's default preferences, the time zone and week start, the rail's badges, the limits on agents, and the Overview's health. */
import { describe, expect, test } from 'bun:test';
import { settleModels, testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { readLayered } from '../prefs/repo.ts';
import { reached } from '../tracking/budget.ts';
import { journalTab, type JournalView } from './journal-page.ts';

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
    const page = await html(t, '/settings/preferences', sam.headers);
    expect(page).toContain('set for everyone');
    expect(page).toContain('data-pref-reset="dates.clock"');
    expect(page).toContain('data-density="compact"');
    const org = await html(t, '/settings/preferences?tier=organization', admin.headers);
    expect(org).toContain('data-pref-api="/api/v1/admin/prefs"');
    expect(org).toContain('data-pref-reset="look.density"');
    expect((await t.json('/api/v1/admin/prefs/look.density', { method: 'DELETE', headers: admin.headers })).status).toBe(200);
    expect((await readLayered(t.ctx.db, sam.principal.userId)).prefs['look.density']).toBe('comfortable');
  });
});

describe('time zone and week start', () => {
  test('a zone of the reader’s own rides on the shell; an unknown zone is refused', async () => {
    const t = await testApp();
    const me = await t.bearer('ada');
    expect((await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'time.zone': 'Mars/Olympus' }) })).status).toBe(400);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'time.zone': 'Europe/Berlin' }) });
    expect(await html(t, '/settings', me.headers)).toContain('data-zone="Europe/Berlin" data-own-zone');
  });

  test('a journal month starts on the picked day', () => {
    const v: JournalView = { slug: 'mine', writable: true, month: '2026-12', day: '2026-12-02', today: '2026-12-02', written: new Set<string>(), versions: [], state: { day: '2026-12-02', text: '', revision: '', head: undefined } };
    expect(journalTab(v, 'sunday')).toContain('<span aria-hidden="true">Su</span><span aria-hidden="true">Mo</span>');
    expect(journalTab(v, 'monday')).toContain('<span aria-hidden="true">Mo</span><span aria-hidden="true">Tu</span>');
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
  test('Floor counts the reader’s agents at work, Desk what waits on them; when badged hides an empty one', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const a = await agentAt(t, me);
    await t.json('/api/v1/me/prefs', { method: 'PUT', headers: me.headers, body: JSON.stringify({ 'rail.floor': 'badged', 'rail.desk': 'badged' }) });
    const before = await html(t, '/settings', me.headers);
    expect(before).not.toContain('data-rail="floor"');
    expect(before).not.toContain('data-rail="desk"');
    await t.json(`/api/v1/items/${a.key}/hold`, { method: 'POST', headers: a.run('r1'), body: JSON.stringify({ claim: 60 }) });
    const after = await html(t, '/settings', me.headers);
    expect(after).toContain('data-rail="floor"');
    expect(after).toContain('<span class="rb-badge" aria-label="1 of your agents at work">1</span>');
  });
});

describe('the Desk badge', () => {
  test("is the Desk queue's own All count, and moves with it", async () => {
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
      await call(bob.headers, 'POST', `/items/${key}/move`, { ask: `Is ${title} done?` });
    };
    await ask('Cache the prices', 'SW-1');
    await call(ada.headers, 'POST', `/workspaces/${ws.slug}/registries`, { prefix: 'SHOP', name: 'Shop decisions' });
    await call(bob.headers, 'POST', '/registries/SHOP/decisions', { title: 'Prices are cached', status: 'proposed', category: 3, decidedOn: '2026-11-20', context: 'Why.', decision: 'Prices are cached for a day.', consequences: 'What follows.' });
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com' };
    const both = async (): Promise<[number, number]> => {
      const page = await html(t, '/', browser);
      const desk = Number(/<h1><b data-count="all">(\d+)<\/b>/.exec(page)?.[1] ?? '0');
      const badge = Number(/<span class="rb-badge" aria-label="(\d+) wait on you">/.exec(page)?.[1] ?? '0');
      return [desk, badge];
    };
    // A first read, with no row yet, reads the sources; the worker builds the row for the next.
    const [desk, badge] = await both();
    expect(desk).toBeGreaterThanOrEqual(2);
    expect(badge).toBe(desk);
    await settleModels(t.ctx);
    expect(await both()).toEqual([desk, desk]);
    await ask('Warm the cache', 'SW-2');
    await settleModels(t.ctx);
    const [after, badgeAfter] = await both();
    expect(after).toBe(desk + 1);
    expect(badgeAfter).toBe(after);
    // Another page reads the same row; another person's change shows once the worker folds it.
    const railOn = async (path: string): Promise<number> => Number(/<span class="rb-badge" aria-label="(\d+) wait on you">/.exec(await html(t, path, browser))?.[1] ?? '0');
    expect(await railOn('/library')).toBe(after);
    await ask('Warm the plates', 'SW-3');
    expect(await railOn('/library')).toBe(after);
    await settleModels(t.ctx);
    expect(await railOn('/library')).toBe(after + 1);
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
    const page = await html(t, '/admin/spend', me.headers);
    expect(page).toContain('data-save-limits');
    expect(page).toContain('$6.00 of $3.00 this month, reached');
    const text = (await t.json('/api/v1/budgets', { headers: me.headers })).body['text'] as string;
    expect(text).toContain('- house: 3 USD a month');
  });
});

describe('the Overview', () => {
  test('says how the hub answers from what the process measures, and that request times are not kept here', async () => {
    const t = await testApp();
    const me = await t.bearer('ada', { admin: true });
    const page = await html(t, '/admin', me.headers);
    expect(page).toMatch(/Database \d+ ms/);
    expect(page).toContain('Response times go to the telemetry collector');
  });
});
