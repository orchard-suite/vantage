import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import type { PageModel } from './app-page.ts';
import { PAGE_HEADER } from './app-paths.ts';
import { agent, person as asPerson } from '../mcp/testing.ts';
import { dayOf, dayStartOf } from '../day.ts';
import { replacePlaces } from '../people/managers.ts';
import type { HubFacts } from './hub-facts.ts';
import { hubNeeds } from './hub-parts.ts';
import { cutOf, paceOf, failing, shownOf, used } from './admin-pane/facts.ts';
import type { Scope } from './admin-pane/paths.ts';
import { linesOf, sortOf } from './admin-pane/rows.ts';
import { ADMIN_MENU, CONTROL_ROOM } from './settings-model.ts';
import { dayFrom } from './sprout-console/facts.ts';
import { SPROUT_TABS, sproutHref } from './sprout-paths.ts';
import type { PaneModel, PaneNeed, PanePerson, Sheet } from './admin-pane/shape.ts';
import { namesOf, rootOf, unitsOf } from './admin-pane/source-names.ts';
import { pendingTrackerPerson } from '../auth/people.ts';
import { keepCards } from '../friction/cards.ts';
import type { DeskRow } from '../desk/queue.ts';
import { readMoves } from '../toolshed/moves.ts';
import { NO_WEIGHT } from '../desk/weight.ts';

type Scopes = Parameters<typeof unitsOf>[0];

/** An admin, a System reader, an org reader, a person with no role, and the Harbor space the admin archived. */
const control = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'Harbor' }) });
  const slug = (made.body as { slug: string }).slug;
  await t.json(`/api/v1/workspaces/${slug}/archive`, { method: 'POST', headers: admin });
  return { admin, slug, reader: (await t.bearer('reader', { system: 'reader' })).headers, orgReader: (await t.bearer('org-reader', { reader: true })).headers, plain: (await t.bearer('plain')).headers };
});

const TREE = `source: hub
scopes:
  - id: harbor
    name: Harbor
    kind: organization
  - id: finance
    name: Finance
    kind: department
    parent: harbor
  - id: payments
    name: Payments
    kind: program
    parent: finance
    steward: steward@example.com
  - id: ledger
    name: Ledger
    kind: program
    parent: finance
workspaces:
  books: ledger
  pay: payments
`;
const WORKS = { steward: 'payments', dan: 'payments', ann: 'payments', ben: 'payments', cy: 'payments', zed: 'ledger' } as const;
type Worker = keyof typeof WORKS;
/** What each asked and cost Sprout today: none of it, nor any sum of it, comes out twice the same. */
const USD: Readonly<Record<Worker, number>> = { steward: 1, dan: 2, ann: 10, ben: 20, cy: 40, zed: 700 };

