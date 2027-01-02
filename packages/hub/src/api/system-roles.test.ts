import { describe, expect, test } from 'bun:test';
import { person as asPerson } from '../mcp/testing.ts';
import { writePrefs } from '../prefs/repo.ts';
import { pageModel, world, type TestApp } from '../testing.ts';
import { openWords } from '../web/admin-pane/person-reads.ts';
import { hubFacts } from '../web/hub-facts.ts';
import { SPROUT_PAGES, SPROUT_UNDER } from '../web/sprout-paths.ts';

type Caller = Pick<Awaited<ReturnType<TestApp['bearer']>>, 'headers' | 'principal'>;

/** Each Control room page, by the room it draws. */
const PAGES = ['/hub', '/admin/organization?tab=teams', '/admin/keys', '/admin/workspaces', '/admin/organization', '/admin/records', '/admin/money/limits', '/admin/money?tab=jobs', '/admin/jobs', '/admin/sprout/answers', '/admin/health', '/admin/data', '/admin/connectors', '/admin/changes', '/admin/settings'];

/** A Platform admin, a System admin, a System reader, an org reader, and a person with no role. */
const roles = world(async (t) => {
  const caller = async (subject: string, opts: Parameters<TestApp['bearer']>[1] = {}): Promise<Caller> => {
    const { headers, principal } = await t.bearer(subject, opts);
    return { headers, principal };
  };
  return { platform: await caller('platform', { system: 'platform' }), admin: await caller('sysadmin', { system: 'admin' }), reader: await caller('sysreader', { system: 'reader' }), orgReader: await caller('orgreader', { reader: true }), plain: await caller('plain') };
});

async function hub() {
  const t = await roles();
  const patch = (by: Caller, who: Caller, body: Record<string, unknown>) => t.json(`/api/v1/admin/users/${who.principal.userId}`, { method: 'PATCH', headers: by.headers, body: JSON.stringify(body) });
  return { t, patch, ...t.made };
}

