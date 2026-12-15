/** The Map (VAN-3126): a person's or a space's roadmap, a lane per program, Mine or Everything. */
import { describe, expect, test } from 'bun:test';
import { pageModel, personCheck, testApp } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { read } from '../text/read.ts';
import { hold, move, put } from './write.ts';
import { mapOf } from './scope-map.ts';
import { link } from './link-write.ts';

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
    expect(keysIn(m)).toEqual(['DKR-2', 'SHR-1']);
    expect(keysIn(m, 'p-ships')).toEqual(['SHR-1']);
    expect(keysIn(m, 'p-docks')).toEqual(['DKR-2']);
    expect(m.lanes.map((l) => l.text)).toEqual(['Docking', 'Shipping']);
    expect(m.whose.kind).toBe('person');
  });

  test('Everything draws the top initiatives of every program they belong to, and counts the work under each', async () => {
    const { t, ada, personal } = await world();
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' });
    expect(keysIn(m)).toEqual(['DKR-1', 'SHR-1']);
    const lane = (id: string) => m.lanes.find((l) => l.id === id);
    expect(lane('p-ships')).toMatchObject({ text: 'Shipping', drawn: 1, work: 3 });
    expect(lane('space:loose')).toMatchObject({ kind: 'space', drawn: 0, work: 1 });
  });

  test('an opened lane draws its initiatives at every level, and only that lane', async () => {
    const { t, ada, personal } = await world();
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'p-ships' });
    expect(keysIn(m)).toEqual(['SHR-1', 'SHR-2', 'SHR-3']);
    expect(m.lanes.map((l) => l.id)).toEqual(['p-ships']);
    await expect(mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'nowhere' })).rejects.toThrow('not a lane');
    // Far out each lane is a place; an opened lane draws its outcomes.
    expect((await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' })).byPlace).toBe(true);
    expect(m.byPlace).toBeUndefined();
  });

  test('Mine flags what waits on them, and keeps finished work for a window', async () => {
    const { t, ada, bob, personal } = await world();
    // A person makes the review here, the check step (VAN-3152).
    await personCheck(t.ctx.db, 'ships');
    // Ada files a job Bob owns, works it, and asks him to review it: it waits on Bob.
    await put(t.ctx, ada.principal, { kind: 'SHW', title: 'Fix the rails', owner: 'bob@example.com' }, 'a3');
    await hold(t.ctx, ada.principal, 'SHR-4', 'me', 'h1');
    await move(t.ctx, ada.principal, 'SHR-4', { to: 'doing' }, 'm1');
    await move(t.ctx, ada.principal, 'SHR-4', { to: 'review', note: 'Please look.' }, 'r1');
    const bobs = ((await t.json('/api/v1/workspaces', { headers: bob.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!.slug;
    const m = await mapOf(t.ctx, bob.principal, bobs, { mode: 'mine' });
    expect(m.waiting).toEqual(['SHR-4']);
    // Ada finishes her survey: done work stays behind today, and leaves once it is older than the window.
    await hold(t.ctx, ada.principal, 'DKR-2', 'me', 'h2');
    await move(t.ctx, ada.principal, 'DKR-2', { to: 'doing' }, 'm2');
    await move(t.ctx, ada.principal, 'DKR-2', { to: 'done' }, 'd2');
    const after = await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' });
    expect(keysIn(after)).toContain('DKR-2');
    // Open work comes first, so the cap leaves out finished work before open work.
    expect(after.items.map((i) => Boolean(i.ended))).toEqual([...after.items].map((i) => Boolean(i.ended)).sort((a, b) => Number(a) - Number(b)));
    await t.ctx.db.query("update item_rows set state_since = now() - interval '200 days' where key = 'DKR-2'");
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' }))).not.toContain('DKR-2');
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'mine', days: 365 }))).toContain('DKR-2');
  });

  test("Mine reads only the spaces they belong to, even for an admin who reaches every space", async () => {
    const { t, ada } = await world();
    const cy = await t.bearer('cy', { admin: true });
    await put(t.ctx, ada.principal, { kind: 'SHW', title: 'Check the cranes', owner: 'cy@example.com' }, 'c1');
    const own = ((await t.json('/api/v1/workspaces', { headers: cy.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!.slug;
    const m = await mapOf(t.ctx, cy.principal, own, { mode: 'mine' });
    expect(keysIn(m)).toEqual([]);
    expect(m.lanes).toEqual([]);
    // Once they belong to the space, its work that names them is theirs.
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-cy', org_id, id, 'user', $1, 'viewer' from workspaces where slug = 'ships'", [cy.principal.userId]);
    expect(keysIn(await mapOf(t.ctx, cy.principal, own, { mode: 'mine' }))).toEqual(['SHR-4']);
  });

  test("is their own: another person's map is refused", async () => {
    const { t, bob, personal } = await world();
    await expect(mapOf(t.ctx, bob.principal, personal, { mode: 'mine' })).rejects.toThrow();
  });
});

describe('a space’s map', () => {
  test('Everything draws the initiatives under its scope; Ours draws all the work that serves it, never its members\' work elsewhere', async () => {
    const { t, ada, bob } = await world();
    const all = await mapOf(t.ctx, ada.principal, 'team', { mode: 'everything' });
    expect(keysIn(all)).toEqual(['DKR-1', 'SHR-1']);
    expect(all.lanes.some((l) => l.id === 'space:loose')).toBe(false);
    // Ours is every level of the work under the space's scope.
    expect(keysIn(await mapOf(t.ctx, ada.principal, 'team', { mode: 'mine' }))).toEqual(['DKR-1', 'DKR-2', 'SHR-1', 'SHR-2', 'SHR-3']);
    // A member's work in a space the scope does not hold is theirs, not the space's: Ada's and Bob's loose work stay out.
    await put(t.ctx, ada.principal, { kind: 'LSW', title: 'Mend the fence', owner: 'me' }, 'a9');
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob-team', org_id, id, 'user', $1, 'viewer' from workspaces where slug = 'team'", [bob.principal.userId]);
    const ours = await mapOf(t.ctx, ada.principal, 'team', { mode: 'mine' });
    expect(keysIn(ours)).toEqual(['DKR-1', 'DKR-2', 'SHR-1', 'SHR-2', 'SHR-3']);
    expect(ours.lanes.some((l) => l.id === 'space:loose')).toBe(false);
  });
});

describe('Orchestrate as text and over the API', () => {
  test('an agent reads lanes, the gap, and the read that opens a lane', async () => {
    const { t, ada, personal } = await world();
    const text = (await read(t.ctx, ada.principal, [`${personal}#orchestrate:everything`])).text;
    expect(text).toContain('Orchestrate, Everything: 2 items in 3 lanes');
    // Its old name reads the same, under the address it was asked by.
    const body = (s: string): string => s.slice(s.indexOf('\n'));
    expect(body((await read(t.ctx, ada.principal, [`${personal}#map:everything`])).text)).toBe(body(text));
    expect(text).toContain('Loose (space:loose): 0 drawn, 1 open items of any kind; work with no initiative over it');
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

describe('Orchestrate on the rail and in a space (VAN-3180)', () => {
  test('/orchestrate is the reader\'s own, lighting the rail, with Mine and Everything; their own space\'s leads there', async () => {
    const { t, ada, personal } = await world();
    const m = await pageModel(t, '/orchestrate?mode=everything', ada.headers, 'map');
    expect(m.place).toEqual({ kind: 'map' });
    expect(m.view.title).toBe('Orchestrate');
    expect(m.view.modes.map((o) => [o.text, o.href, o.on])).toEqual([['Mine', '/orchestrate', false], ['Everything', '/orchestrate?mode=everything', true]]);
    expect(m.view.mount.map).toEqual({ space: personal, mode: 'everything' });
    const r = await t.app.request(`/w/${personal}/orchestrate`, { headers: ada.headers });
    expect(r.headers.get('location')).toBe('/orchestrate');
  });

  test("a space's Orchestrate is its line's page, with Ours and Everything; another person's space has none", async () => {
    const { t, ada, bob, personal } = await world();
    const m = await pageModel(t, '/w/team/orchestrate', ada.headers, 'map');
    expect(m.node).toBe('map');
    expect(m.view.title).toBe('Orchestrate');
    expect(m.view.modes.map((o) => o.text)).toEqual(['Ours', 'Everything']);
    expect(m.view.mount.map).toEqual({ space: 'team', mode: 'mine' });
    expect((await t.app.request(`/w/${personal}/orchestrate`, { headers: bob.headers })).status).toBe(404);
  });

  test('an old Map link opens Orchestrate, keeping what it asked for', async () => {
    const { t, ada } = await world();
    const own = await t.app.request('/map?mode=everything', { headers: ada.headers });
    expect([own.status, own.headers.get('location')]).toEqual([301, '/orchestrate?mode=everything']);
    const space = await t.app.request('/w/team/map', { headers: ada.headers });
    expect([space.status, space.headers.get('location')]).toEqual([301, '/w/team/orchestrate']);
  });
});

describe('the gaps in a plan', () => {
  test('marks an initiative with no parts, a quiet program, a decision that owes work, and a goal nothing moves', async () => {
    const { t, ada, personal } = await world();
    const send = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    expect((await send('/workspaces/docks/registries', { prefix: 'DOC', name: 'Docking decisions' })).status).toBe(201);
    const owes = { category: 2, deciders: ['ada@example.com'], decidedOn: '2026-11-01', context: 'Berths fill.', consequences: 'More room.' };
    expect((await send('/registries/DOC/decisions', { ...owes, title: 'Build a second berth', decision: 'We build one.\n\nWhat this means for the code: a berth service.' })).status).toBe(201);
    expect((await send('/registries/DOC/decisions', { ...owes, title: 'Name the berths', decision: 'Berths take numbers.' })).status).toBe(201);
    await t.ctx.db.query("update decisions set status = 'accepted'");
    expect((await send('/workspaces/docks/documents', { yaml: 'title: Docking goals\nkind: { prefix: DKG, name: Docking goals, base: goal }\nviews: []\n' })).status).toBe(201);
    await put(t.ctx, ada.principal, { kind: 'DKG', title: 'Turn ships in a day', owner: 'me' }, 'g1');
    await t.ctx.db.query("update item_rows set updated_at = now() - interval '30 days' where key like 'DK%'");
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' });
    expect(m.items.find((i) => i.key === 'DKR-1')?.gaps).toContain('no-parts');
    expect(m.items.find((i) => i.key === 'SHR-1')?.gaps ?? []).not.toContain('no-parts');
    const gaps = (m.gaps ?? []).map((g) => `${g.kind} ${g.key}`);
    expect(gaps).toContain('quiet-program p-docks');
    expect(gaps).not.toContain('quiet-program p-ships');
    expect(gaps).toContain('goal-unmoved DKR-3');
    expect((m.gaps ?? []).filter((g) => g.kind === 'decision-owes').map((g) => g.title)).toEqual(['Build a second berth']);
    // Work toward the goal moves it, and its gap goes.
    await put(t.ctx, ada.principal, { kind: 'DKW', title: 'Faster mooring', owner: 'me' }, 'w9');
    await link(t.ctx, ada.principal, 'DKR-4', { rel: 'toward', target: 'DKR-3' }, 'l9');
    expect(((await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' })).gaps ?? []).map((g) => g.key)).not.toContain('DKR-3');
  });

  test('marks a wait on work nobody holds, and the map text lists the gaps', async () => {
    const { t, ada, bob, personal } = await world();
    await put(t.ctx, bob.principal, { kind: 'SHW', title: 'Order the steel', owner: 'me' }, 'b9');
    await link(t.ctx, bob.principal, 'SHR-4', { rel: 'waits-on', target: 'SHR-3' }, 'l8');
    await t.ctx.db.query("update item_rows set holders = '[]'::jsonb, owner_kind = null, owner_id = null where key = 'SHR-3'");
    const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'p-ships' });
    expect(m.items.find((i) => i.key === 'SHR-4')?.gaps).toContain('wait-unheld');
    const text = (await read(t.ctx, ada.principal, [`${personal}#map:everything`])).text;
    expect(text).toContain('gap: no-parts');
  });
});
