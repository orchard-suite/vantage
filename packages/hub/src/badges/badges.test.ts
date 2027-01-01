/** Badges on a hub (VAN-5102): what only a person's own hand earns, what others may see, and what is never lost. */
import { describe, expect, test } from 'bun:test';
import { createLogger } from '../log.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { VIEW_AS_COOKIE } from '../auth/view-as.ts';
import { setOrgSetting } from '../org-settings.ts';
import { pageModel, world, type TestApp } from '../testing.ts';
import { BADGES } from './catalog.ts';
import { FIRSTS } from './firsts.ts';
import { addDeeds, someones } from './keep.ts';
import { judge } from './judge.ts';
import { badgePass } from './pass.ts';
import { moveBadges, want } from './people.ts';
import { allBadges } from './progress.ts';
import { keepBuilders } from '../people/builders.ts';
import { join } from '../tracking/asker-join.ts';
import { move, note, put } from '../tracking/write.ts';
import { shellNav } from '../web/shell-data.ts';

type Headers = Record<string, string>;
const signedIn = (name: string): Headers => ({ 'x-forwarded-user': name, 'x-forwarded-email': `${name}@example.com` });
const log = createLogger('error');

const send = (t: TestApp, method: string, path: string, headers: Headers, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { ...headers, 'content-type': 'application/json', origin: 'http://hub.test' }, body: JSON.stringify(body) });

/** Everything a person did read, and their badges worked out. */
async function passed(t: TestApp, ...ids: string[]): Promise<void> {
  await want(t.ctx.db, ids.map((user) => ({ user, groups: [] })));
  await t.ctx.db.query('update badge_people set full_at = null where user_id = any($1::text[])', [ids]);
  while (await badgePass(t.ctx, log));
}
const held = async (t: TestApp, id: string): Promise<string[]> => (await t.ctx.db.query<{ badge: string }>('select distinct badge from badge_awards where user_id = $1 order by 1', [id])).map((r) => r.badge);

/** Ada runs the hub. Ada and Bob each signed in, and Ada wrote a page in a space Bob may not open. */
const shop = world(async (t) => {
  const [ada, bob] = [signedIn('ada'), signedIn('bob')];
  const admin = await t.bearer('ada', { system: 'platform' });
  const other = await t.bearer('bob');
  for (const h of [ada, bob]) expect((await t.app.request('/', { headers: { ...h, cookie: 'vt_pass=1' } })).status).toBeLessThan(400);
  expect((await send(t, 'POST', '/workspaces', ada, { slug: 'vault', name: 'Vault' })).status).toBe(201);
  const doc = await send(t, 'POST', '/workspaces/vault/documents', ada, { name: 'Till codes', yaml: 'title: Till codes\nviews:\n  - { id: page, title: Till codes, kind: doc, file: pages/codes.md }\n', pages: { 'pages/codes.md': '## Codes\n\nEach till has a code of its own, and only the floor lead may change one of them.\n' } });
  expect(doc.status).toBe(201);
  const ids = { ada: admin.principal.userId, bob: other.principal.userId };
  await passed(t, ids.ada, ids.bob);
  return { ada, bob, ids, token: admin.headers, principal: admin.principal, his: other.principal };
});

describe('what only the person\'s own hand does', () => {
  test('a token or an agent notes an act, answers a question, presses prestige, or gives Founding Member', async () => {
    const t = await shop();
    const { token, ids, ada } = t.made;
    const page = shippedGuide().pages.get('badges')!;
    const calls: [string, string, unknown][] = [
      ['POST', '/badges/did', { deed: 'presented' }],
      ['POST', '/help/answers', { page: page.id, question: 'x', choice: 'y' }],
      ['POST', '/help/quizzes', { quiz: 'words' }],
      ['POST', '/badges/looked', { upTo: new Date().toISOString() }],
      ['POST', `/badges/${BADGES.find((b) => b.climb)!.id}/prestige`, { round: 1 }],
      ['PUT', '/badges/picks', { badges: [] }],
      ['POST', '/admin/badges/founders', { person: ids.bob, words: 'Opened the first till.' }],
      ['POST', '/admin/badges/founders/give', { people: [ids.bob] }],
    ];
    for (const [method, path, body] of calls) expect([path, (await send(t, method, path, token, body)).status]).toEqual([path, 403]);
    expect((await send(t, 'POST', '/badges/did', ada, { deed: 'presented' })).status).toBe(200);
  });

  test('a question tells which answer is right before the person picks', async () => {
    const t = await shop();
    const page = shippedGuide().pages.get('badges')!;
    const drawn = await send(t, 'POST', '/help/quizzes', t.made.ada, { quiz: 'words' });
    expect(drawn.status).toBe(200);
    expect(Object.keys((drawn.body['questions'] as object[])[0]!).sort()).toEqual(['ask', 'choices', 'id']);
    const text = await (await t.app.request('/guide/badges', { headers: { ...t.made.ada, 'x-vantage-page': '1' } })).text();
    expect(text).toContain(page.questions[0]!.ask);
    expect(text).not.toContain(page.questions[0]!.why);
  });
});

