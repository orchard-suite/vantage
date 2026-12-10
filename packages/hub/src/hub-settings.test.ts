/** The hub's own settings (VAN-5048 point 4): set in the Hub settings room or at `hub/settings`, read by every reader in place of the deployment's, and shown with who a change touches before it saves. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from './testing.ts';
import { agent } from './mcp/testing.ts';
import { readDesk } from './desk/read.ts';
import { hubPolicy, settingsOf, type HubSettings } from './hub-settings.ts';

type Bearer = Awaited<ReturnType<TestApp['bearer']>>;

describe('Hub settings', () => {
  let t: TestApp;
  let ada: Bearer;
  let bob: Bearer;
  let base: HubSettings;
  const url = '/api/v1/admin/hub-settings';
  const put = (who: Bearer, body: unknown) => t.json(url, { method: 'PUT', headers: who.headers, body: JSON.stringify(body) });
  const gates = async (): Promise<string[]> => (await readDesk(t.ctx, ada.principal, (s) => s)).desk.rows.filter((r) => r.form === 'gate').map((r) => r.title);

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    const harbor = ((await t.json('/api/v1/workspaces', { headers: bob.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await t.json(`/api/v1/workspaces/${harbor}/connectors`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name: 'Inbound', connector: 'push', clientId: 'c-one' }) })).body['approval']).toBe('pending');
    base = settingsOf(t.ctx.config);
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test("follows the deployment until an admin sets a value, and holds only what differs from it", async () => {
    expect(await hubPolicy(t.ctx, ada.principal.orgId)).toMatchObject({ CONNECTOR_APPROVAL: false, RETENTION_VERSIONS: t.ctx.config.RETENTION_VERSIONS });
    const read = await t.json(url, { headers: ada.headers });
    expect(read.body).toMatchObject({ settings: base, follows: expect.arrayContaining(['CONNECTOR_APPROVAL', 'SPROUT_TURN_USD']) });
    expect((await t.json(url, { headers: bob.headers })).status).toBe(403);
  });

  test('a change that reaches connectors shows who it touches first, and saves nothing until it is sent again', async () => {
    const on = { ...base, approvals: { ...base.approvals, connectors: true } };
    const dry = await put(ada, { settings: on, dry: true });
    expect(dry.body).toEqual({ touches: [{ what: 'Connectors', line: '1 connector no admin approved stop sending until one does: Inbound.' }], changed: ['CONNECTOR_APPROVAL'] });
    expect((await hubPolicy(t.ctx, ada.principal.orgId)).CONNECTOR_APPROVAL).toBe(false);
    expect(await gates()).toEqual([]);

    const saved = await put(ada, { settings: on });
    expect(saved.body['changed']).toEqual(['CONNECTOR_APPROVAL']);
    expect(saved.body['message']).toContain('approvals.connectors changed');
    // The Desk reads the hub's value now, not the deployment's.
    expect(await gates()).toEqual(['Inbound reads nothing until an admin approves it.']);
    const audit = await t.ctx.db.query<{ details: Record<string, unknown> }>("select details from audit where what = 'hub.settings'");
    expect(audit.map((a) => a.details)).toEqual([{ before: { CONNECTOR_APPROVAL: false }, after: { CONNECTOR_APPROVAL: true } }]);
    expect((await put(bob, { settings: base })).status).toBe(403);
    await put(ada, { settings: base });
    expect(await gates()).toEqual([]);
  });

  test("Sprout's caps say who they reach, and fewer versions say what the next cleanup lets go", async () => {
    await t.ctx.db.query("insert into sprout_turns (id, org_id, user_id, model, outcome, cost_usd) values ('turn-1', $1, $2, 'claude-test', 'done', 3), ('turn-2', $1, $2, 'claude-test', 'done', 0.4)", [ada.principal.orgId, bob.principal.userId]);
    const dry = await put(ada, { settings: { ...base, keeping: { ...base.keeping, versions: 1 }, sprout: { ...base.sprout, turn_usd: 1 } }, dry: true });
    const lines = (dry.body['touches'] as { what: string; line: string }[]).map((x) => `${x.what}: ${x.line}`);
    expect(lines[0]).toStartWith('Versions: ');
    expect(lines.slice(1)).toEqual(['Sprout: 1 person used Sprout this month; every turn they start follows the new caps.', 'Sprout: 1 turn this month cost more than $1.00; at the new cap each would have stopped there.']);
  });

  test('an admin agent reads and writes hub/settings, and anyone else is refused', async () => {
    const root = await agent(t, ada.headers);
    expect(await root.call('vantage_read', { addresses: ['hub/settings'] })).toContain('purge_grace_days');
    expect(await root.call('vantage_patch', { edits: [{ address: 'hub/settings', old: `versions: ${base.keeping.versions}`, new: 'versions: 12' }] })).toContain('keeping.versions changed');
    expect((await hubPolicy(t.ctx, ada.principal.orgId)).RETENTION_VERSIONS).toBe(12);
    expect((await root.attempt('vantage_write', { writes: [{ address: 'hub/settings', text: 'approvals: {}\n' }] })).text).toContain('hub/settings');
    expect((await (await agent(t, bob.headers)).attempt('vantage_read', { addresses: ['hub/settings'] })).text).toContain('for admins');
    await put(ada, { settings: base });
  });

  test('the room holds every tab, and the old Writing page sends to its tab', async () => {
    const room = (await pageModel(t, '/admin/settings', ada.headers, 'admin-hub')).view;
    expect(room.tabs.map((x) => x.label)).toEqual(['Approvals and limits', 'Pinned for everyone', 'Notices', 'Defaults for everyone', 'Writing']);
    expect(room.policy.settings).toEqual(base);
    expect(room.defaults.find((d) => d.name === 'start.page')).toMatchObject({ set: null, fallback: 'Today' });
    expect(room.rules.map(([k]) => k)).not.toContain('Connectors');
    expect((await pageModel(t, '/admin/settings?tab=writing', ada.headers, 'admin-hub')).view.tab).toBe('writing');
    const moved = await t.app.request('/admin/writing', { headers: ada.headers });
    expect(moved.status).toBe(301);
    expect(moved.headers.get('location')).toBe('/admin/settings?tab=writing');
  });
});