describe('System reader, System admin, and Platform admin (VAN-2034)', () => {
  test('a System reader opens every room, each says it only reads, and a change is refused', async () => {
    const { t, patch, reader, plain } = await hub();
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
    const { t, orgReader, plain } = await hub();
    for (const who of [orgReader, plain]) expect((await t.app.request('/hub', { headers: who.headers })).status).toBe(403);
    expect((await t.json('/api/v1/admin/users', { headers: orgReader.headers })).status).toBe(403);
  });

  test('a System admin changes hub settings and only reads Keys', async () => {
    const { t, admin } = await hub();
    const settings = (await t.json('/api/v1/admin/hub-settings', { headers: admin.headers })).body['settings'];
    expect((await t.json('/api/v1/admin/hub-settings', { method: 'PUT', headers: admin.headers, body: JSON.stringify({ settings }) })).status).toBe(200);
    expect(JSON.stringify(await pageModel(t, '/admin/keys', admin.headers, 'admin-keys'))).toContain('You read this room. A Platform admin changes it.');
    expect(JSON.stringify(await pageModel(t, '/admin/settings', admin.headers, 'admin-hub'))).not.toContain('You read this room');
  });

  test('a System admin runs Sprout, less what is the Platform admin\'s; a System reader reads every page of it and changes nothing; nobody else opens one', async () => {
    const { t, admin, platform, reader, plain, orgReader } = await hub();
    const pages = [...[...SPROUT_PAGES, ...Object.keys(SPROUT_UNDER)].map((x) => `/admin/sprout/${x}`), '/admin/sprout/voice/card/who'];
    for (const path of pages) {
      const at = (who: Caller) => t.app.request(path, { headers: { ...who.headers, 'x-vantage-page': '1' } });
      const [mine, theirs] = [await at(admin), await at(reader)];
      expect([path, mine.status, theirs.status, (await at(plain)).status, (await at(orgReader)).status]).toEqual([path, 200, 200, 403, 403]);
      expect([path, (await theirs.text()).includes('You read this room. A System admin changes it.'), (await mine.text()).includes('You read this room')]).toEqual([path, true, false]);
    }
    const writes = Object.entries((await t.json('/api/v1/openapi.json', { headers: admin.headers })).body['paths'] as Record<string, Record<string, unknown>>).filter(([path]) => path.includes('/admin/sprout/')).flatMap(([path, methods]) => Object.keys(methods).map((method) => [method.toUpperCase(), path.replace(/\{\w+\}/g, 'x')] as const));
    expect(writes.length).toBeGreaterThan(25);
    for (const [method, path] of writes) {
      const url = path.startsWith('/api') ? path : `/api/v1${path}`;
      for (const who of [reader, plain]) expect([method, url, (await t.json(url, { method, headers: who.headers, body: '{}' })).status]).toEqual([method, url, 403]);
    }
    const set = (who: Caller, path: string, value: unknown) => t.json('/api/v1/admin/sprout/settings', { method: 'PATCH', headers: who.headers, body: JSON.stringify({ set: { [path]: value } }) });
    expect((await set(admin, 'web.on', true)).body).toMatchObject({ status: 'saved' });
    for (const [path, value] of [['limits.org_monthly_usd', 500], ['keep_days', 30], ['records.mode', 'records']] as const) expect([path, (await set(admin, path, value)).status]).toEqual([path, 403]);
    expect((await set(platform, 'keep_days', 30)).status).toBe(200);
  });

  test('a System admin grants only System reader, and never changes a System admin or a Platform admin', async () => {
    const { t, patch, admin, platform } = await hub();
    const grace = await t.bearer('grace');
    expect((await patch(admin, grace, { system: 'reader' })).status).toBe(200);
    expect((await patch(admin, grace, { system: null })).status).toBe(200);
    expect((await patch(admin, grace, { system: 'admin' })).status).toBe(403);
    expect((await patch(admin, grace, { reader: true })).status).toBe(403);
    expect((await patch(admin, platform, { disabled: true })).status).toBe(403);
    expect((await patch(admin, admin, { system: null })).status).toBe(403);
    expect((await patch(platform, grace, { system: 'admin' })).status).toBe(200);
    expect((await t.ctx.db.query<{ system_role: string }>('select system_role from users where id = $1', [grace.principal.userId]))[0]?.system_role).toBe('admin');
  });

  test("a System admin who disables a person leaves their personal space for a Platform admin, who takes it", async () => {
    const { t, patch, admin, platform } = await hub();
    const ada = await t.bearer('ada');
    const owner = async () => (await t.ctx.db.query<{ owner_user_id: string }>("select owner_user_id from workspaces where kind = 'personal' and owner_user_id in ($1, $2)", [ada.principal.userId, platform.principal.userId])).map((w) => w.owner_user_id);
    const before = (await hubFacts(t.ctx, platform.principal.orgId, platform.principal.userId, true)).stranded;
    expect((await patch(admin, ada, { disabled: true })).status).toBe(200);
    expect(await owner()).toContain(ada.principal.userId);
    expect((await hubFacts(t.ctx, platform.principal.orgId, platform.principal.userId, true)).stranded).toBe(before + 1);
    expect(JSON.stringify((await t.json(`/api/v1/admin/pane/person/${ada.principal.userId}`, { headers: platform.headers })).body)).toContain('Take their personal space');
    expect((await patch(platform, ada, { disabled: true })).status).toBe(200);
    expect(await owner()).not.toContain(ada.principal.userId);
    expect((await hubFacts(t.ctx, platform.principal.orgId, platform.principal.userId, true)).stranded).toBe(before);
  });

  test("only a System admin and a Platform admin read a person's own instructions, by one door that is logged each time; a System reader gets their length, and nobody else a thing", async () => {
    const { t, platform, admin, reader, orgReader, plain } = await hub();
    const secret = 'Never book me before the harbor bell rings.';
    const bob = (await t.bearer('bob')).principal;
    await writePrefs(t.ctx.db, bob.userId, { 'sprout.instructions': secret });
    const api = `/api/v1/admin/pane/people/${bob.userId}`;
    const door = (who: Caller) => t.json(`${api}/words`, { method: 'POST', headers: who.headers });
    const opened = async () => (await t.ctx.db.query<{ who: string }>("select who from audit where what = 'words.read_as' and target = $1 order by id", [`user:${bob.userId}`])).map((r) => r.who);
    const text = async (who: Caller, address: string) => (await (await asPerson(t, who.headers)).attempt('vantage_read', { addresses: [address] })).text;
    const places = [`${api}/reads`, `${api}/reads?agent=chief`, api, '/api/v1/admin/pane/source/org', `/hub/people/${bob.userId}?see=words`, '/hub?across=reads', '/hub'];
    const texts = [`hub/people/${bob.userId}`, `hub/people/${bob.userId}/chief`, 'hub#instructions', 'hub'];
    const get = async (who: Caller, path: string) => {
      const r = await t.app.request(path, { headers: { ...who.headers, 'x-vantage-page': '1' } });
      return { status: r.status, body: await r.text() };
    };

    // Everything but the door says a length at most, to an administrator too.
    for (const who of [platform, admin, reader]) {
      for (const path of places) {
        const r = await get(who, path);
        expect([path, r.status, r.body.includes(secret)]).toEqual([path, 200, false]);
      }
      for (const address of texts) expect([address, (await text(who, address)).includes(secret)]).toEqual([address, false]);
    }
    expect(JSON.parse((await get(reader, `${api}/reads`)).body).parts.find((x: { layer: string }) => x.layer === 'person')).toMatchObject({ source: 'own', chars: expect.any(Number) });
    expect(await opened()).toEqual([]);

    // The door: whoever may act on people, in their own name.
    for (const who of [reader, orgReader, plain]) expect((await door(who)).status).toBe(403);
    expect(await text(reader, `hub/people/${bob.userId}/words`)).not.toContain(secret);
    expect(openWords(t.ctx, { ...platform.principal, viewAs: { userId: platform.principal.userId } as never }, bob.userId)).rejects.toThrow();
    expect(await opened()).toEqual([]);
    for (const who of [platform, admin]) expect(JSON.stringify((await door(who)).body)).toContain(secret);
    expect(await text(admin, `hub/people/${bob.userId}/words`)).toContain(secret);
    expect((await opened()).sort()).toEqual([platform, admin, admin].map((x) => x.principal.userId).sort());

    // Who is no administrator learns nothing of another person, not even that they are here. A refusal may say the id it was asked for, whose random letters can spell a name.
    const said = (body: string): string => body.replaceAll(bob.userId, '');
    for (const who of [orgReader, plain]) {
      for (const path of places) {
        const r = await get(who, path);
        expect([path, r.status, said(r.body).includes('bob')]).toEqual([path, 403, false]);
      }
      for (const address of [...texts, `hub/people/${bob.userId}/words`, 'hub/sources/org']) expect([address, /bob|characters/i.test(said(await text(who, address)))]).toEqual([address, false]);
    }
  });
});