describe('what others see', () => {
  test('a person\'s badges wait for them to look first, show though they hide them, or their page names a thing the reader may not open', async () => {
    const t = await shop();
    const { ada, bob, ids } = t.made;
    const seen = async () => (await pageModel(t, `/people/${ids.ada}`, bob, 'person').catch(async () => pageModel(t, (await t.app.request(`/people/${ids.ada}`, { headers: bob })).headers.get('location')!, bob, 'person'))).view;
    const card = (id: string, h: Headers, q = '') => send(t, 'GET', `/badges/${id}/card${q}`, h, undefined);
    const hers = `?of=${ids.ada}`;
    const hide = async (all: boolean): Promise<void> => expect((await send(t, 'PUT', '/me/prefs', ada, { 'badges.hide': { all, ids: [] } })).status).toBe(200);
    await hide(true);
    expect((await seen()).profile.badges).toMatchObject({ total: 0, badges: [], firsts: [] });
    expect((await card('first-draft', bob, hers)).status).toBe(404);
    await hide(false);
    const after = await seen();
    expect(after.profile.badges!.total).toBeGreaterThan(0);
    // Counts and what comes next are the person's own, on the page and on the card over each badge.
    expect(after.own).toBeUndefined();
    expect((await card('first-draft', ada)).body['card']).toMatchObject({ does: expect.stringMatching(/^You /), next: { count: 1 } });
    for (const [h, q] of [[bob, hers], [ada, `${hers}&as=others`]] as const) {
      const seen = (await card('first-draft', h, q)).body['card'] as { does: string; next?: unknown };
      expect([seen.does.startsWith('You '), seen.next]).toEqual([false, undefined]);
    }
    // One she has not earned says nothing to him, a surprise says nothing to her, and the admins' list opens for admins.
    expect((await card('goldsmith', bob, hers)).status).toBe(404);
    expect((await card(BADGES.find((b) => b.surprise)!.id, ada)).status).toBe(404);
    expect([(await card('goldsmith', bob, '?list=1')).status, (await card('goldsmith', ada, '?list=1')).status]).toEqual([404, 200]);
    expect(JSON.stringify(after)).not.toContain('Till codes');
    const text = await send(t, 'GET', `/text/read?address=people/${ids.ada}`, bob, undefined);
    expect(JSON.stringify(text.body)).toContain('## Badges');
    expect(JSON.stringify(text.body)).not.toContain('Till codes');
  });

  test('a profile leaves out who someone reports to or leads, names one who left as a colleague, or gives a time zone nobody set', async () => {
    const t = await shop();
    const { ada, bob, ids } = t.made;
    const db = t.ctx.db;
    const [cy, dee] = [(await t.bearer('cy')).principal.userId, (await t.bearer('dee')).principal.userId];
    const org = (await db.query<{ org_id: string }>('select org_id from users where id = $1', [ids.ada]))[0]!.org_id;
    for (const id of [ids.bob, cy, dee]) await db.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [org, id, ids.ada]);
    await db.query("insert into person_roles (org_id, user_id, role, team, office) values ($1, $2, 'Floor lead', 'Stores', 'North office')", [org, ids.ada]);
    await db.query('update users set disabled_at = now() where id = $1', [dee]);
    const of = async (id: string, h: Headers) => (await pageModel(t, (await t.app.request(`/people/${id}`, { headers: h })).headers.get('location') ?? `/people/${id}`, h, 'person')).view.profile;
    const hers = await of(ids.ada, bob);
    expect(hers).toMatchObject({ role: 'Floor lead', team: 'Stores', office: 'North office', email: 'ada@example.com', beside: [] });
    expect([hers.manager, hers.zone, hers.teams, hers.leads.map((x) => x.id).sort()]).toEqual([undefined, undefined, undefined, [ids.bob, cy].sort()]);
    const his = await of(ids.bob, bob);
    expect([his.manager?.id, his.manager?.role, his.email, his.leads, his.beside.map((x) => x.id)]).toEqual([ids.ada, 'Floor lead', undefined, [], [cy]]);
    await send(t, 'PUT', '/me/prefs', bob, { 'time.zone': 'Europe/Berlin' });
    expect((await of(ids.bob, ada)).zone).toBe('Europe/Berlin');
    const text = JSON.stringify((await send(t, 'GET', `/text/read?address=people/${ids.bob}`, ada, undefined)).body);
    expect(text).toContain('Reports to [');
  });

  test('a profile says a space is on an epic nobody works on now, or on nothing while one is being built', async () => {
    const t = await shop();
    const { ada } = t.made;
    expect((await send(t, 'POST', '/workspaces/vault/documents', ada, { name: 'Vault roadmap', yaml: 'title: Vault roadmap\nkind: { prefix: VLT, name: Epic, base: roadmap-item }\nviews: []\n' })).status).toBe(201);
    for (const title of ['Every till opens faster', 'Every drawer counts itself']) expect((await send(t, 'PUT', '/items', { ...ada, 'idempotency-key': title }, { kind: 'VLT', title })).status).toBeLessThan(300);
    const now = async () => (await pageModel(t, '/w/ada', ada, 'person')).view.profile.runs.find((w) => w.slug === 'vault')?.now;
    const put = (title: string, state: string) => t.ctx.db.query("update item_rows set state = $2, class = 'in-progress' where title = $1", [title, state]);
    await put('Every till opens faster', 'resting');
    expect(await now()).toBeUndefined();
    await put('Every drawer counts itself', 'building');
    expect(await now()).toBe('Every drawer counts itself');
  });

  test('a space\'s People page lists someone only let in, names a space the reader may not open, or holds another count than the panel', async () => {
    const t = await shop();
    const { ada, bob, ids } = t.made;
    const db = t.ctx.db;
    const cy = await t.bearer('cy');
    await send(t, 'POST', '/workspaces', ada, { slug: 'floor', name: 'Floor' });
    for (const id of [ids.bob, cy.principal.userId]) await send(t, 'POST', '/workspaces/floor/grants', ada, { role: 'author', subjectKind: 'user', subjectId: id });
    // Bob finished an item on the floor, and one in the vault before he was let out of it.
    for (const [space, prefix] of [['floor', 'FLR'], ['vault', 'VLT']] as const) {
      await send(t, 'POST', `/workspaces/${space}/documents`, ada, { name: `${space} work`, yaml: `title: ${space} work\nkind: { prefix: ${prefix}, name: Work, base: work-item }\nviews: []\n` });
      expect((await send(t, 'PUT', '/items', { ...ada, 'idempotency-key': prefix }, { kind: prefix, title: 'Label the shelves' })).status).toBeLessThan(300);
    }
    const items = await db.query<{ id: string }>('select id from items');
    expect(items.length).toBe(2);
    await addDeeds(db, (await someones(db, [ids.bob])).get(ids.bob)!, 'did', items.map((i) => ({ deed: 'proven' as const, thing: i.id, at: new Date() })));
    await keepBuilders(db, [ids.bob]);
    const page = await pageModel(t, '/w/floor/people', bob, 'people');
    expect(page.view.groups.map((g) => [g.title, g.people.map((x) => x.id)])).toEqual([['Runs it', [ids.ada]], ['Works in it', [ids.bob]]]);
    const text = await send(t, 'GET', '/text/read?address=people/floor', bob, undefined);
    expect(JSON.stringify(text.body)).toContain('Runs Floor');
    expect(JSON.stringify([page, text.body])).not.toContain('Vault');
    expect((await shellNav(t.ctx, t.made.his)).spaces['floor']).toMatchObject({ people: 2 });
    expect((await t.app.request('/w/vault/people', { headers: bob })).status).toBe(403);
  });

  test('an admin viewing as someone reads their progress, or acts for their badges', async () => {
    const t = await shop();
    const { ada, bob, ids } = t.made;
    const started = await t.app.request('/view-as', { method: 'POST', headers: { ...ada, origin: 'http://hub.test', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ person: ids.bob }).toString() });
    const viewing = { ...ada, cookie: started.headers.getSetCookie().find((c) => c.startsWith(VIEW_AS_COOKIE))!.split(';')[0]! };
    const home = (await t.app.request(`/people/${ids.bob}`, { headers: bob })).headers.get('location')!;
    expect((await pageModel(t, home, bob, 'person')).view.own).toBeDefined();
    const view = (await pageModel(t, home, viewing, 'person')).view;
    expect([view.mine, view.own]).toEqual([false, undefined]);
    expect((await send(t, 'POST', '/badges/did', viewing, { deed: 'presented' })).status).toBe(403);
  });

  test('practice shows a badge, or opening keeps what practice gave', async () => {
    const t = await shop();
    const { ada, bob, ids } = t.made;
    const db = t.ctx.db;
    await db.query("update badge_orgs set state = 'practice', opened_at = null");
    await send(t, 'POST', '/badges/looked', ada, { upTo: new Date().toISOString() });
    await db.query("insert into badge_awards (org_id, user_id, badge, level, need, earned_at) select org_id, id, 'goldsmith', 1, 10, now() from users where id = $1", [ids.ada]);
    expect((await send(t, 'GET', `/people/${ids.ada}/card`, bob, undefined)).body['badges']).toEqual([]);
    expect((await send(t, 'GET', '/badges/news', ada, undefined)).body).toEqual({});
    expect((await send(t, 'PUT', '/admin/badges', bob, { state: 'on' })).status).toBe(403);
    expect((await send(t, 'PUT', '/admin/badges', ada, { state: 'on' })).status).toBe(200);
    while (await badgePass(t.ctx, log));
    expect((await db.query<{ state: string }>('select state from badge_orgs'))[0]!.state).toBe('on');
    expect(await held(t, ids.ada)).toContain('first-draft');
    expect(await held(t, ids.ada)).not.toContain('goldsmith');
  });

  test('two workers open the badges twice, or open them while one still reads a person', async () => {
    const t = await shop();
    const { ada, ids } = t.made;
    const db = t.ctx.db;
    const state = async () => (await db.query<{ state: string }>('select state from badge_orgs'))[0]!.state;
    await db.query("update badge_orgs set state = 'practice', opened_at = null");
    await send(t, 'PUT', '/admin/badges', ada, { state: 'on' });
    // Another worker holds Bob.
    await db.query("update badge_people set taken_at = now(), wanted_at = null where user_id = $1", [ids.bob]);
    expect(await badgePass(t.ctx, log)).toBe(true);
    expect(await state()).toBe('opening');
    // That worker died: Bob is read whole by the next, and two at once open them once.
    await db.query("update badge_people set taken_at = now() - interval '1 hour' where user_id = $1", [ids.bob]);
    while ((await Promise.all([badgePass(t.ctx, log), badgePass(t.ctx, log)])).some(Boolean));
    expect(await state()).toBe('on');
    expect((await db.query('select 1 from badge_people where taken_at is not null or full_at is null')).length).toBe(0);
    // An account that is off never counts as waiting.
    await db.query("update users set disabled_at = now() where id = $1", [ids.bob]);
    await want(db, [{ user: ids.bob, groups: [] }]);
    expect((await send(t, 'GET', '/admin/badges', ada, undefined)).body['badges']).toMatchObject({ state: 'on', waiting: 0 });
  });
});

