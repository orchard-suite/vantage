import { beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { hubFacts } from './hub-map-data.ts';
import { hubMapModel } from './hub-map.ts';
import { BOX_IDS } from './hub-map-shape.ts';

describe('the Control room (VAN-5048)', () => {
  let t: TestApp;
  let admin: Awaited<ReturnType<TestApp['bearer']>>;
  let reader: Awaited<ReturnType<TestApp['bearer']>>;
  let plain: Awaited<ReturnType<TestApp['bearer']>>;
  let orgReader: Awaited<ReturnType<TestApp['bearer']>>;
  let slug: string;

  beforeAll(async () => {
    t = await testApp();
    admin = await t.bearer('admin', { admin: true });
    reader = await t.bearer('reader', { system: 'reader' });
    orgReader = await t.bearer('org-reader', { reader: true });
    plain = await t.bearer('plain');
    const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Harbor' }) });
    slug = (made.body as { slug: string }).slug;
    await t.json(`/api/v1/workspaces/${slug}/archive`, { method: 'POST', headers: admin.headers });
  });

  test('the map has every box, each in its column with a number and a health, and wires as thick as their traffic', async () => {
    const m = hubMapModel(await hubFacts(t.ctx, admin.principal.orgId, admin.principal.userId), true);
    expect(m.boxes.map((b) => b.id)).toEqual([...BOX_IDS]);
    expect(m.boxes.filter((b) => b.col === 'band').map((b) => b.title)).toEqual(['Organization', 'Workspaces', 'Records and rulers', 'Budgets']);
    for (const b of m.boxes) expect([b.n.length > 0, ['ok', 'warn', 'bad', 'idle'].includes(b.tone)]).toEqual([true, true]);
    for (const w of m.wires) expect(w.weight).toBeGreaterThanOrEqual(1.5);
    for (const w of m.wires) expect(w.weight).toBeLessThanOrEqual(9);
    expect(m.headline[0]?.text).toBe('The hub answers.');
  });

  test("Changed by people lists the week's acts, and an archive that still holds offers to restore it", async () => {
    const m = (await pageModel(t, '/hub', admin.headers, 'hub')).view;
    const archived = m.changes.find((c) => c.what === 'archived');
    expect(archived?.target).toBe('Harbor');
    expect(archived?.undo).toEqual({ label: 'Restore it', method: 'POST', url: `/api/v1/admin/workspaces/${slug}/restore`, puts: 'Harbor comes back as it was: its members, grants, and settings, with any purge called off.' });
  });

  test('the headline names what is wrong with links to boxes, and Needs an admin lists it worst first', () => {
    const base = { text: '' };
    const facts = fakeFacts();
    const said = hubMapModel(
      {
        ...facts,
        connectors: { total: 3, byKind: { jira: 3 }, failed: [{ id: 'c1', name: 'Shop board', connector: 'jira', workspace: 'Harbor', slug: 'harbor', at: new Date(facts.at.getTime() - 3 * 86_400_000).toISOString(), error: 'refused' }], waiting: 0 },
        tokens: { total: 4, forever: 2, idle: 0 },
      },
      true,
    );
    expect(said.headline.filter((s) => 'box' in s).map((s) => ('box' in s ? [s.box, s.tone] : base))).toEqual([
      ['connectors', 'bad'],
      ['tokens', 'warn'],
    ]);
    expect(said.headline.map((s) => s.text).join('')).toBe('The hub answers. 1 connector has failed, the oldest 3 days ago, and 2 tokens never expire.');
    expect(said.needs.map((n) => n.tone)).toEqual(['bad', 'warn']);
    expect(said.needs[0]?.act?.href).toBe('/admin/connectors');
  });

  test('a System reader reads the map with every room and no undo; anyone else is refused; the old Overview sends here', async () => {
    const m = (await pageModel(t, '/hub', reader.headers, 'hub')).view;
    const full = (await pageModel(t, '/hub', admin.headers, 'hub')).view;
    expect([m.boxes.map((b) => b.rooms.length), m.changes.every((c) => !c.undo)]).toEqual([full.boxes.map((b) => b.rooms.length), true]);
    expect((await t.app.request('/hub', { headers: plain.headers })).status).toBe(403);
    expect((await t.app.request('/hub', { headers: orgReader.headers })).status).toBe(403);
    const old = await t.app.request('/admin', { headers: admin.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/hub']);
    const search = await t.app.request('/admin?q=harbor', { headers: admin.headers });
    expect(search.headers.get('location')).toBe('/admin/workspaces?q=harbor');
    expect((await t.app.request('/admin', { headers: reader.headers })).headers.get('location')).toBe('/hub');
  });

  test("an admin's agent reads the map at the address hub, by section; anyone else is refused", async () => {
    const root = await agent(t, admin.headers);
    const outline = await root.call('vantage_outline', { address: 'hub' });
    for (const s of ['hub#what-comes-in', 'hub#needs-an-admin', 'hub#changed-by-people']) expect(outline).toContain(s);
    const changes = await root.call('vantage_read', { addresses: ['hub#changed-by-people'] });
    expect(changes).toContain(`POST /api/v1/admin/workspaces/${slug}/restore`);
    expect(await (await agent(t, reader.headers)).call('vantage_read', { addresses: ['hub#what-comes-in'] })).toContain('Connectors:');
    expect((await (await agent(t, plain.headers)).attempt('vantage_read', { addresses: ['hub'] })).text).toContain('for System readers, System admins, and Platform admins');
  });
});

/** A quiet hub's facts, with nothing wrong, for a test to change one part of. */
function fakeFacts(): Parameters<typeof hubMapModel>[0] {
  const day = { day: '2026-12-10', people: 2, agents: 5, tokens: 1 };
  return {
    at: new Date(),
    health: { dbMs: 4, jobsDue: 0, indexLag: 0, upSeconds: 3600, rssBytes: 0 },
    load: { hours: 24, jobs: [], tools: [], routes: [], writes: [], census: null } as unknown as Parameters<typeof hubMapModel>[0]['load'],
    acts: { days: [day], imports: 0, apps: 0, hub: 0, since: day.day } as unknown as Parameters<typeof hubMapModel>[0]['acts'],
    connectors: { total: 0, byKind: {}, failed: [], waiting: 0 },
    publications: { total: 0, failed: 0, waiting: 0 },
    agents: 1,
    people: { total: 2, pending: 0, stranded: 0 },
    tokens: { total: 1, forever: 0, idle: 0 },
    jobs: { installs: 0, failed: 0 },
    notices: 0,
    sprout: { on: false, people: 0 },
    scopes: {},
    workspaces: { total: 1, loose: 0 },
    registries: 0,
    budgets: { set: 0, unpriced: 0 },
    governance: { findings: [], waiting: [] } as unknown as Parameters<typeof hubMapModel>[0]['governance'],
    changes: { people: [], machines: 0 },
  };
}
