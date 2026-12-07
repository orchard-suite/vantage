/** The Map (VAN-3126): a person's or a space's roadmap, a lane per program, Mine or Everything. */
import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { read } from '../text/read.ts';
import { hold, move, put } from './write.ts';
import { mapOf } from './scope-map.ts';

const scope = (id: string, name: string, kind: string, parent?: string) => ({ id, name, kind, ...(parent ? { parent } : {}), steward: 'ada@example.com', facets: [], profile: {}, topics: {} });

const kinds = (prefix: string, name: string): string[] => [
  `title: ${name} roadmap\nkind: { prefix: ${prefix}R, name: ${name} roadmap, base: roadmap-item, parts: [${prefix}R, ${prefix}W] }\nviews: []\n`,
  `title: ${name} work\nkind: { prefix: ${prefix}W, name: ${name} work, base: work-item }\nviews: []\n`,
];

/**
 * A department with one team and two programs under it. Ships and Docks
 * serve the programs, Team is the team's space, Loose sits nowhere and
 * holds work with no outcome. Ada owns every space; Bob writes them.
 */
async function world() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('dept', 'Department', 'department'), scope('crew', 'Crew', 'team', 'dept'), scope('p-ships', 'Shipping', 'program', 'crew'), scope('p-docks', 'Docking', 'program', 'crew')]);
  const send = (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  for (const [name, at, prefix] of [['Ships', 'p-ships', 'SH'], ['Docks', 'p-docks', 'DK'], ['Team', 'crew', 'TM'], ['Loose', null, 'LS']] as const) {
    expect((await send('POST', '/workspaces', { name })).status).toBe(201);
    const slug = name.toLowerCase();
    if (at) expect((await send('PUT', `/workspaces/${slug}/scope`, { scope: at })).status).toBe(200);
    for (const yaml of kinds(prefix, name)) expect((await send('POST', `/workspaces/${slug}/documents`, { yaml })).status).toBe(201);
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select $1, org_id, id, 'user', $2, 'author' from workspaces where slug = $3", [`g-${slug}`, bob.principal.userId, slug]);
  }
  await t.ctx.db.query("delete from grants where workspace_id = (select id from workspaces where slug = 'team') and subject_id = $1", [bob.principal.userId]);
  // Ada's outcome in Shipping, with a part Bob owns; Bob's outcome in Docking; work of each; loose work with no outcome.
  await put(t.ctx, ada.principal, { kind: 'SHR', title: 'Faster loading', owner: 'me' }, 'a1');
  await put(t.ctx, bob.principal, { kind: 'SHR', title: 'New cranes', owner: 'me', parent: 'SHR-1' }, 'b1');
  await put(t.ctx, bob.principal, { kind: 'DKR', title: 'Second berth', owner: 'me' }, 'b2');
  await put(t.ctx, ada.principal, { kind: 'DKW', title: 'Survey the berth', owner: 'me' }, 'a2');
  await put(t.ctx, bob.principal, { kind: 'SHW', title: 'Paint the hulls', owner: 'me' }, 'b3');
  await put(t.ctx, bob.principal, { kind: 'LSW', title: 'Sweep the yard', owner: 'me' }, 'b4');
  const personal = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!.slug;
  return { t, ada, bob, personal };
}

const keysIn = (m: { items: readonly { key: string; lane: string }[] }, lane?: string): string[] => m.items.filter((i) => !lane || i.lane === lane).map((i) => i.key).sort();

describe('a person’s map', () => {
  test('Mine draws what they own or asked for, in a lane per program', async () => {
    const { t, ada, personal } = await world();
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' });
    expect(keysIn(m)).toEqual(['DKW-1', 'SHR-1']);
    expect(keysIn(m, 'p-ships')).toEqual(['SHR-1']);
    expect(keysIn(m, 'p-docks')).toEqual(['DKW-1']);
    expect(m.lanes.map((l) => l.text)).toEqual(['Docking', 'Shipping']);
    expect(m.whose.kind).toBe('person');
  });

  test('Everything draws the top outcomes of every program they belong to, and counts the work under each', async () => {
    const { t, ada, personal } = await world();
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' });
    expect(keysIn(m)).toEqual(['DKR-1', 'SHR-1']);
    const lane = (id: string) => m.lanes.find((l) => l.id === id);
    expect(lane('p-ships')).toMatchObject({ text: 'Shipping', drawn: 1, work: 3 });
    expect(lane('space:loose')).toMatchObject({ kind: 'space', drawn: 0, work: 1 });
  });

  test('an opened lane draws its outcomes at every level, and only that lane', async () => {
    const { t, ada, personal } = await world();
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'p-ships' });
    expect(keysIn(m)).toEqual(['SHR-1', 'SHR-2', 'SHW-1']);
    expect(m.lanes.map((l) => l.id)).toEqual(['p-ships']);
    await expect(mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'nowhere' })).rejects.toThrow('not a lane');
    // Far out each lane is a place; an opened lane draws its outcomes.
    expect((await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' })).byPlace).toBe(true);
    expect(m.byPlace).toBeUndefined();
  });

  test('Mine flags what waits on them, and keeps finished work for a window', async () => {
    const { t, ada, bob, personal } = await world();
    // Ada files a job Bob owns, works it, and asks him to review it: it waits on Bob.
    await put(t.ctx, ada.principal, { kind: 'SHW', title: 'Fix the rails', owner: 'bob@example.com' }, 'a3');
    await hold(t.ctx, ada.principal, 'SHW-2', 'me', 'h1');
    await move(t.ctx, ada.principal, 'SHW-2', { to: 'doing' }, 'm1');
    await move(t.ctx, ada.principal, 'SHW-2', { to: 'review', note: 'Please look.' }, 'r1');
    const bobs = ((await t.json('/api/v1/workspaces', { headers: bob.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!.slug;
    const m = await mapOf(t.ctx, bob.principal, bobs, { mode: 'mine' });
    expect(m.waiting).toEqual(['SHW-2']);
    // Ada finishes her survey: done work stays behind today, and leaves once it is older than the window.
    await hold(t.ctx, ada.principal, 'DKW-1', 'me', 'h2');
    await move(t.ctx, ada.principal, 'DKW-1', { to: 'doing' }, 'm2');
    await move(t.ctx, ada.principal, 'DKW-1', { to: 'done' }, 'd2');
    const after = await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' });
    expect(keysIn(after)).toContain('DKW-1');
    // Open work comes first, so the cap leaves out finished work before open work.
    expect(after.items.map((i) => Boolean(i.ended))).toEqual([...after.items].map((i) => Boolean(i.ended)).sort((a, b) => Number(a) - Number(b)));
    await t.ctx.db.query("update item_rows set state_since = now() - interval '200 days' where key = 'DKW-1'");
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' }))).not.toContain('DKW-1');
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'mine', days: 365 }))).toContain('DKW-1');
  });

  test("is their own: another person's map is refused", async () => {
    const { t, bob, personal } = await world();
    await expect(mapOf(t.ctx, bob.principal, personal, { mode: 'mine' })).rejects.toThrow();
  });
});

