import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { hubMapModel } from './hub-map.ts';

/** An admin, a System reader, an org reader, a person with no role, and the Harbor space the admin archived. */
const control = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'Harbor' }) });
  const slug = (made.body as { slug: string }).slug;
  await t.json(`/api/v1/workspaces/${slug}/archive`, { method: 'POST', headers: admin });
  return { admin, slug, reader: (await t.bearer('reader', { system: 'reader' })).headers, orgReader: (await t.bearer('org-reader', { reader: true })).headers, plain: (await t.bearer('plain')).headers };
});

describe('the Control room (VAN-5048)', () => {
  test('Needs an admin names what is wrong, worst first', () => {
    const facts = fakeFacts();
    const said = hubMapModel(
      {
        ...facts,
        connectors: { total: 3, byKind: { jira: 3 }, failed: [{ id: 'c1', name: 'Shop board', connector: 'jira', workspace: 'Harbor', slug: 'harbor', at: new Date(facts.at.getTime() - 3 * 86_400_000).toISOString(), error: 'refused' }], waiting: 0 },
        tokens: { total: 4, forever: 2, idle: 0 },
      },
      true,
    );
    expect(said.headline.flatMap((s) => ('box' in s ? [[s.box, s.tone]] : []))).toEqual([
      ['connectors', 'bad'],
      ['tokens', 'warn'],
    ]);
    expect(said.needs.map((n) => n.tone)).toEqual(['bad', 'warn']);
  });

  test('a System reader reads the map with every room and no undo; anyone else is refused, by page or by agent', async () => {
    const t = await control();
    const { admin, reader, orgReader, plain, slug } = t.made;
    const m = (await pageModel(t, '/hub', reader, 'hub')).view;
    const full = (await pageModel(t, '/hub', admin, 'hub')).view;
    expect(full.changes.find((c) => c.what === 'archived')?.undo?.url).toBe(`/api/v1/admin/workspaces/${slug}/restore`);
    expect([m.boxes.map((b) => b.rooms.length), m.changes.every((c) => !c.undo)]).toEqual([full.boxes.map((b) => b.rooms.length), true]);
    expect((await t.app.request('/hub', { headers: plain })).status).toBe(403);
    expect((await t.app.request('/hub', { headers: orgReader })).status).toBe(403);

    const root = await agent(t, admin);
    expect(await root.call('vantage_read', { addresses: ['hub#changed-by-people'] })).toContain(`POST /api/v1/admin/workspaces/${slug}/restore`);
    expect(await (await agent(t, reader)).call('vantage_read', { addresses: ['hub#what-comes-in'] })).toContain('Connectors:');
    expect((await (await agent(t, plain)).attempt('vantage_read', { addresses: ['hub'] })).text).toContain('for System readers, System admins, and Platform admins');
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
