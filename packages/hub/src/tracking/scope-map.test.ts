/** The Map (VAN-3126): a person's or a space's roadmap, a lane per program, Mine, Ours, or Everything. */
import { describe, expect, test } from 'bun:test';
import { personCheck, world, type TestApp } from '../testing.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { read } from '../text/read.ts';
import { hold, move, put } from './write.ts';
import { mapOf } from './scope-map.ts';
import { link } from './link-write.ts';
import { looseOf } from '@vantage/layout/groups';
import { orchestrateBoard, orchestratePlaceWork, orchestrateZoom } from '../web/orchestrate-zoom.ts';

const scope = (id: string, name: string, kind: string, parent?: string) => ({ id, name, kind, ...(parent ? { parent } : {}), steward: 'ada@example.com', facets: [], profile: {}, topics: {} });

const kinds = (prefix: string, name: string): string[] => [
  `title: ${name} roadmap\nkind: { prefix: ${prefix}R, name: ${name} roadmap, base: roadmap-item, parts: [${prefix}R, ${prefix}W] }\nviews: []\n`,
  `title: ${name} work\nkind: { prefix: ${prefix}W, name: ${name} work, base: work-item }\nviews: []\n`,
];

const personalOf = async (t: TestApp, who: { headers: Record<string, string> }): Promise<string> =>
  ((await t.json('/api/v1/workspaces', { headers: who.headers })).body['workspaces'] as { slug: string; kind: string }[]).find((w) => w.kind === 'personal')!.slug;

/**
 * A department with one team and two programs under it. Ships and Docks
 * serve the programs, Team is the team's space, Loose sits nowhere and
 * holds work with no outcome. Ada owns every space; Bob writes all but Team.
 */
const port = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('dept', 'Department', 'department'), scope('crew', 'Crew', 'team', 'dept'), scope('p-ships', 'Shipping', 'program', 'crew'), scope('p-docks', 'Docking', 'program', 'crew')]);
  const send = (method: string, path: string, body?: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  for (const [name, at, prefix] of [['Ships', 'p-ships', 'SH'], ['Docks', 'p-docks', 'DK'], ['Team', 'crew', 'TM'], ['Loose', null, 'LS']] as const) {
    expect((await send('POST', '/workspaces', { name })).status).toBe(201);
    const slug = name.toLowerCase();
    if (at) expect((await send('PUT', `/workspaces/${slug}/scope`, { scope: at })).status).toBe(200);
    for (const yaml of kinds(prefix, name)) expect((await send('POST', `/workspaces/${slug}/documents`, { yaml })).status).toBe(201);
    if (slug !== 'team') await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select $1, org_id, id, 'user', $2, 'author' from workspaces where slug = $3", [`g-${slug}`, bob.principal.userId, slug]);
  }
  // Ada's outcome in Shipping, with a part Bob owns; Bob's outcome in Docking; work of each; loose work with no outcome.
  await put(t.ctx, ada.principal, { kind: 'SHR', title: 'Faster loading', owner: 'me' }, 'a1');
  await put(t.ctx, bob.principal, { kind: 'SHR', title: 'New cranes', owner: 'me', parent: 'SHR-1' }, 'b1');
  await put(t.ctx, bob.principal, { kind: 'DKR', title: 'Second berth', owner: 'me' }, 'b2');
  await put(t.ctx, ada.principal, { kind: 'DKW', title: 'Survey the berth', owner: 'me' }, 'a2');
  await put(t.ctx, bob.principal, { kind: 'SHW', title: 'Paint the hulls', owner: 'me' }, 'b3');
  await put(t.ctx, bob.principal, { kind: 'LSW', title: 'Sweep the yard', owner: 'me' }, 'b4');
  return { ada, bob, personal: await personalOf(t, ada), bobs: await personalOf(t, bob) };
});

async function seeded() {
  const t = await port();
  return { t, ...t.made };
}

const keysIn = (m: { items: readonly { key: string; lane: string }[] }, lane?: string): string[] => m.items.filter((i) => !lane || i.lane === lane).map((i) => i.key).sort();

