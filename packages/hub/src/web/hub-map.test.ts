import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { hubMapModel } from './hub-map.ts';
import { keepCards } from '../friction/cards.ts';
import type { DeskRow } from '../desk/queue.ts';
import { NO_WEIGHT } from '../desk/weight.ts';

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

  test('the Friction room shows numbers about a person only to a reader who may see them, and only an admin turns a finder off', async () => {
    const t = await control();
    const { admin, reader, plain } = t.made;
    const who = (await t.bearer('plain')).principal;
    const card = (id: string, lane: DeskRow['lane'], form: DeskRow['form'], what: string): DeskRow => ({ id, lane, form, key: id, keyHref: '/', title: 'A tin sits on no shelf.', what, who: { kind: 'hub' }, where: 'Harbor', space: 'Harbor', at: new Date().toISOString(), href: '/', weight: NO_WEIGHT });
    await keepCards(t.ctx.db, who, { rows: [card('check:tin', 'check', 'insight', 'noticed'), card('item:rack', 'approve', 'move', 'ready')] });
    await keepCards(t.ctx.db, who, { rows: [card('check:tin', 'check', 'insight', 'noticed')] });

    const full = (await pageModel(t, '/admin/friction', admin, 'admin-friction')).view;
    expect(full.persons?.map((p) => [p.name, p.real, p.gate, p.upkeep])).toEqual([['plain', 0, 0, 1]]);
    expect([full.tiles[0]?.n, full.tiles[1]?.n, full.kinds.map((k) => [k.what, k.open, k.group])]).toEqual(['1', '0', [['noticed', 1, 'not theirs to do']]]);
    const read = (await pageModel(t, '/admin/friction', reader, 'admin-friction')).view;
    expect([read.persons, read.tiles[0]?.n, read.finders?.some((f) => f.turn)]).toEqual([null, '1', false]);
    expect((await t.app.request('/admin/friction', { headers: plain })).status).toBe(403);
    const person = full.persons![0]!.href;
    expect([(await t.app.request(person, { headers: reader })).status, (await pageModel(t, person, admin, 'admin-friction-person')).view.name]).toEqual([403, 'plain']);

    const hub = async (headers: Record<string, string>, address = 'friction#hub') => (await agent(t, headers)).call('vantage_read', { addresses: [address] });
    expect([(await hub(admin)).includes('| plain |'), /cards that are not a person/.test(await hub(reader)), (await hub(reader)).includes('| plain |'), (await hub(plain, 'friction')).includes('## Hub')]).toEqual([true, true, false, false]);

    const off = '/api/v1/admin/finders/ticket-hold/off';
    expect((await t.app.request(off, { method: 'POST', headers: reader })).status).toBe(403);
    expect((await t.app.request(off, { method: 'POST', headers: { ...admin, 'content-type': 'application/json' }, body: '{}' })).status).toBe(200);
    expect((await pageModel(t, '/admin/friction', admin, 'admin-friction')).view.finders?.find((f) => f.id === 'ticket-hold')).toMatchObject({ off: 'off, by an admin', turn: 'on' });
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
    sprout: { band: { href: '/admin/sprout', on: false, stats: [], troubled: 0 }, needs: [] },
    scopes: {},
    workspaces: { total: 1, loose: 0 },
    registries: 0,
    budgets: { set: 0, unpriced: 0 },
    governance: { findings: [], waiting: [] } as unknown as Parameters<typeof hubMapModel>[0]['governance'],
    changes: { people: [], machines: 0 },
  };
}
