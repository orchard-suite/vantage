/** A mirror keeps its tracker's setup (VAN-3052, VAN-3101): the workflow is the kind's lifecycle, each board a shared view, and what does not come across is said. */
import { describe, expect, test } from 'bun:test';
import type { TrackerSetup } from '@vantage/connectors';
import { boardViewsAt, keepBoardViews } from '../prefs/board-views.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { parseMapping } from '../tracking/import-map.ts';
import { f, MAPPING, seeded, SHOP, ticket } from './mirror-kit.ts';
import { mirrorOfWorkspace } from './mirror.ts';
import { applyTrackerSetup, MOVES_LINE } from './mirror-setup.ts';
import { WORKFLOW_VIEW } from './mirror-workflow.ts';
import { sourceById } from './repo.ts';

const status = (id: string, name: string, cls: 'not-started' | 'in-progress' | 'done') => ({ id, name, class: cls, types: ['Task'] });
const col = (name: string, statuses: string[], max?: number) => ({ name, statuses, ...(max ? { max } : {}) });
const MAIN = [col('Backlog', ['10']), col('To Do', ['11']), col('Doing', ['3', '12'], 3), col('Client', ['13']), col('Done', ['14'])];

const SETUP: TrackerSetup = {
  statuses: [status('10', 'Backlog', 'not-started'), status('11', 'To Do', 'not-started'), status('3', 'In Progress', 'in-progress'), status('12', 'QA', 'in-progress'), status('13', 'Waiting for Client', 'in-progress'), status('14', 'Done', 'done'), status('15', 'Canceled', 'done')],
  boards: [
    { id: '1', name: 'SHOP board', type: 'kanban', columns: MAIN, filter: 'project = SHOP ORDER BY Rank ASC' },
    { id: '2', name: "Ada's SHOP board", type: 'kanban', columns: MAIN, filter: 'project = SHOP AND assignee = currentUser() ORDER BY Rank ASC' },
    { id: '3', name: "Bob's SHOP board", type: 'kanban', columns: MAIN, unread: 'its filter could not be read: Jira answered 403' },
    { id: '4', name: 'Client view', type: 'kanban', columns: [col('Open', ['10', '11']), col('Working', ['3', '12', '13']), col('Done', ['14'])], filter: 'project = SHOP AND labels = client' },
  ],
};

async function mirrored() {
  const m = await seeded();
  await m.push([ticket('SHOP-1'), ticket('SHOP-2', { fields: { ...ticket('SHOP-2').fields, Status: f('In Progress') } }), ticket('SHOP-3', { fields: { ...ticket('SHOP-3').fields, Status: f('Done') } })]);
  const source = (await sourceById(m.t.ctx.db, 'jm1'))!;
  const states = async () => Object.fromEntries((await m.t.ctx.db.query<{ key: string; state: string }>('select key, state from items where workspace_id = $1 order by key', [m.workspaceId])).map((r) => [r.key, r.state]));
  const views = async () => boardViewsAt((await m.t.ctx.db.query<{ settings: Record<string, unknown> }>('select settings from workspaces where id = $1', [m.workspaceId]))[0]!.settings, `${m.mirror}/shop`);
  return { ...m, source, states, views };
}