describe('a person’s map', () => {
  test('Mine draws what they own in a lane per program; Everything draws each program’s top initiatives; an opened lane draws every level of it alone', async () => {
    const { t, ada, personal } = await seeded();
    const mine = await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' });
    expect([keysIn(mine, 'p-ships'), keysIn(mine, 'p-docks')]).toEqual([['SHR-1'], ['DKR-2']]);
    expect(mine.lanes.map((l) => l.text)).toEqual(['Docking', 'Shipping']);
    const all = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' });
    expect(keysIn(all)).toEqual(['DKR-1', 'SHR-1']);
    // Ours is the plan of the programs she belongs to, which here is every one; its address reads the same.
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'ours' }))).toEqual(['DKR-1', 'SHR-1']);
    expect((await read(t.ctx, ada.principal, [`${personal}#orchestrate:ours`])).text).toContain(', Ours:');
    expect(all.lanes.find((l) => l.id === 'p-ships')).toMatchObject({ drawn: 1, work: 3 });
    expect(all.lanes.find((l) => l.id === 'space:loose')).toMatchObject({ kind: 'space', drawn: 0, work: 1 });
    const lane = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'p-ships' });
    expect(keysIn(lane)).toEqual(['SHR-1', 'SHR-2', 'SHR-3']);
    expect(lane.lanes.map((l) => l.id)).toEqual(['p-ships']);
    await expect(mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'nowhere' })).rejects.toThrow('not a lane');
    // The agent's address for a lane reads that lane alone.
    const text = (await read(t.ctx, ada.principal, [`${personal}#map:everything:p-ships`])).text;
    expect(text).toContain('SHR-2');
    expect(text).not.toContain('DKR-1');
  });

  test('Mine flags what waits on them, and drops finished work once it is older than the window', async () => {
    const { t, ada, bob, personal, bobs } = await seeded();
    await personCheck(t.ctx.db, 'ships');
    // Ada files a job Bob owns, works it, and asks him to review it: it waits on Bob.
    await put(t.ctx, ada.principal, { kind: 'SHW', title: 'Fix the rails', owner: 'bob@example.com' }, 'a3');
    await hold(t.ctx, ada.principal, 'SHR-4', 'me', 'h1');
    await move(t.ctx, ada.principal, 'SHR-4', { to: 'doing' }, 'm1');
    await move(t.ctx, ada.principal, 'SHR-4', { to: 'review', note: 'Please look.' }, 'r1');
    expect((await mapOf(t.ctx, bob.principal, bobs, { mode: 'mine' })).waiting).toEqual(['SHR-4']);
    await hold(t.ctx, ada.principal, 'DKR-2', 'me', 'h2');
    await move(t.ctx, ada.principal, 'DKR-2', { to: 'doing' }, 'm2');
    await move(t.ctx, ada.principal, 'DKR-2', { to: 'done' }, 'd2');
    const after = await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' });
    expect(keysIn(after)).toContain('DKR-2');
    // Open work comes first, so the cap leaves out finished work before open work.
    expect(after.items.map((i) => Boolean(i.ended))).toEqual(after.items.map((i) => Boolean(i.ended)).sort((a, b) => Number(a) - Number(b)));
    await t.ctx.db.query("update item_rows set state_since = now() - interval '200 days' where key = 'DKR-2'");
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'mine' }))).not.toContain('DKR-2');
    expect(keysIn(await mapOf(t.ctx, ada.principal, personal, { mode: 'mine', days: 365 }))).toContain('DKR-2');
  });

  test('is their own: another person’s map is refused, and an admin’s Mine reads only the spaces they belong to', async () => {
    const { t, ada, bob, personal } = await seeded();
    await expect(mapOf(t.ctx, bob.principal, personal, { mode: 'mine' })).rejects.toThrow();
    expect((await t.app.request(`/w/${personal}/orchestrate`, { headers: bob.headers })).status).toBe(404);
    // An old Map link opens Orchestrate, keeping what it asked for.
    const old = await t.app.request('/map?mode=everything', { headers: ada.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/orchestrate?mode=everything']);
    const cy = await t.bearer('cy', { admin: true });
    await put(t.ctx, ada.principal, { kind: 'SHW', title: 'Check the cranes', owner: 'cy@example.com' }, 'c1');
    const own = await personalOf(t, cy);
    const m = await mapOf(t.ctx, cy.principal, own, { mode: 'mine' });
    expect([keysIn(m), m.lanes]).toEqual([[], []]);
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-cy', org_id, id, 'user', $1, 'viewer' from workspaces where slug = 'ships'", [cy.principal.userId]);
    expect(keysIn(await mapOf(t.ctx, cy.principal, own, { mode: 'mine' }))).toEqual(['SHR-4']);
  });
});

test('a space’s map draws the work under its scope, never its members’ work elsewhere', async () => {
  const { t, ada, bob } = await seeded();
  const all = await mapOf(t.ctx, ada.principal, 'team', { mode: 'everything' });
  expect(keysIn(all)).toEqual(['DKR-1', 'SHR-1']);
  expect(all.lanes.some((l) => l.id === 'space:loose')).toBe(false);
  await put(t.ctx, ada.principal, { kind: 'LSW', title: 'Mend the fence', owner: 'me' }, 'a9');
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob-team', org_id, id, 'user', $1, 'viewer' from workspaces where slug = 'team'", [bob.principal.userId]);
  const ours = await mapOf(t.ctx, ada.principal, 'team', { mode: 'mine' });
  expect(keysIn(ours)).toEqual(['DKR-1', 'DKR-2', 'SHR-1', 'SHR-2', 'SHR-3']);
  expect(ours.lanes.some((l) => l.id === 'space:loose')).toBe(false);
});

