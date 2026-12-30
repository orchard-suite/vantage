import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import type { PageModel } from './app-page.ts';
import { PAGE_HEADER } from './app-paths.ts';
import { agent } from '../mcp/testing.ts';
import type { HubFacts } from './hub-facts.ts';
import { hubNeeds } from './hub-parts.ts';
import { cutOf, failing, shownOf, used } from './admin-pane/facts.ts';
import type { Scope } from './admin-pane/paths.ts';
import { linesOf, sortOf } from './admin-pane/rows.ts';
import { ADMIN_MENU, CONTROL_ROOM } from './settings-model.ts';
import { SPROUT_TABS, sproutHref } from './sprout-paths.ts';
import type { PaneModel, PaneNeed, PanePerson } from './admin-pane/shape.ts';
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
    const needs = hubNeeds({
      ...facts,
      connectors: { total: 3, byKind: { jira: 3 }, failed: [{ id: 'c1', name: 'Shop board', connector: 'jira', workspace: 'Harbor', slug: 'harbor', at: new Date(facts.at.getTime() - 3 * 86_400_000).toISOString(), error: 'refused' }], waiting: 0 },
      tokens: { total: 4, forever: 2, idle: 0 },
    });
    expect(needs.map((n) => [n.id, n.tone])).toEqual([
      ['connectors', 'bad'],
      ['tokens', 'warn'],
    ]);
  });

  test('a line of the menu that opens nothing, lights another line, or counts for a reader who may not see it', async () => {
    const t = await control();
    const { admin, reader } = t.made;
    const open = async (href: string): Promise<{ readonly on: string | undefined; readonly crumbs: readonly string[]; readonly counts: Readonly<Record<string, { readonly n: number }>> | undefined }> => {
      const r = await t.app.request(href, { headers: { ...reader, [PAGE_HEADER]: '1' } });
      const m = (await r.json()) as PageModel;
      return { on: m.settings?.at, crumbs: m.crumbs?.map((c) => c.label) ?? [], counts: m.settings?.counts };
    };
    const lines = [CONTROL_ROOM, ...ADMIN_MENU.flatMap((g) => g.lines)];
    const opened = await Promise.all(lines.map(async (l) => [l.label, await open(l.href)] as const));
    expect(opened.map(([label, m]) => [label, m.on, ...m.crumbs])).toEqual(lines.map((l) => [l.label, l.href, 'Admin', l.label]));
    const tabs = Object.entries(SPROUT_TABS).flatMap(([page, all]) => all.map(([at]) => [sproutHref(at), sproutHref(page as keyof typeof SPROUT_TABS)] as const));
    expect(await Promise.all(tabs.map(async ([at]) => [at, (await open(at)).on] as const))).toEqual(tabs);
    const keys = (await pageModel(t, '/admin/keys', admin, 'admin-keys')).settings?.counts?.['/admin/keys'];
    const forever = (await t.ctx.db.query<{ n: number }>('select count(*)::int as n from tokens where revoked_at is null and expires_at is null'))[0]!.n;
    expect([keys?.n, opened[0]![1].counts?.['/admin/keys']?.n]).toEqual([forever, forever]);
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

  test('a System reader reads the page with every part, no undo, and nobody’s own use; anyone else is refused, by page or by agent', async () => {
    const t = await control();
    const { admin, reader, orgReader, plain, slug } = t.made;
    const m = (await pageModel(t, '/hub', reader, 'hub')).view;
    const full = (await pageModel(t, '/hub', admin, 'hub')).view;
    expect(full.changes.find((c) => c.what.includes('archived'))?.undo?.url).toBe(`/api/v1/admin/workspaces/${slug}/restore`);
    expect([m.parts.map((x) => x.id), m.changes.every((c) => !c.undo), !!m.everybody, full.everybody]).toEqual([full.parts.map((x) => x.id), true, true, undefined]);
    expect(m.people.every((x) => x.last === null && !x.asked.length)).toBe(true);
    expect((await t.app.request('/hub', { headers: plain })).status).toBe(403);
    expect((await t.app.request('/hub', { headers: orgReader })).status).toBe(403);

    const root = await agent(t, admin);
    expect(await root.call('vantage_read', { addresses: ['hub#changed-by-people'] })).toContain(`POST /api/v1/admin/workspaces/${slug}/restore`);
    expect(await (await agent(t, reader)).call('vantage_read', { addresses: ['hub#what-runs'] })).toContain('Connectors:');
    expect((await (await agent(t, plain)).attempt('vantage_read', { addresses: ['hub'] })).text).toContain('for System readers, System admins, and Platform admins');
  });

  test('only a Platform admin gives a tool: a team as its group, a person by themself, shown at once, and undone; a take that a viewer’s token may not make changes nothing', async () => {
    const sent: { path: string; body: { changes?: unknown[] } }[] = [];
    let refuse = false;
    const shed = async (url: string, init?: RequestInit): Promise<Response> => {
      const path = new URL(url).pathname;
      if (path === '/v1/shed') return Response.json({ tools: [{ kind: 'plugin', name: 'mail' }, { kind: 'program', name: 'press' }], packs: [{ name: 'post', tools: ['plugin/mail'], rings: [{ name: 'some', people: ['admin@example.com'] }] }] });
      const body = JSON.parse(String(init?.body)) as { people?: string[]; changes?: unknown[] };
      if (path === '/v1/holdings') return Response.json({ shedDigest: 'd1', changes: true, people: body.people!.map((person) => ({ person, laptop: [], session: person === 'admin@example.com' ? [{ pack: 'post', ring: 'some' }] : [] })) });
      if (refuse) return Response.json({ error: 'no' }, { status: 403 });
      sent.push({ path, body });
      return Response.json({});
    };
    const t = await control({ fetch: shed as typeof fetch, env: { TOOLSHED_URL: 'https://shed.example.com', TOOLSHED_TOKEN: 'shed-token' } });
    const { admin, reader, plain } = t.made;
    const who = (await t.bearer('plain')).principal;
    const act = (headers: Record<string, string>, body: unknown, path = '') => t.json(`/api/v1/admin/tools${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const holds = async () => (await pageModel(t, '/hub', admin, 'hub')).view.people.find((x) => x.id === who.userId)?.hold['mail'] !== undefined;
    const one = { who: [`user:${who.userId}`], give: ['mail'] };
    for (const headers of [reader, plain]) expect((await act(headers, one)).status).toBe(403);
    for (const sheet of [`person/${who.userId}`, 'tool/mail', 'part/keys']) expect([sheet, (await t.app.request(`/api/v1/admin/pane/${sheet}`, { headers: plain })).status, (await t.app.request(`/api/v1/admin/pane/${sheet}`, { headers: reader })).status]).toEqual([sheet, 403, 200]);
    expect([sent.length, await holds()]).toEqual([0, false]);
    expect((await act(admin, one)).status).toBe(200);
    expect([sent.at(-1)?.body.changes, await holds()]).toEqual([[{ person: 'plain@example.com', name: 'plain@example.com', tool: 'plugin/mail', give: true }], true]);
    const done = (await t.ctx.db.query<{ id: string }>("select id from audit where what = 'tool.give'"))[0]!.id;
    expect((await act(admin, {}, `/undo/${done}`)).status).toBe(200);
    expect(await holds()).toBe(false);
    await t.ctx.db.query("insert into teams (id, org_id, slug, name, external_group) values ('tm', $1, 'deck', 'Deck', 'group-1')", [who.orgId]);
    expect((await act(admin, { who: ['team:deck'], give: ['press'] })).status).toBe(200);
    expect(sent.at(-1)?.body.changes).toEqual([{ group: 'group-1', name: 'Deck', tool: 'program/press', give: true }]);
    // A program comes with a pack, so one person alone is never given it.
    expect((await act(admin, { ...one, give: ['press'] })).status).toBe(409);
    refuse = true;
    expect([(await act(admin, one)).status, await holds(), (await t.ctx.db.query("select id from audit where what like 'tool.%'")).length]).toEqual([409, false, 3]);
  });

  test('a number the page narrows is about somebody else, a person stands twice or under a department that is not theirs, or its cuts lose money; and an old address leads nowhere', async () => {
    const person = (id: string, team: string, spend: number[], more: Partial<PanePerson> = {}): PanePerson => ({ id, name: id, teams: [team], depts: [], title: '', role: '', hold: {}, gaps: [], spaces: {}, last: 0, spend, rep: spend.map(() => 0), seen: [], asked: [], counted: 0, limit: null, cuts: { space: {}, model: {}, job: {} }, ...more });
    const people = [person('ann', 'a', [3, 4], { depts: ['web', 'tech'], teams: ['a', 'b'], hold: { mail: [10, 5] }, cuts: { space: { Shop: 6 }, model: {}, job: {} } }), person('ben', 'a', [1, 0], { depts: ['tech'], hold: { mail: [4, 0] }, spaces: { shop: 'read' } }), person('cat', 'b', [2, 2], { gaps: ['mail'], spaces: { shop: 'edit' } })];
    const need = (id: string, x: Partial<PaneNeed>): PaneNeed => ({ id, tone: 'warn', title: id, detail: '', ...x });
    const m = { people, teams: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], departments: [{ id: 'tech', name: 'Technology' }, { id: 'web', name: 'Web', parent: 'tech' }], tools: [{ id: 'mail', name: 'Mail', on: 'both' }], spaces: [{ id: 'shop', slug: 'shop', name: 'Shop' }], apart: [{ id: 'app', name: 'An app', spend: [5, 5], rep: [0, 0] }], needs: [need('hub', {}), need('mail', { tool: 'mail', tone: 'bad' }), need('cat', { person: 'cat' }), need('shop', { spaces: ['shop'] })], changes: [], days: ['1', '2'], months: [], month: '', monthName: 'May' } as unknown as PaneModel;
    const at = (s: Scope) => {
      const x = shownOf(m, s);
      return [x.people.map((p) => p.id), x.needs.map((n) => n.id), [...x.people, ...x.apart].reduce((t, p) => t + used(p), 0), failing(x).fails];
    };
    expect([at({}), at({ team: 'a' }), at({ list: 'gap' }), at({ tool: 'mail' }), at({ dept: 'tech' }), at({ dept: 'web' }), at({ list: 'none' })]).toEqual([
      [['ann', 'ben', 'cat'], ['hub', 'mail', 'cat', 'shop'], 22, 5],
      [['ann', 'ben'], ['mail'], 8, 5],
      [['cat'], ['cat', 'shop'], 4, 0],
      [['ann', 'ben'], ['mail'], 8, 5],
      [['ann', 'ben'], ['mail'], 8, 5],
      [['ann'], ['mail'], 7, 5],
      [['cat'], ['cat', 'shop'], 4, 0],
    ]);
    const lines = (by?: 'department' | 'team', sort?: string, folded: string[] = []) => linesOf(shownOf(m, {}), by, sortOf(sort), new Set(folded)).map((l) => '  '.repeat(l.depth) + (l.kind === 'group' ? `${l.group.name} ${l.group.people.length}` : 'person' in l.row ? l.row.person.name : l.row.app.name));
    expect(lines()).toEqual(['ann', 'cat', 'ben', 'An app']);
    expect([lines(undefined, 'name'), lines(undefined, '-tool:mail'), lines(undefined, '-space:shop')].map((l) => l.slice(0, 3).join())).toEqual(['ann,ben,cat', 'ann,ben,cat', 'cat,ben,ann']);
    expect(lines('department')).toEqual(['Technology 2', '  ben', '  Web 1', '    ann', 'No department 1', '  cat', 'An app']);
    expect(lines('department', undefined, ['tech'])).toEqual(['Technology 2', 'No department 1', '  cat', 'An app']);
    expect(lines('team')).toEqual(['A 2', '  ann', '  ben', 'B 2', '  ann', '  cat', 'An app']);
    const cut = cutOf(people, 'space');
    expect([cut.map((r) => [r.name, r.usd]), cut.reduce((t, r) => t + r.usd, 0)]).toEqual([[['Shop', 6], ['Not known', 6]], 12]);

    const t = await control();
    const to = async (path: string) => (await t.app.request(path, { headers: t.made.admin })).headers.get('location');
    expect(await Promise.all(['/admin', '/admin/people', '/admin/people/u1', '/admin/people-and-agents?tab=agents', '/admin/money?month=2026-11', '/admin/sprout', '/admin/sprout/cost'].map(to))).toEqual(['/hub', '/hub', '/hub?sheet=person%3Au1', '/hub?sheet=part%3Aagents', '/hub?month=2026-11', '/hub', '/hub']);
  });
});

/** A quiet hub's facts, with nothing wrong, for a test to change one part of. */
function fakeFacts(): HubFacts {
  return {
    at: new Date(),
    health: { dbMs: 4, jobsDue: 0, indexLag: 0, upSeconds: 3600, rssBytes: 0 },
    load: { hours: 24, jobs: [], tools: [], routes: [], writes: [], census: null } as unknown as HubFacts['load'],
    connectors: { total: 0, byKind: {}, failed: [], waiting: 0 },
    publications: { total: 0, failed: 0, waiting: 0 },
    agents: 1,
    acted: 0,
    stranded: 0,
    tokens: { total: 1, forever: 0, idle: 0 },
    jobs: { installs: 0, failed: 0 },
    notices: 0,
    sprout: [],
    releases: [],
    registries: 0,
    unpriced: 0,
    governance: { findings: [], waiting: [] } as unknown as HubFacts['governance'],
    changes: [],
  };
}