test('a request credits the asker for the team\'s work, or the team for the asker\'s', async () => {
  const t = await shop();
  const { ada, ids, principal: team, his: asker } = t.made;
  const third = await t.bearer('cy');
  for (const [slug, prefix] of [['till', 'TIL'], ['floor', 'FLR']] as const) {
    await send(t, 'POST', '/workspaces', ada, { slug, name: slug });
    expect((await send(t, 'POST', `/workspaces/${slug}/documents`, ada, { name: `${slug} desk`, yaml: `title: ${slug} desk\nkind: { prefix: ${prefix}, name: Requests, base: request }\nviews: []\n` })).status).toBe(201);
  }
  let n = 0;
  const k = () => `k${n++}`;
  const ctx = t.ctx;
  await put(ctx, asker, { kind: 'TIL', title: 'The drawer sticks', labels: { type: 'change' } }, k());
  await join(ctx, third.principal, 'TIL-1', true, k());
  await note(ctx, team, 'TIL-1', 'Look at the rail first.', k());
  await note(ctx, team, 'TIL-1', 'We look today.', k(), { audience: 'public' });
  await note(ctx, asker, 'TIL-1', 'It is the left one.', k());
  await put(ctx, team, { item: 'TIL-1', kind: 'FLR' }, k());
  await move(ctx, team, 'FLR-1', { to: 'resolved', note: 'The rail is new.' }, k());
  await move(ctx, asker, 'FLR-1', { to: 'new', note: 'It still sticks.' }, k());
  await move(ctx, team, 'FLR-1', { to: 'resolved', note: 'The drawer is new too.' }, k());
  await passed(t, ids.ada, ids.bob, third.principal.userId);
  const of = async (id: string) => (await ctx.db.query<{ deed: string }>("select distinct deed from badge_deeds where user_id = $1 and source = 'items' order by 1", [id])).map((r) => r.deed);
  expect({ team: await of(ids.ada), asker: await of(ids.bob), third: await of(third.principal.userId) }).toEqual({
    team: ['answered-request', 'case-closed', 'made-right', 'person-answered', 'sent-along', 'sent-on', 'team-note', 'type-answered', 'wrote-to-asker'],
    asker: ['answered-back', 'asked-team', 'idea', 'made', 'said-more'],
    third: ['joined-request'],
  });
});