test('work under an epic of another program reads as in that epic, never as in no epic', async () => {
  const { t, ada, personal } = await seeded();
  // Docking mends the crane for Shipping's outcome, and a second outcome of Shipping has its only part in Docking.
  await put(t.ctx, ada.principal, { kind: 'SHR', title: 'Fewer delays', owner: 'me' }, 'e1');
  await put(t.ctx, ada.principal, { kind: 'DKW', title: 'Mend the crane', owner: 'me' }, 'e2');
  await put(t.ctx, ada.principal, { kind: 'DKW', title: 'Post the tides', owner: 'me' }, 'e3');
  for (const [part, epic] of [['DKR-3', 'SHR-1'], ['DKR-4', 'SHR-4']]) await t.ctx.db.query('update item_rows set parent_id = (select id from item_rows where key = $2) where key = $1', [part, epic]);
  // The all zoom counts each program's work by tile, and the program's rows come when it opens.
  const page = await orchestrateZoom(t.ctx, ada.principal, personal, '/orchestrate', 'everything', { look: 'epics' });
  expect(page.work.sums?.filter((x) => x.lane === 'p-docks').map((x) => x.tile)).toEqual(expect.arrayContaining(['SHR-1', 'SHR-4']));
  expect(page.work.rows.some((r) => r.key === 'DKR-3')).toBe(false);
  const docks = await orchestratePlaceWork(t.ctx, ada.principal, personal, 'everything', { at: 'p-docks' });
  const epicOf = new Map(docks.rows.map((r) => [r.key, r.epic]));
  expect(['DKR-2', 'DKR-3', 'DKR-4', 'SHR-4'].map((k) => [k, epicOf.has(k), epicOf.get(k)])).toEqual([['DKR-2', true, undefined], ['DKR-3', true, 'SHR-1'], ['DKR-4', true, 'SHR-4'], ['SHR-4', false, undefined]]);
  // The program's own line counts the same work as in no epic: Second berth and Survey the berth.
  const board = await orchestrateBoard(t.ctx, ada.principal, personal, 'everything', {});
  const line = board.schedule.programs.find((x) => x.id === 'p-docks')!;
  expect([line.cards['DKR-3']!.under, looseOf(line)]).toEqual(['SHR-1', 2]);
});

test('the gaps in a plan: no parts, a quiet program, a decision that owes work, a goal nothing moves, and a wait on work nobody holds', async () => {
  const { t, ada, bob, personal } = await seeded();
  const send = (path: string, body: unknown) => t.json(`/api/v1${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
  expect((await send('/workspaces/docks/registries', { prefix: 'DOC', name: 'Docking decisions' })).status).toBe(201);
  const owes = { category: 2, deciders: ['ada@example.com'], decidedOn: '2026-11-01', context: 'Berths fill.', consequences: 'More room.' };
  expect((await send('/registries/DOC/decisions', { ...owes, title: 'Build a second berth', decision: 'We build one.\n\nWhat this means for the code: a berth service.' })).status).toBe(201);
  expect((await send('/registries/DOC/decisions', { ...owes, title: 'Name the berths', decision: 'Berths take numbers.' })).status).toBe(201);
  await t.ctx.db.query("update decisions set status = 'accepted'");
  expect((await send('/workspaces/docks/documents', { yaml: 'title: Docking goals\nkind: { prefix: DKG, name: Docking goals, base: goal }\nviews: []\n' })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'DKG', title: 'Turn ships in a day', owner: 'me' }, 'g1');
  await t.ctx.db.query("update item_rows set updated_at = now() - interval '30 days', active_at = now() - interval '30 days' where key like 'DK%'");
  await put(t.ctx, bob.principal, { kind: 'SHW', title: 'Order the steel', owner: 'me' }, 'b9');
  await link(t.ctx, bob.principal, 'SHR-4', { rel: 'waits-on', target: 'SHR-3' }, 'l8');
  await t.ctx.db.query("update item_rows set holders = '[]'::jsonb, owner_kind = null, owner_id = null where key = 'SHR-3'");
  const m = await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' });
  expect(m.items.find((i) => i.key === 'DKR-1')?.gaps).toContain('no-parts');
  expect(m.items.find((i) => i.key === 'SHR-1')?.gaps ?? []).not.toContain('no-parts');
  const gaps = (m.gaps ?? []).map((g) => `${g.kind} ${g.key}`);
  expect(gaps).toContain('quiet-program p-docks');
  expect(gaps).not.toContain('quiet-program p-ships');
  expect(gaps).toContain('goal-unmoved DKR-3');
  expect((m.gaps ?? []).filter((g) => g.kind === 'decision-owes').map((g) => g.title)).toEqual(['Build a second berth']);
  expect((await mapOf(t.ctx, ada.principal, personal, { mode: 'everything', open: 'p-ships' })).items.find((i) => i.key === 'SHR-4')?.gaps).toContain('wait-unheld');
  // Work toward the goal moves it, and its gap goes.
  await put(t.ctx, ada.principal, { kind: 'DKW', title: 'Faster mooring', owner: 'me' }, 'w9');
  await link(t.ctx, ada.principal, 'DKR-4', { rel: 'toward', target: 'DKR-3' }, 'l9');
  expect(((await mapOf(t.ctx, ada.principal, personal, { mode: 'everything' })).gaps ?? []).map((g) => g.key)).not.toContain('DKR-3');
});