describe("a mirror keeps its tracker's setup (VAN-3052)", () => {
  test("the workflow lands on the nearest base, each status its own state, the items restated and owed a full read", async () => {
    const m = await mirrored();
    expect(await m.states()).toEqual({ 'SHOP-1': 'open', 'SHOP-2': 'doing', 'SHOP-3': 'done' });
    const r = await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    expect(r).toMatchObject({ drawn: ['shop-jira/shop'], remapped: true });
    const kind = (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!;
    expect(kind.definition.drawnIn.view).toBe(WORKFLOW_VIEW);
    // Board order first, then the rest by class. A status the base has takes its state; the classes the mapping chose stand, the rest are the base's or Jira's.
    expect(kind.definition.base).toBe('people-work');
    expect(kind.definition.states.map((s) => [s.id, s.text, s.class])).toEqual([
      ['backlog', 'Backlog', 'not-started'],
      ['todo', 'To do', 'not-started'],
      ['in-progress', 'In progress', 'in-progress'],
      ['qa', 'QA', 'in-progress'],
      ['waiting-for-client', 'Waiting for Client', 'in-progress'],
      ['done', 'Done', 'done'],
      ['canceled', 'Canceled', 'parked'],
    ]);
    expect(kind.definition.moves).toHaveLength(7 * 6);
    expect(kind.definition.labels.some((l) => l.name === 'due')).toBe(true);
    expect(await m.states()).toEqual({ 'SHOP-1': 'todo', 'SHOP-2': 'in-progress', 'SHOP-3': 'done' });
    const mirror = (await mirrorOfWorkspace(m.t.ctx.db, m.workspaceId))!;
    expect(parseMapping(mirror.mapping).states['shop']).toEqual({ Backlog: 'backlog', 'To Do': 'todo', 'In Progress': 'in-progress', QA: 'qa', 'Waiting for Client': 'waiting-for-client', Done: 'done', Canceled: 'canceled' });
    expect(parseMapping(mirror.mapping).people).toEqual({ 'acct-ada': 'ada@example.com', 'acct-bob': 'bob@example.com' });
    expect(mirror.read_all).toBe(true);
    // A ticket now lands in its exact status.
    await m.push([ticket('SHOP-1', { updated: '2026-01-05T00:00:00.000Z', fields: { ...ticket('SHOP-1').fields, Status: f('QA') } })]);
    expect((await m.states())['SHOP-1']).toBe('qa');
  });

  test("each board is a shared view with its columns, limits, and filter; one person's board brings nothing, and what does not come across is said", async () => {
    const m = await mirrored();
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    const views = await m.views();
    expect(views.map((v) => [v.id, v.name, v.query ?? null, v.by])).toEqual([
      ['shop-board', 'SHOP board', null, 'connector:jm1'],
      ['bob-s-shop-board', "Bob's SHOP board", null, 'connector:jm1'],
      ['client-view', 'Client view', null, 'connector:jm1'],
    ]);
    expect(views[0]!.columns).toEqual([
      { name: 'Backlog', states: ['backlog'] },
      { name: 'To Do', states: ['todo'] },
      { name: 'Doing', states: ['in-progress', 'qa'], limit: 3 },
      { name: 'Client', states: ['waiting-for-client'] },
      { name: 'Done', states: ['done'] },
      { name: 'Not on the board', states: ['canceled'] },
    ]);
    const answer = await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { headers: m.ada.headers });
    expect((answer.body['setup'] as { notCarried: string[] }).notCarried).toEqual([
      MOVES_LINE,
      'workflow of shop-jira/shop: lands on people-work; what fits it poorly: adds QA, Waiting for Client; leaves out In review',
      "board Ada's SHOP board: shows one person's items, which Mine shows on every view",
      "board Bob's SHOP board: its filter could not be read: Jira answered 403; its view shows every item",
      'board Client view: its filter does not come across, as it filters on labels, which the mirror does not map (labels = client); its view shows every item',
    ]);
    // Boards that are each one person's make one view named for the project; one that folds its own way keeps its person.
    const one = SETUP.boards[1]!;
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards: [one, { ...one, id: '5', name: "Bob's SHOP board", filter: 'project = SHOP AND assignee = acct-bob' }, { ...one, id: '6', name: "Cy's SHOP board", columns: [...MAIN.slice(0, 4), col('Shipped', ['14', '15'])], filter: 'project = SHOP AND assignee = acct-bob' }] });
    expect((await m.views()).map((v) => [v.name, v.query ?? null])).toEqual([
      ['SHOP board', null],
      ["Cy's SHOP board", 'owner: bob@example.com'],
    ]);
  });

  test("a workflow that changes in Jira is drawn again over the mirror's own board views, and only a person's view that names a state it drops holds it back", async () => {
    const m = await mirrored();
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    const renamed = { ...SETUP, statuses: SETUP.statuses.map((s) => (s.id === '12' ? { ...s, name: 'Testing' } : s)) };
    const r = await applyTrackerSetup(m.t.ctx, m.source, renamed);
    expect(r?.drawn).toEqual(['shop-jira/shop']);
    expect((await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!.definition.states.map((s) => s.id)).toContain('testing');
    expect((await m.views())[0]!.columns!.find((c) => c.name === 'Doing')!.states).toEqual(['in-progress', 'testing']);
    const mine = { id: 'my-slice', name: 'My slice', query: 'state: testing', by: m.ada.principal.userId, made: '2026-12-01' };
    await keepBoardViews(m.t.ctx.db, m.workspaceId, `${m.mirror}/shop`, [...(await m.views()), mine]);
    const held = await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    expect(held?.drawn).toEqual([]);
    expect(held?.lines.find((l) => l.includes('not drawn'))).toContain('My slice');
    expect((await m.views()).map((v) => v.id)).toEqual(['shop-board', 'bob-s-shop-board', 'client-view', 'my-slice']);
  });

  test("code only shows beside its cards while the tracker holds them and after the cutover, until the owner turns moving on (VAN-3170)", async () => {
    const m = await mirrored();
    const kind = async () => (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!;
    expect((await kind()).definition.proof).toBe('shows');
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    expect((await kind()).definition.proof).toBe('shows');
    const on = async () => (await m.t.json(`/api/v1/kinds/${m.mirror}:shop/proof`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ proof: 'moves', expectedVersion: (await kind()).version_id }) })).status;
    expect(await on()).toBe(403);
    expect((await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'DELETE', headers: m.ada.headers })).status).toBe(200);
    expect((await kind()).definition.proof).toBe('shows');
    expect(await on()).toBe(200);
    expect((await kind()).definition.proof).toBeUndefined();
  });

  test('a workflow two projects share becomes one base, and each kind builds on it', async () => {
    const m = await mirrored();
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    const r = await m.t.json('/api/v1/workspaces', { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ name: 'Beacon Jira' }) });
    const beacon = String(r.body['slug']);
    expect((await m.t.json(`/api/v1/workspaces/${beacon}/documents`, { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
    const w = (await m.t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [beacon]))[0]!;
    await m.t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('jm2', $1, 'Jira BCN', 'jira-mirror', $2, 'jira', 'jm2-client', $3)", [m.source.org_id, w.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'BCN', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
    expect((await m.t.json(`/api/v1/workspaces/${beacon}/mirror`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: MAPPING }) })).status).toBe(200);
    const second = (await sourceById(m.t.ctx.db, 'jm2'))!;
    const made = await applyTrackerSetup(m.t.ctx, second, SETUP);
    const base = (await kindNamed(m.t.ctx.db, m.source.org_id, `${beacon}/shop`))!.definition.base!;
    expect(base).toMatch(new RegExp(`^${beacon}/tracker-flow-`));
    expect(made?.lines).toContain(`workflow of ${beacon}/shop: lands on people-work; what fits it poorly: adds QA, Waiting for Client; leaves out In review; shared with shop-jira/shop, so it builds on ${base}`);
    // The first project's kind moves onto it on its own run, its items where they stood.
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    const shop = (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!;
    expect([shop.definition.base, shop.definition.drawnIn.kind]).toEqual([base, base]);
    expect((await kindNamed(m.t.ctx.db, m.source.org_id, base))!.definition.base).toBe('people-work');
    expect(await m.states()).toEqual({ 'SHOP-1': 'todo', 'SHOP-2': 'in-progress', 'SHOP-3': 'done' });
    expect(await applyTrackerSetup(m.t.ctx, m.source, SETUP)).toMatchObject({ drawn: [] });
  });

  test('a setup that changed nothing writes nothing, and a view a person made stays', async () => {
    const m = await mirrored();
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    const mine = { id: 'my-slice', name: 'My slice', query: 'state: qa', by: m.ada.principal.userId, made: '2026-12-01' };
    await keepBoardViews(m.t.ctx.db, m.workspaceId, `${m.mirror}/shop`, [...(await m.views()), mine]);
    const version = (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!.version_id;
    expect(await applyTrackerSetup(m.t.ctx, m.source, SETUP)).toMatchObject({ drawn: [], remapped: false, views: 3 });
    expect((await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!.version_id).toBe(version);
    expect((await m.views()).map((v) => v.id)).toEqual(['my-slice', 'shop-board', 'bob-s-shop-board', 'client-view']);
    // A board gone from Jira takes its view with it; the person's stays.
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards: SETUP.boards.slice(0, 1) });
    expect((await m.views()).map((v) => v.id)).toEqual(['my-slice', 'shop-board']);
  });

  test("a filter that joins fields with OR, or names a custom field, comes across as its view's query, and names the projects this mirror does not hold (VAN-3042)", async () => {
    const m = await mirrored();
    await m.push([ticket('SHOP-4', { fields: { ...ticket('SHOP-4').fields, Priority: f('Medium') } })]);
    // The owner mapped Canceled to dropped, so its state is parked, as on a real mirror.
    const parked = MAPPING.replace('Done: done }', 'Done: done, Canceled: dropped }');
    expect((await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: parked }) })).status).toBe(200);
    const board = { ...SETUP.boards[0]!, name: 'High or QA', filter: 'project in (SHOP, BCN) AND (Priority = High OR status = QA) AND statusCategory != Done ORDER BY Rank ASC' };
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards: [board] });
    const [view] = await m.views();
    expect(view!.query).toBe('(label: priority=high or state: qa) -state: done,canceled');
    // Jira's Done category holds Canceled, though the mapping made it parked: a canceled High ticket stays off the view.
    await m.push([ticket('SHOP-5', { fields: { ...ticket('SHOP-5').fields, Status: f('Canceled') } })]);
    const answer = await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { headers: m.ada.headers });
    expect((answer.body['setup'] as { notCarried: string[] }).notCarried).toContain("board High or QA: its view shows SHOP's part; its filter also shows BCN, which this mirror does not hold");
    // A custom field the mapping names by its id comes across when a filter names it by its name, or as cf[id].
    const custom = `${parked}  customfield_10050: { label: program }\n`;
    expect((await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: custom }) })).status).toBe(200);
    const programs = { ...SETUP.boards[0]!, name: 'Programs', filter: 'project = SHOP AND ("Client Program" = Internal OR cf[10050] = "Beacon Retail")' };
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards: [programs], fields: [{ id: 'customfield_10050', name: 'Client Program' }] });
    expect((await m.views())[0]!.query).toBe('(label: program=Internal or label: "program=Beacon Retail")');
  });
});