describe('what is never lost', () => {
  test('a page taken away takes its badge with it, or goes on counting', async () => {
    const t = await shop();
    const { ada, ids } = t.made;
    const pages = async () => Number((await t.ctx.db.query<{ n: string }>("select count(*) as n from badge_deeds where user_id = $1 and deed = 'page'", [ids.ada]))[0]!.n);
    expect(await pages()).toBe(1);
    expect((await send(t, 'DELETE', '/workspaces/vault/documents/till-codes', ada, undefined)).status).toBeLessThan(300);
    await passed(t, ids.ada);
    expect(await pages()).toBe(0);
    expect(await held(t, ids.ada)).toContain('first-draft');
  });

  test('two accounts made one lose a badge, or keep the later day', async () => {
    const t = await shop();
    const { ids } = t.made;
    const db = t.ctx.db;
    const who = await someones(db, [ids.ada, ids.bob]);
    const early = new Date('2026-02-01T12:00:00Z');
    const late = new Date('2026-03-01T12:00:00Z');
    await addDeeds(db, who.get(ids.bob)!, 'did', [{ deed: 'presented', thing: 'once', at: early }, { deed: 'compared', thing: 'once', at: late }]);
    await addDeeds(db, who.get(ids.ada)!, 'did', [{ deed: 'presented', thing: 'once', at: late }]);
    const orgId = who.get(ids.ada)!.orgId;
    for (const id of [ids.ada, ids.bob]) await judge(db, orgId, id);
    await db.transaction((tx) => moveBadges(tx, ids.bob, ids.ada));
    const of = (deed: string) => FIRSTS.find((f) => f.deed === deed)!.id;
    const rows = await db.query<{ badge: string; at: Date }>('select badge, earned_at as at from badge_awards where user_id = $1 and badge = any($2::text[]) order by at', [ids.ada, [of('presented'), of('compared')]]);
    expect(rows).toEqual([{ badge: of('presented'), at: early }, { badge: of('compared'), at: late }]);
    expect(await held(t, ids.bob)).toEqual([]);
  });
});

test('Try next sends a person to a page that is not there, or to a first a hub with no Sprout cannot give', async () => {
  const t = await shop();
  const { ada, principal } = t.made;
  const shown = async () => (await allBadges(t.ctx.db, principal))!.firsts;
  const opens = async (): Promise<unknown[]> => {
    const starts = [...new Set((await shown()).flatMap((s) => s.firsts.flatMap((f) => ('at' in f.start ? [f.start.at] : []))))];
    const opened = await Promise.all(starts.map(async (at) => [at, (await t.app.request(at, { headers: { ...ada, 'x-vantage-page': '1' } })).status] as const));
    return opened.filter(([, status]) => status >= 400);
  };
  expect((await shown()).map((s) => s.set)).toEqual(['Make it yours', 'Plan it and run it', 'At the service desk', 'Every day', 'For admins']);
  expect(await opens()).toEqual([]);
  await setOrgSetting(t.ctx.db, principal.orgId, 'sprout', { hosts: { own_machines: true } });
  await t.ctx.db.query("update users set day_reached = '{microsoft}' where id = $1", [principal.userId]);
  expect((await shown()).flatMap((s) => s.firsts).length).toBe(FIRSTS.length);
  expect(await opens()).toEqual([]);
});
