import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { hubFacts } from '../web/hub-map-data.ts';

type Caller = Awaited<ReturnType<TestApp['bearer']>>;

/** Each Control room page, by the room it draws. */
const PAGES = ['/hub', '/admin/people-and-agents', '/admin/keys', '/admin/workspaces', '/admin/organization', '/admin/records', '/admin/money', '/admin/jobs', '/admin/sprout', '/admin/health', '/admin/data', '/admin/connectors', '/admin/changes', '/admin/settings'];

describe('System reader, System admin, and Platform admin (VAN-2034)', () => {
  let t: TestApp;
  let platform: Caller;
  let admin: Caller;
  let reader: Caller;
  let orgReader: Caller;
  let plain: Caller;
  const patch = (by: Caller, who: Caller, body: Record<string, unknown>) => t.json(`/api/v1/admin/users/${who.principal.userId}`, { method: 'PATCH', headers: by.headers, body: JSON.stringify(body) });

  beforeAll(async () => {
    t = await testApp();
    platform = await t.bearer('platform', { system: 'platform' });
    admin = await t.bearer('sysadmin', { system: 'admin' });
    reader = await t.bearer('sysreader', { system: 'reader' });
    orgReader = await t.bearer('orgreader', { reader: true });
    plain = await t.bearer('plain');
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('a System reader opens every room, each says it only reads, and a change is refused', async () => {
    for (const path of PAGES) {
      const r = await t.app.request(path, { headers: { ...reader.headers, 'x-vantage-page': '1' } });
      expect([path, r.status]).toEqual([path, 200]);
    }
    expect(JSON.stringify((await pageModel(t, '/admin/settings', reader.headers, 'admin-hub')))).toContain('You read this room. A System admin changes it.');
    expect((await t.json('/api/v1/admin/hub-settings', { headers: reader.headers })).status).toBe(200);
    const settings = (await t.json('/api/v1/admin/hub-settings', { headers: reader.headers })).body['settings'];
    expect((await t.json('/api/v1/admin/hub-settings', { method: 'PUT', headers: reader.headers, body: JSON.stringify({ settings }) })).status).toBe(403);
    expect((await patch(reader, plain, { workspaceCreator: true })).status).toBe(403);
  });

  test('an org reader and a person with no role open no room', async () => {
    for (const who of [orgReader, plain]) expect((await t.app.request('/hub', { headers: who.headers })).status).toBe(403);
    expect((await t.json('/api/v1/admin/users', { headers: orgReader.headers })).status).toBe(403);
  });

  test('a System admin changes hub settings, reads Sprout and Keys, and changes neither', async () => {
    const settings = (await t.json('/api/v1/admin/hub-settings', { headers: admin.headers })).body['settings'];
    expect((await t.json('/api/v1/admin/hub-settings', { method: 'PUT', headers: admin.headers, body: JSON.stringify({ settings }) })).status).toBe(200);
    expect(JSON.stringify(await pageModel(t, '/admin/sprout', admin.headers, 'admin-sprout'))).toContain('You read this room. A Platform admin changes it.');
    expect(JSON.stringify(await pageModel(t, '/admin/keys', admin.headers, 'admin-keys'))).toContain('You read this room. A Platform admin changes it.');
    expect(JSON.stringify(await pageModel(t, '/admin/settings', admin.headers, 'admin-hub'))).not.toContain('You read this room');
  });

  test('a System admin grants only System reader, and never changes a System admin or a Platform admin', async () => {
    const bo = await t.bearer('bo');
    expect((await patch(admin, bo, { system: 'reader' })).status).toBe(200);
    expect((await patch(admin, bo, { system: null })).status).toBe(200);
    expect((await patch(admin, bo, { system: 'admin' })).status).toBe(403);
    expect((await patch(admin, bo, { reader: true })).status).toBe(403);
    expect((await patch(admin, platform, { disabled: true })).status).toBe(403);
    expect((await patch(admin, admin, { system: null })).status).toBe(403);
    expect((await patch(platform, bo, { system: 'admin' })).status).toBe(200);
    expect((await t.ctx.db.query<{ system_role: string }>('select system_role from users where id = $1', [bo.principal.userId]))[0]?.system_role).toBe('admin');
  });

  test("a System admin who disables a person leaves their personal workspace for a Platform admin, who takes it", async () => {
    const cy = await t.bearer('cy');
    const owner = async () => (await t.ctx.db.query<{ owner_user_id: string }>("select owner_user_id from workspaces where kind = 'personal' and owner_user_id in ($1, $2)", [cy.principal.userId, platform.principal.userId])).map((w) => w.owner_user_id);
    const before = (await hubFacts(t.ctx, platform.principal.orgId, platform.principal.userId)).people.stranded;
    expect((await patch(admin, cy, { disabled: true })).status).toBe(200);
    expect(await owner()).toContain(cy.principal.userId);
    expect((await hubFacts(t.ctx, platform.principal.orgId, platform.principal.userId)).people.stranded).toBe(before + 1);
    const page = await pageModel(t, `/admin/people/${cy.principal.userId}`, platform.headers, 'admin-person');
    expect(page.view.calls.map((c) => c.label)).toContain('Take their personal workspace');
    expect((await patch(platform, cy, { disabled: true })).status).toBe(200);
    expect(await owner()).not.toContain(cy.principal.userId);
    expect((await hubFacts(t.ctx, platform.principal.orgId, platform.principal.userId)).people.stranded).toBe(before);
  });
});