/** Payments, which its steward leads and Dan, their report, works in with three more; and Ledger beside it, with Zed. */
const team = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  for (const name of ['Books', 'Pay']) await t.json('/api/v1/workspaces', { method: 'POST', headers: admin, body: JSON.stringify({ name }) });
  await (await asPerson(t, admin)).call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  const ids = {} as Record<Worker, string>;
  let orgId = '';
  let headers: Record<string, string> = {};
  for (const name of Object.keys(WORKS) as Worker[]) {
    const b = await t.bearer(name);
    ids[name] = b.principal.userId;
    orgId = b.principal.orgId;
    if (name === 'steward') headers = b.headers;
    for (const slug of ['books', 'pay']) await t.json(`/api/v1/workspaces/${slug}/grants`, { method: 'POST', headers: admin, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: ids[name] }) });
    await t.ctx.db.query('insert into sprout_person_days (org_id, user_id, day, turns, usd) values ($1, $2, $3::date, $4, $5)', [orgId, ids[name], dayOf(), USD[name], USD[name]]);
    const counts = [['hub', '', 1, USD[name]], ['app', 'mail', USD[name], 1], ...(name === 'ann' ? [['app', 'press', 9, 9]] : name === 'zed' ? [['app', 'vault', 5, 5]] : [])];
    for (const [what, key, n, total] of counts) await t.ctx.db.query('insert into sprout_person_counts (org_id, day, user_id, what, key, n, total) values ($1, $2::date, $3, $4, $5, $6, $7)', [orgId, dayOf(), ids[name], what, key, n, total]);
  }
  await t.ctx.db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [orgId, ids.dan, ids.steward]);
  await replacePlaces(t.ctx.db, orgId, (Object.keys(WORKS) as Worker[]).map((name) => ({ person: [`${name}@example.com`], scope: WORKS[name] })));
  return { admin, steward: headers, orgId, ids };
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

  test('a System reader reads the page with every part, no undo, and nobody’s own use; anyone else is refused, by page or by agent; and a key used in an earlier month reads as never used', async () => {
    const t = await control();
    const { admin, reader, orgReader, plain, slug } = t.made;
    const who = (await t.bearer('plain')).principal;
    const before = dayFrom(dayOf(), -40);
    await t.ctx.db.query("insert into gateway_unreported (org_id, month, who, user_id, day, at, usd) values ($1, $2, $3, $3, $4::date, $5, 2)", [who.orgId, before.slice(0, 7), who.userId, before, dayStartOf(before)]);
    const m = (await pageModel(t, '/hub', reader, 'hub')).view;
    const full = (await pageModel(t, '/hub', admin, 'hub')).view;
    expect(full.changes.find((c) => c.what.includes('archived'))?.undo?.url).toBe(`/api/v1/admin/workspaces/${slug}/restore`);
    expect([m.parts.map((x) => x.id), m.changes.every((c) => !c.undo), !!m.everybody, full.everybody]).toEqual([full.parts.map((x) => x.id), true, true, undefined]);
    expect(m.people.every((x) => x.last === null && !x.asked.length)).toBe(true);
    expect(full.people.find((x) => x.id === who.userId)?.last).toBe(40);
    expect((await t.app.request('/hub', { headers: plain })).status).toBe(403);
    expect((await t.app.request('/hub', { headers: orgReader })).status).toBe(403);

    const root = await agent(t, admin);
    expect(await root.call('vantage_read', { addresses: ['hub#changed-by-people'] })).toContain(`POST /api/v1/admin/workspaces/${slug}/restore`);
    expect(await (await agent(t, reader)).call('vantage_read', { addresses: ['hub#what-runs'] })).toContain('Connectors:');
    expect((await (await agent(t, plain)).attempt('vantage_read', { addresses: ['hub'] })).text).toContain('for System readers, System admins, and Platform admins');
  });

  test('a team’s steward reads another team’s people, spaces, or numbers, or what one of their own used that is not theirs to see, on the page, by agent, or in a sheet', async () => {
    const t = await team();
    const { admin, steward, orgId, ids } = t.made;
    const page = async () => (await pageModel(t, '/hub', steward, 'hub')).view;
    const m = await page();
    expect([m.team, m.people.map((x) => x.name).sort(), m.departments.map((d) => d.name), m.spaces.map((w) => w.slug)]).toEqual(['Payments', ['ann', 'ben', 'cy', 'dan', 'steward'], ['Payments'], ['pay']]);
    // An id or a version is random, and may spell any of these by chance.
    const said = (x: string) => x.replace(/version \w+|(?<![\w-])[\w-]{22}(?![\w-])/g, '');
    expect(said(JSON.stringify(m))).not.toMatch(/zed|books|ledger|finance|vault|700/i);
    // Their own numbers and their report's, and one line for the other three.
    expect([m.people.filter((x) => used(x)).map((x) => [x.name, used(x)]).sort(), m.apart.map((a) => [a.people, used(a)])]).toEqual([[['dan', 2], ['steward', 1]], [[3, 70]]]);
    expect(m.people.filter((x) => x.hidden).every((x) => x.last === null && !x.asked.length && !x.counted && x.limit === null && !x.trend && Object.values(x.hold).every(([n, bad]) => n === null && !bad))).toBe(true);
    // Mail is counted for all five; Press, which only Ann has, is not.
    expect([m.everybody?.trend['mail'], m.everybody?.trend['press'], failing(shownOf(m, {})).fails, m.everybody?.asked.at(-1)]).toEqual([[[13, 73, 5]], [], 5, 73]);
    expect([m.parts, m.changes, m.answers, m.seats, m.gives, Object.values(m.whole).flat()]).toEqual([[], [], [], {}, false, []]);

    const bot = await agent(t, steward);
    const text = await bot.call('vantage_read', { addresses: ['hub'] });
    expect(text).toContain('Payments: 5 people');
    expect(said(text)).not.toMatch(/zed|books|ledger|vault|700|## What runs/i);
    expect(text.split('\n').find((l) => l.startsWith('- ann '))).not.toMatch(/\$|last used/);

    const sheet = (at: string) => t.json(`/api/v1/admin/pane/${at}`, { headers: steward });
    const ann = (await sheet(`person/${ids.ann}`)).body as { acts: unknown[]; groups: unknown[]; ways: Record<string, string> };
    expect([ann.acts, ann.groups, Object.values(ann.ways)]).toEqual([[], [], ['by their own grant']]);
    expect([(await sheet(`person/${ids.zed}`)).status, (await sheet('part/keys')).status, (await sheet('tool/vault')).body]).toEqual([404, 403, { acts: [], groups: [] }]);
    expect((await t.json('/api/v1/admin/tools', { method: 'POST', headers: steward, body: JSON.stringify({ who: [`user:${ids.ann}`], give: ['mail'] }) })).status).toBe(403);

    // With two left, their total would say whose it is; with a grant on the scope, each is theirs to see.
    await t.ctx.db.query("update person_places set scope = 'ledger' where org_id = $1 and address = 'cy@example.com'", [orgId]);
    const few = await page();
    expect([few.apart, [...few.people].reduce((n, x) => n + used(x), 0), few.everybody?.asked.at(-1), few.everybody?.trend['mail'], few.says.at(-1)?.includes('leave out 2 people')]).toEqual([[], 3, 3, [[13, 3, 2]], true]);
    await t.ctx.db.query("insert into analytics_grants (id, org_id, scope, subject_kind, subject_id, granted_by) values ('g1', $1, 'payments', 'user', $2, $2)", [orgId, ids.steward]);
    const granted = await page();
    expect([granted.everybody, granted.people.map((x) => used(x)).sort((a, b) => a - b), JSON.stringify(granted).includes('zed')]).toEqual([undefined, [1, 2, 10, 20], false]);
    expect((await pageModel(t, '/hub', admin, 'hub')).view.people.some((x) => x.name === 'zed')).toBe(true);
  });

  test('a name only a tracker mentioned is counted, flagged, or shown by its id on a page, the API, or the text; a person who could have an agent is not; and a name cannot be found and joined to its person', async () => {
    const rings = [{ name: 'some', people: ['kit@example.com'] }];
    const shed = async (url: string, init?: RequestInit): Promise<Response> => {
      const at = new URL(url).pathname;
      if (at === '/v1/shed') return Response.json({ tools: [{ kind: 'plugin', name: 'mail' }], packs: [{ name: 'post', tools: ['plugin/mail'], rings }] });
      if (at === '/v1/entries') return Response.json({ entries: [] });
      return Response.json({ people: (JSON.parse(String(init?.body)) as { people: string[] }).people.map((person) => ({ person, laptop: [], session: person === 'kit@example.com' ? [{ pack: 'post', ring: 'some' }] : [] })) });
    };
    const t = await team({ fetch: shed as typeof fetch, env: { TOOLSHED_URL: 'https://shed.example.com', TOOLSHED_TOKEN: 'shed-token' } });
    const { admin, steward, orgId, ids } = t.made;
    const reader = (await t.bearer('reader', { system: 'reader' })).headers;
    const add = (account: string, name?: string, email?: string) => t.ctx.db.transaction((tx) => pendingTrackerPerson(tx, orgId, { address: `tracker:jira.example.com/${account}`, name, email }));
    // The directory places one, and the shed names the other: neither signed in yet.
    const [placed, listed] = [await add('acc-1', 'Fay', 'fay@example.com'), await add('acc-2', 'Kit', 'kit@example.com')];
    await t.ctx.db.query("insert into person_places (org_id, address, scope) values ($1, 'fay@example.com', 'ledger')", [orgId]);
    const [zed, bare, gone] = [await add('acc-3', 'Z.E.D'), await add('acc-4'), await add('acc-5', 'Old Hand', 'old@example.com')];
    const names = [zed, bare, gone].sort();

    const m = (await pageModel(t, '/hub', admin, 'hub')).view;
    const users = (await t.json('/api/v1/admin/users', { headers: admin })).body as { users: { id: string }[]; imported: { id: string }[] };
    expect([m.names?.map((x) => x.id).sort(), users.imported.map((x) => x.id).sort()]).toEqual([names, names]);
    expect(m.people.map((x) => x.id).sort()).toEqual(users.users.map((x) => x.id).sort());
    expect([placed, listed, ids.zed].every((id) => m.people.some((x) => x.id === id)) && !m.people.some((x) => names.includes(x.id))).toBe(true);
    expect([Object.keys(m.reads!.people).length, m.reads!.sources[0]!.has]).toEqual([m.people.length, m.people.length]);
    expect((await t.app.request(`/hub/people/${zed}`, { headers: admin })).status).toBe(200);
    const bot = await agent(t, admin);
    const text = await bot.call('vantage_read', { addresses: ['hub'] });
    expect([text.includes(`${m.people.length} people`), text.includes('3 more names came from an issue tracker')]).toEqual([true, true]);

    const sheet = async (headers: Record<string, string>, at = '') => t.json(`/api/v1/admin/pane/names${at}`, { headers });
    const seen = (await sheet(admin)).body as unknown as Sheet;
    expect(seen.groups.map((g) => [g.title, g.rows.map((r) => [r.name, r.line])])).toEqual([
      ['Looks like somebody here', [['Z.E.D', 'Looks like zed. jira.example.com']]],
      ['The rest', [['An account with no name', 'jira.example.com, account acc-4'], ['Old Hand', 'jira.example.com, old@example.com']]],
    ]);
    expect(await bot.call('vantage_read', { addresses: ['hub/names'] })).toContain(`Looks like zed (${ids.zed})`);
    expect([((await sheet(reader)).body as unknown as Sheet).groups[0]!.rows[0]!.act, (await sheet(steward)).status]).toEqual([undefined, 403]);

    const join = async (headers: Record<string, string>, id: string, person: string) => (await t.json(`/api/v1/admin/pane/names/${id}/join`, { method: 'POST', headers, body: JSON.stringify({ person }) })).status;
    // Never by who only reads, never a person who counts, and never onto another such name.
    expect([await join(reader, zed, ids.zed), await join(steward, zed, ids.zed), await join(admin, placed, ids.zed), await join(admin, zed, gone)]).toEqual([403, 403, 404, 404]);
    expect([await join(admin, zed, 'zed@example.com'), await join(admin, zed, ids.zed)]).toEqual([200, 404]);
    // The sheet opened at that name shows the list without it.
    expect(((await sheet(admin, `/${zed}`)).body as unknown as Sheet).groups.map((g) => g.title)).toEqual(['Names']);
    expect((await t.ctx.db.query<{ user_id: string }>("select user_id from person_addresses where address = 'tracker:jira.example.com/acc-3'"))[0]?.user_id).toBe(ids.zed);
    const after = (await pageModel(t, '/hub', admin, 'hub')).view;
    expect([after.names?.length, after.people.length, after.changes.some((c) => c.what === 'joined a name from an issue tracker to zed')]).toEqual([2, m.people.length, true]);
  });

  test('a source reads as an id, as the organization’s own row does, or as somebody’s address', () => {
    const scope = (id: string, name: string, kind: string) => ({ id, name, kind, facets: [], profile: {} }) as unknown as Scopes[number];
    const unit = unitsOf([scope('org-1', 'Harbor Goods', 'organization'), scope('dep-1', 'Order Desk', 'department')]);
    const ann = { id: 'ann', email: 'ann@example.com', displayName: 'Ann Example', subject: 'ann', disabled: false, pending: false, photo: null, makesSpaces: false };
    const folk = { everyone: [ann], byId: new Map([['ann', ann]]), addresses: [], byAddress: new Map([['ann@example.com', 'ann']]) };
    const entry = (name: string, o: object = {}) => ({ name, unit: name, above: [], ...o });
    const entries = [entry('harbor-goods'), entry('harbor-goods-words', { unit: 'Harbor Goods', layer: 'all' }), entry('Harbor Goods', { layer: 'more' }), entry('order-desk'), entry('night-shift'), entry('desk-leads', { title: 'Desk leaders' }), entry('ann@example.com'), entry('new-at-example', { person: 'new@example.com' })];
    // The entry that stands for the organization is its own row, and is not named again.
    expect([rootOf(entries, unit)?.name, Object.fromEntries(namesOf(entries, unit, folk, 'Harbor Goods'))]).toEqual([
      'harbor-goods',
      { 'harbor-goods-words': 'Harbor goods words', 'Harbor Goods': 'More from Harbor Goods', 'order-desk': 'Order Desk', 'night-shift': 'Night shift', 'desk-leads': 'Desk leaders', 'ann@example.com': 'Ann Example', 'new-at-example': 'new@example.com' },
    ]);
  });

  test('only a Platform admin gives a tool: a team as its group, a person by themself, held at once, and undone; one that needs a second yes waits and is not said to be held; a take that a viewer’s token may not make changes nothing', async () => {
    type Change = { person?: string; group?: string; tool?: string; give: boolean };
    const sent: { changes: Change[]; by: string }[] = [];
    const given = new Set<string>();
    const waiting: unknown[] = [];
    const moves = [{ serial: 7, at: '2026-12-01T00:00:00Z', person: 'plain@example.com', gained: ['cli/press'], lost: ['plugin/mail'] }, { serial: 8, at: '2026-12-01T00:00:00Z', person: 'plain@old.example.com', gained: ['cli/press'], lost: null }];
    let refuse = false;
    const shed = async (url: string, init?: RequestInit): Promise<Response> => {
      const at = new URL(url);
      if (at.pathname === '/v1/moves') return Response.json({ items: moves.filter((m) => m.serial > Number(at.searchParams.get('after'))) });
      if (at.pathname === '/v1/shed')
        return Response.json({
          tools: [{ kind: 'plugin', name: 'mail' }, { kind: 'cli', name: 'press' }, { kind: 'app', name: 'desk' }, { kind: 'plugin', name: 'vault' }],
          packs: [
            { name: 'post', tools: ['plugin/mail', 'app/desk', 'plugin/vault'], rings: [{ name: 'some', people: ['admin@example.com'] }] },
            { name: 'given', given: true, tools: ['plugin/mail'], rings: [{ name: 'mail', people: [...given] }] },
          ],
        });
      const body = JSON.parse(String(init?.body)) as { people: string[]; changes: Change[]; by: string };
      if (at.pathname === '/v1/holdings')
        return Response.json({ changes: true, waiting, people: body.people.map((person) => ({ person, unkept: true, laptop: given.has(person) ? [{ pack: 'given', ring: 'mail' }] : [], session: [...(person === 'admin@example.com' ? [{ pack: 'post', ring: 'some' }] : []), ...(given.has(person) ? [{ pack: 'given', ring: 'mail' }] : [])] })) });
      if (refuse) return Response.json({ error: 'no' }, { status: 403 });
      sent.push(body);
      const asks = body.changes.filter((c) => c.tool === 'plugin/vault');
      if (asks.length) waiting.push({ id: 'ask1', askedAt: '2026-12-01T00:00:00Z', by: body.by, changes: asks, reasons: ['vault is meant for other people.'], state: 'waiting', url: 'https://runs.example.com/1' });
      for (const c of body.changes) if (c.person && c.tool === 'plugin/mail') given[c.give ? 'add' : 'delete'](c.person);
      return Response.json({ changed: asks.length < body.changes.length, laptop: body.changes.filter((c) => !asks.includes(c)).map((c) => c.tool), asked: waiting[0] && asks.length ? waiting[0] : null });
    };
    const t = await control({ fetch: shed as typeof fetch, env: { TOOLSHED_URL: 'https://shed.example.com', TOOLSHED_TOKEN: 'shed-token' } });
    const { admin, reader, plain } = t.made;
    const who = (await t.bearer('plain')).principal;
    const act = (headers: Record<string, string>, body: unknown, path = '') => t.json(`/api/v1/admin/tools${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    const page = async () => (await pageModel(t, '/hub', admin, 'hub')).view;
    const holds = async (tool = 'mail') => (await page()).people.find((x) => x.id === who.userId)?.hold[tool] !== undefined;
    const acts = async () => (await t.ctx.db.query<{ what: string }>("select what from audit where what like 'tool.%' order by at, id")).map((r) => r.what);
    const one = { who: [`user:${who.userId}`], give: ['mail'] };
    for (const headers of [reader, plain]) expect((await act(headers, one)).status).toBe(403);
    for (const sheet of [`person/${who.userId}`, 'tool/mail', 'part/keys']) expect([sheet, (await t.app.request(`/api/v1/admin/pane/${sheet}`, { headers: plain })).status, (await t.app.request(`/api/v1/admin/pane/${sheet}`, { headers: reader })).status]).toEqual([sheet, 403, 200]);
    expect([sent.length, await holds()]).toEqual([0, false]);
    // A tool nobody holds can still be given; one that comes with a whole pack cannot.
    expect([(await page()).tools.filter((x) => x.nobody).map((x) => [x.id, x.on]), (await pageModel(t, '/hub', reader, 'hub')).view.tools.some((x) => x.nobody)]).toEqual([[['press', 'computer']], false]);
    const said = (await act(admin, one)).body as { message: string };
    expect([sent.at(-1)?.by, sent.at(-1)?.changes, await holds()]).toEqual(['admin@example.com', [{ person: 'plain@example.com', name: 'plain@example.com', tool: 'plugin/mail', give: true }] as never, true]);
    // Their computer does not follow yet, so the page never says the tool is there.
    expect([said.message.includes('in Sprout alone'), (await page()).tools.find((x) => x.id === 'mail')?.on]).toEqual([true, 'sprout']);
    const done = (await t.ctx.db.query<{ id: string }>("select id from audit where what = 'tool.give'"))[0]!.id;
    expect((await act(admin, {}, `/undo/${done}`)).status).toBe(200);
    expect(await holds()).toBe(false);
    await t.ctx.db.query("insert into teams (id, org_id, slug, name, external_group) values ('tm', $1, 'deck', 'Deck', 'group-1')", [who.orgId]);
    expect((await act(admin, { who: ['team:deck'], give: ['press'] })).status).toBe(200);
    expect(sent.at(-1)?.changes).toEqual([{ group: 'group-1', name: 'Deck', tool: 'cli/press', give: true }] as never);
    // An app is installed with its whole pack, so nobody is given it by itself.
    expect((await act(admin, { ...one, give: ['desk'] })).status).toBe(409);

    const asked = (await act(admin, { ...one, give: ['vault', 'mail'] })).body as { message: string };
    expect(asked.message).toContain('Vault for plain waits for a second yes. vault is meant for other people.');
    const waits = await page();
    const need = waits.needs.find((n) => n.id === 'tools:ask1');
    expect([await holds('vault'), await holds(), need?.person, need?.act?.href]).toEqual([false, true, who.userId, 'https://runs.example.com/1']);
    expect(waits.people.find((x) => x.id === who.userId)?.waits).toEqual({ vault: 'https://runs.example.com/1' });
    refuse = true;
    expect([(await act(admin, { who: one.who, take: ['mail'] })).status, await holds()]).toEqual([409, true]);
    expect((await acts()).sort()).toEqual(['tool.ask', 'tool.give', 'tool.give', 'tool.give', 'tool.take']);

    // A move in the directory is told once, however often it is read and whichever of a person's addresses it names, and is nobody's to undo.
    await t.ctx.db.query("insert into person_addresses (org_id, address, user_id, source) values ($1, 'plain@old.example.com', $2, 'admin')", [who.orgId, who.userId]);
    expect([(await readMoves(t.ctx, who.orgId)).moves, (await readMoves(t.ctx, who.orgId)).moves]).toEqual([1, 0]);
    expect((await page()).changes.filter((c) => c.who === 'The directory').map((c) => [c.what, c.person, c.undo]).sort()).toEqual([
      ['gave Press to plain', who.userId, undefined],
      ['took Mail back from plain', who.userId, undefined],
    ]);
    const told = await t.ctx.db.query<{ title: string; body: string }>("select title, body from notifications where org_id = $1 and kind = 'insight'", [who.orgId]);
    expect(told.map((n) => [n.title, n.body.split('\n')[0]])).toEqual([['plain changed teams, and their tools changed too', 'They got Press. They lost Mail.']]);
  });

  test('a number the page narrows is about somebody else, a person stands twice or under a department that is not theirs, or its cuts lose money; and an old address leads nowhere', async () => {
    const person = (id: string, team: string, spend: number[], more: Partial<PanePerson> = {}): PanePerson => ({ id, name: id, teams: [team], depts: [], title: '', role: '', hold: {}, gaps: [], spaces: {}, last: 0, spend, rep: spend.map(() => 0), seen: [], asked: [], counted: 0, limit: null, cuts: { space: {}, model: {}, job: {} }, ...more });
    const people = [person('ann', 'a', [3, 4], { depts: ['web', 'tech'], teams: ['a', 'b'], hold: { mail: [10, 5] }, trend: { mail: [[13, 10, 5]] }, cuts: { space: { Shop: 6 }, model: {}, job: {} } }), person('ben', 'a', [1, 0], { depts: ['tech'], hold: { mail: [4, 0] }, trend: { mail: [[13, 4, 0]] }, spaces: { shop: 'read' } }), person('cat', 'b', [2, 2], { gaps: ['mail'], spaces: { shop: 'edit' } })];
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
    // A busy today never leaves the month's forecast under what it used already.
    expect([paceOf({ runs: 4 }, [2, 2, 9]), paceOf({ runs: 4 }, [2, 2, 1]), paceOf({ runs: 3 }, [2, 2, 9])]).toEqual([15, 8, undefined]);
    const cut = cutOf(people, 'space');
    expect([cut.map((r) => [r.name, r.usd]), cut.reduce((t, r) => t + r.usd, 0)]).toEqual([[['Shop', 6], ['Not known', 6]], 12]);

    const t = await control();
    const to = async (path: string) => (await t.app.request(path, { headers: t.made.admin })).headers.get('location');
    expect(await Promise.all(['/admin', '/admin/people', '/admin/people/u1', '/admin/people-and-agents?tab=agents', '/admin/money?month=2026-11', '/admin/sprout', '/admin/sprout/cost'].map(to))).toEqual(['/hub', '/hub', '/hub/people/u1', '/hub?sheet=part%3Aagents', '/hub?month=2026-11', '/hub', '/hub']);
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