describe('a space’s map', () => {
  test('Everything draws the outcomes under its scope; Ours draws its people’s work', async () => {
    const { t, ada, bob } = await world();
    const all = await mapOf(t.ctx, ada.principal, 'team', { mode: 'everything' });
    expect(keysIn(all)).toEqual(['DKR-1', 'SHR-1']);
    expect(all.lanes.some((l) => l.id === 'space:loose')).toBe(false);
    expect(keysIn(await mapOf(t.ctx, ada.principal, 'team', { mode: 'mine' }))).toEqual(['DKW-1', 'SHR-1']);
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob-team', org_id, id, 'user', $1, 'viewer' from workspaces where slug = 'team'", [bob.principal.userId]);
    // Ours is its people's work wherever it sits, Bob's loose work too.
    expect(keysIn(await mapOf(t.ctx, ada.principal, 'team', { mode: 'mine' }))).toEqual(['DKR-1', 'DKW-1', 'LSW-1', 'SHR-1', 'SHR-2', 'SHW-1']);
  });
});

describe('the map as text and over the API', () => {
  test('an agent reads lanes, the gap, and the read that opens a lane', async () => {
    const { t, ada, personal } = await world();
    const text = (await read(t.ctx, ada.principal, [`${personal}#map:everything`])).text;
    expect(text).toContain('Your map, Everything: 2 items in 3 lanes');
    expect(text).toContain('Loose (space:loose): 0 drawn, 1 open items of any kind; work with no outcome over it');
    expect(text).toContain('SHR-1');
    const lane = (await read(t.ctx, ada.principal, [`${personal}#map:everything:p-ships`])).text;
    expect(lane).toContain('SHR-2');
    expect(lane).not.toContain('DKR-1');
  });

  test('GET /workspaces/<space>/map answers the same, and refuses a mode it does not know', async () => {
    const { t, ada } = await world();
    const r = await t.json('/api/v1/workspaces/team/map?mode=everything', { headers: ada.headers });
    expect(r.status).toBe(200);
    expect((r.body['items'] as { key: string }[]).map((i) => i.key).sort()).toEqual(['DKR-1', 'SHR-1']);
    expect((await t.json('/api/v1/workspaces/team/map?mode=all', { headers: ada.headers })).status).toBe(400);
  });
});

describe('the map on the rail and in a space', () => {
  test('/map is the reader\'s own, lighting the rail, with Mine and Everything; their own space\'s map leads there', async () => {
    const { t, ada, personal } = await world();
    const m = await pageModel(t, '/map?mode=everything', ada.headers, 'map');
    expect(m.place).toEqual({ kind: 'map' });
    expect(m.view.modes.map((o) => [o.text, o.href, o.on])).toEqual([['Mine', '/map', false], ['Everything', '/map?mode=everything', true]]);
    expect(m.view.mount.map).toEqual({ space: personal, mode: 'everything' });
    const r = await t.app.request(`/w/${personal}/map`, { headers: ada.headers });
    expect(r.headers.get('location')).toBe('/map');
  });

  test("a space's map is its Roadmap line's page, with Ours and Everything; another person's space has none", async () => {
    const { t, ada, bob, personal } = await world();
    const m = await pageModel(t, '/w/team/map', ada.headers, 'map');
    expect(m.node).toBe('map');
    expect(m.view.modes.map((o) => o.text)).toEqual(['Ours', 'Everything']);
    expect(m.view.mount.map).toEqual({ space: 'team', mode: 'mine' });
    expect((await t.app.request(`/w/${personal}/map`, { headers: bob.headers })).status).toBe(404);
  });
});
