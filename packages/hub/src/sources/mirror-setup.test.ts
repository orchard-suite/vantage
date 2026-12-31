/** A mirror keeps its tracker's setup (VAN-3052, VAN-3101): the workflow is the kind's lifecycle, each board a shared view, and what does not come across is said. */
import { describe, expect, test } from 'bun:test';
import type { TrackerSetup } from '@vantage/connectors';
import { boardViewsAt, keepBoardViews } from '../prefs/board-views.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { parseMapping } from '../tracking/import-map.ts';
import { workPage } from '../testing.ts';
import { f, MAPPING, seeded, SHOP, ticket, who } from './mirror-kit.ts';
import { joined, laidOver } from './mirror-asks.ts';
import { mirrorOfWorkspace, mirrorTickets } from './mirror.ts';
import { applyTrackerSetup, movesUnread } from './mirror-setup.ts';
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

/** One workflow for every ticket: Backlog to To Do to In Progress to QA, back from QA, to Done from QA by the QA leads, to Done by a rule, and canceled from anywhere by those who run the project. */
const FLOW: NonNullable<TrackerSetup['workflows']>[number] = {
  name: 'SHOP delivery',
  types: ['Task'],
  transitions: [
    { id: '11', name: 'Plan', from: ['10'], to: '11' },
    { id: '21', name: 'Start', from: ['11'], to: '3', who: [[{ is: 'assignee', name: 'the assignee' }]] },
    { id: '31', name: 'Ready for QA', from: ['3'], to: '12', rules: [{ part: 'validator', key: 'system:validate-field-value', says: 'checks a field: Due date' }] },
    { id: '32', name: 'Send back', from: ['12'], to: '3', who: [[{ is: 'role', id: '9', name: 'Members' }]] },
    { id: '41', name: 'Pass', from: ['12'], to: '14', who: [[{ is: 'role', id: '10', name: 'QA leads' }], [{ is: 'permission', name: 'CLOSE_ISSUES' }]], rules: [{ part: 'condition', key: 'system:separation-of-duties', says: 'keeps off whoever made an earlier move' }] },
    { id: '51', name: 'Shipped by the build', from: ['3'], to: '14', who: [[{ is: 'rule', name: 'hidden from everyone' }]] },
    { id: '61', name: 'Cancel', to: '15', who: [[{ is: 'role', id: '11', name: 'Administrators' }, { is: 'reporter', name: 'the reporter' }]] },
  ],
};

async function mirrored(mapping?: string) {
  const m = await seeded();
  if (mapping) await m.t.ctx.db.query('update workspace_mirrors set mapping = $2 where workspace_id = $1', [m.workspaceId, mapping]);
  await m.push([ticket('SHOP-1'), ticket('SHOP-2', { fields: { ...ticket('SHOP-2').fields, Status: f('In Progress') } }), ticket('SHOP-3', { fields: { ...ticket('SHOP-3').fields, Status: f('Done') } })]);
  const source = (await sourceById(m.t.ctx.db, 'jm1'))!;
  const states = async () => Object.fromEntries((await m.t.ctx.db.query<{ key: string; state: string }>('select key, state from items where workspace_id = $1 order by key', [m.workspaceId])).map((r) => [r.key, r.state]));
  const views = async () => boardViewsAt((await m.t.ctx.db.query<{ settings: Record<string, unknown> }>('select settings from workspaces where id = $1', [m.workspaceId]))[0]!.settings, `${m.mirror}/shop`);
  return { ...m, source, states, views };
}

/** A second project of the same site, BCN, mirrored into a space of its own. */
async function beaconToo(m: Awaited<ReturnType<typeof mirrored>>) {
  const r = await m.t.json('/api/v1/workspaces', { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ name: 'Beacon Jira' }) });
  const beacon = String(r.body['slug']);
  expect((await m.t.json(`/api/v1/workspaces/${beacon}/documents`, { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
  const w = (await m.t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [beacon]))[0]!;
  await m.t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config) values ('jm2', $1, 'Jira BCN', 'jira-mirror', $2, 'jira', 'jm2-client', $3)", [m.source.org_id, w.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'BCN', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  expect((await m.t.json(`/api/v1/workspaces/${beacon}/mirror`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: MAPPING }) })).status).toBe(200);
  const second = (await sourceById(m.t.ctx.db, 'jm2'))!;
  return { beacon, second };
}

describe("a mirror keeps its tracker's setup (VAN-3052)", () => {
  test("the workflow lands on the nearest base, each status its own state, the items restated and owed a full read", async () => {
    const m = await mirrored();
    expect(await m.states()).toEqual({ 'SHOP-1': 'open', 'SHOP-2': 'doing', 'SHOP-3': 'done' });
    const r = await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    expect(r).toMatchObject({ drawn: ['shop-jira/shop'], remapped: true });
    const kind = (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!;
    expect(kind.definition.drawnIn).toEqual({ view: 'lifecycle', shipped: 'people-work', changed: true });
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
      movesUnread('shop-jira/shop', 'its connector did not say them', false),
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
    await m.t.json(`/api/v1/workspaces/${m.mirror}/sister`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ sister: null }) });
    expect((await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'DELETE', headers: m.ada.headers })).status).toBe(200);
    expect((await kind()).definition.proof).toBe('shows');
    expect(await on()).toBe(200);
    expect((await kind()).definition.proof).toBeUndefined();
  });

  test('a workflow two projects share becomes one base, and each kind builds on it', async () => {
    const m = await mirrored();
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    const { beacon, second } = await beaconToo(m);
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
    expect((answer.body['setup'] as { notCarried: string[] }).notCarried).toContain("board High or QA: its filter also shows BCN, which no space here mirrors");
    // A custom field the mapping names by its id comes across when a filter names it by its name, or as cf[id].
    const custom = `${parked}  customfield_10050: { label: program }\n`;
    expect((await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { method: 'PUT', headers: m.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping: custom }) })).status).toBe(200);
    const programs = { ...SETUP.boards[0]!, name: 'Programs', filter: 'project = SHOP AND ("Client Program" = Internal OR cf[10050] = "Beacon Retail")' };
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards: [programs], fields: [{ id: 'customfield_10050', name: 'Client Program' }] });
    expect((await m.views())[0]!.query).toBe('(label: program=Internal or label: "program=Beacon Retail")');
    // The issue type every mirror carries is a filter's clause by the name Jira writes it with.
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards: [{ ...SETUP.boards[0]!, name: 'Epics', filter: 'project = SHOP AND issuetype in (Epic, "New Feature")' }] });
    expect((await m.views())[0]!.query).toBe('(label: type=Epic or label: "type=New Feature")');
  });

  test('a board that spans projects shows the cards of each one mirrored, by person and by parent, and says on itself what it leaves out', async () => {
    const m = await mirrored();
    const { beacon, second } = await beaconToo(m);
    const at = (key: string, state: string, who_: string, parent?: string) => ticket(key, { fields: { ...ticket(key).fields, Status: f(state), Assignee: who(who_) }, ...(parent ? { links: [{ type: 'subtask-of', key: parent }] } : {}) });
    // Beacon's workflow has a status of its own, Rollout, and no QA.
    const theirs: TrackerSetup = { ...SETUP, statuses: [...SETUP.statuses.filter((s) => s.id !== '12'), status('21', 'Rollout', 'in-progress')], boards: [] };
    const across = [col('To Do', ['10', '11']), col('Doing', ['3', '12'], 2), col('Rollout', ['21']), col('Done', ['14'])];
    const board = (id: string, name: string, filter: string) => ({ id, name, type: 'kanban', columns: across, filter });
    const boards = [
      board('1', 'Delivery', 'project in (SHOP, BCN, GAM) AND assignee in (acct-ada, acct-cy) AND status not in (Canceled, Rollback)'),
      board('2', 'Under the epic', 'project in (SHOP, BCN) AND "Epic Link" = BCN-1'),
      board('3', 'Clients', 'project in (SHOP, BCN) AND labels = client'),
    ];
    const open = async (bv: string) => {
      const w = await workPage(m.t, `/w/${m.mirror}?tab=work&kind=${encodeURIComponent(`${m.mirror}/shop`)}&view=board&bv=${bv}`, m.ada.headers);
      const src = w.list!.source;
      const cols = src.groupings.find((g) => g.id === 'state')!.groups;
      return { note: w.board?.note, error: w.filter.error, total: src.total, cols, cards: Object.fromEntries(cols.map((c) => [c.text, src.rows.filter((r) => r.groups['state'] === c.id).map((r) => r.key).sort()])) };
    };
    // Before the other mirror has read its workflow, the board says its cards are missing, and why.
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards });
    expect((await open('delivery')).note).toBe("The tracker's board also shows 1 of the 2 people it names, whom the mirror does not map; BCN, whose workflow its mirror has not read yet; GAM, which no space here mirrors.");
    await applyTrackerSetup(m.t.ctx, second, theirs);
    await mirrorTickets(m.t.ctx, second, [at('BCN-1', 'In Progress', 'acct-ada'), at('BCN-2', 'Rollout', 'acct-cy', 'BCN-1'), at('BCN-3', 'To Do', 'acct-bob'), at('BCN-4', 'Canceled', 'acct-ada')]);
    await m.push([at('SHOP-1', 'To Do', 'acct-ada'), at('SHOP-2', 'QA', 'acct-ada', 'BCN-1'), at('SHOP-3', 'To Do', 'acct-bob')]);
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, boards });
    const delivery = await open('delivery');
    expect(delivery.error).toBeUndefined();
    // Cy is no one the mapping names: the ticket that named them made them a person here.
    expect(delivery.cards).toEqual({ 'To Do': ['SHOP-1'], Doing: ['BCN-1', 'SHOP-2'], Rollout: ['BCN-2'], Done: [], 'Not on the board': [] });
    expect([delivery.total, delivery.note]).toEqual([4, "The tracker's board also shows GAM, which no space here mirrors."]);
    expect(delivery.cols.find((c) => c.text === 'Doing')).toMatchObject({ limit: { most: 2, now: 2 }, drop: [{ move: 'in-progress', kind: `${m.mirror}/shop` }, { move: 'in-progress', kind: `${beacon}/shop` }] });
    expect(await open('under-the-epic')).toMatchObject({ note: undefined, cards: { 'To Do': [], Doing: ['SHOP-2'], Rollout: ['BCN-2'] } });
    // A filter that does not translate shows this project's every item, never the others', and says why.
    const clients = await open('clients');
    expect([clients.total, clients.note]).toEqual([3, "This view shows every item, as the board's own filter did not come across: it filters on labels, which the mirror does not map (labels = client)."]);
    // The reader's own query narrows the whole board, and one that does not run never widens it.
    const narrowed = await workPage(m.t, `/w/${m.mirror}?tab=work&view=board&bv=delivery&query=${encodeURIComponent(`kind: ${m.mirror}/shop state: qa`)}`, m.ada.headers);
    expect(narrowed.list!.source.rows.map((r) => r.key)).toEqual(['SHOP-2']);
    const broken = await workPage(m.t, `/w/${m.mirror}?tab=work&view=board&bv=delivery&query=${encodeURIComponent(`kind: ${m.mirror}/shop nonsense: x`)}`, m.ada.headers);
    expect([broken.list!.source.rows.length, broken.filter.error]).toEqual([4, expect.stringContaining('nonsense')]);
    // Someone who may not open the other space sees only this one's cards.
    await m.t.json(`/api/v1/workspaces/${m.mirror}/grants`, { method: 'POST', headers: m.ada.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: m.bob.principal.userId }) });
    const bobs = await workPage(m.t, `/w/${m.mirror}?tab=work&kind=${encodeURIComponent(`${m.mirror}/shop`)}&view=board&bv=delivery`, m.bob.headers);
    expect(bobs.list!.source.rows.map((r) => r.key).sort()).toEqual(['SHOP-1', 'SHOP-2']);
  });

  test("a kind mirrored before takes the workflow's moves on its next run, each for the nearest role, and says each who and each rule it does not carry (VAN-3175)", async () => {
    const m = await mirrored();
    const def = async () => (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!.definition;
    const drawn = async () => (await def()).moves.map((x) => `${x.from} > ${x.to}: ${x.label} [${x.who!.join(', ')}]`);
    await applyTrackerSetup(m.t.ctx, m.source, SETUP);
    expect((await def()).free).toBe(true);
    const read = { ...SETUP, workflows: [FLOW] };
    // No team that opens the space is named as the tracker's role, so its leads hold the move, never everyone.
    expect((await applyTrackerSetup(m.t.ctx, m.source, read))?.drawn).toEqual(['shop-jira/shop']);
    expect((await def()).free).toBeUndefined();
    expect(await drawn()).toContain('qa > done: Pass [lead]');
    const team = String((await m.t.json('/api/v1/admin/teams', { method: 'POST', headers: (await m.t.bearer('ada', { admin: true })).headers, body: JSON.stringify({ name: 'QA leads' }) })).body['id']);
    // A team that does not open the space stays off its moves: naming it would let it read the items.
    expect((await applyTrackerSetup(m.t.ctx, m.source, read))?.drawn).toEqual([]);
    await m.t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g-qa', $1, $2, 'team', $3, 'author')", [m.source.org_id, m.workspaceId, team]);
    const r = await applyTrackerSetup(m.t.ctx, m.source, read);
    expect(await drawn()).toEqual([
      'backlog > todo: Plan [author]',
      'backlog > canceled: Cancel [lead, asker]',
      'todo > in-progress: Start [owner]',
      'todo > canceled: Cancel [lead, asker]',
      'in-progress > qa: Ready for QA [author]',
      'in-progress > done: Shipped by the build [rule]',
      'in-progress > canceled: Cancel [lead, asker]',
      'qa > in-progress: Send back [author]',
      'qa > done: Pass [team-qa-leads]',
      'qa > canceled: Cancel [lead, asker]',
      'waiting-for-client > canceled: Cancel [lead, asker]',
      'done > canceled: Cancel [lead, asker]',
    ]);
    expect((await def()).roles['team-qa-leads']).toEqual(['team:qa-leads']);
    expect(r?.lines.filter((l) => l.startsWith('workflow SHOP delivery'))).toEqual([
      "workflow SHOP delivery, move Start: the tracker lets the assignee; here it is the item's owner",
      'workflow SHOP delivery, move Send back: the tracker lets the role Members; here it is any member',
      'workflow SHOP delivery, move Pass: the tracker lets the role QA leads, and also the permission CLOSE_ISSUES; here it is the team qa-leads (the tracker asks for all of these at once, and a move here takes one, so the narrowest stands)',
      'workflow SHOP delivery, move Shipped by the build: the tracker lets nobody, as it is hidden from everyone; here it is a rule alone',
      "workflow SHOP delivery, move Cancel: the tracker lets the role Administrators or the reporter; here it is the space's leads or whoever filed the item",
      'workflow SHOP delivery, move Ready for QA: a check that does not come across: checks a field: Due date',
      'workflow SHOP delivery, move Pass: a condition that does not come across: keeps off whoever made an earlier move',
    ]);
    expect(await m.states()).toEqual({ 'SHOP-1': 'todo', 'SHOP-2': 'in-progress', 'SHOP-3': 'done' });
    // The same moves in another order change nothing; a run that cannot read them keeps them, and says why.
    expect((await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, workflows: [{ ...FLOW, transitions: [...FLOW.transitions].reverse() }] }))?.drawn).toEqual([]);
    const before = await drawn();
    const refused = await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, workflows_unread: 'Jira answered 403' });
    expect(refused?.drawn).toEqual([]);
    expect(refused?.lines[0]).toBe(movesUnread('shop-jira/shop', 'Jira answered 403', true));
    expect(await drawn()).toEqual(before);
    // A workflow that lets any member go anywhere is a free one, and the roles the mirror wrote go with its moves.
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, workflows: [{ ...FLOW, transitions: SETUP.statuses.map((s) => ({ id: s.id, name: s.name, to: s.id })) }] });
    expect([(await def()).free, (await def()).roles['team-qa-leads']]).toEqual([true, undefined]);
  });

  test('once the team cuts over, the gate holds a mirrored move to its lead, its owner, or a rule (VAN-3175)', async () => {
    const m = await mirrored();
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, workflows: [FLOW] });
    await m.t.ctx.db.query('delete from workspace_mirrors where workspace_id = $1', [m.workspaceId]);
    await m.t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g-bob', $1, $2, 'user', $3, 'author')", [m.source.org_id, m.workspaceId, m.bob.principal.userId]);
    const move = async (who: { headers: Record<string, string> }, key: string, to: string) => m.t.json(`/api/v1/items/${key}/move`, { method: 'POST', headers: { ...who.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ to }) });
    const no = async (who: { headers: Record<string, string> }, key: string, to: string) => JSON.stringify((await move(who, key, to)).body);
    expect(await no(m.ada, 'SHOP-2', 'done')).toContain('is for a rule alone');
    expect(await no(m.ada, 'SHOP-2', 'todo')).toContain('draws no move from in-progress to todo');
    expect(await no(m.bob, 'SHOP-2', 'canceled')).toContain('is for lead or asker');
    // Bob is no lead until ada, who owns the space, names him one.
    expect((await m.t.ctx.db.query("insert into space_leads (org_id, workspace_id, user_id, named_by) values ($1, $2, $3, 'ada') returning user_id", [m.source.org_id, m.workspaceId, m.bob.principal.userId])).length).toBe(1);
    expect((await move(m.bob, 'SHOP-2', 'canceled')).status).toBe(200);
    expect((await move(m.ada, 'SHOP-3', 'canceled')).status).toBe(200);
  });

  test('what the tracker asks for and sets lands on the moves and the kind, the gate holds to it, and what has no place is said (VAN-3175)', async () => {
    const m = await mirrored(`${MAPPING}  Due Date: { label: due }\n`);
    const field = (id: string, name: string) => ({ id, name });
    const [due, priority, assignee, program] = [field('duedate', 'Due Date'), field('priority', 'Priority'), field('assignee', 'Assignee'), field('customfield_10050', 'Client Program')];
    const does = (part: 'validator' | 'action' | 'screen', says: string, d: NonNullable<NonNullable<(typeof FLOW)['transitions'][number]['rules']>[number]['does']>) => ({ part, key: `system:${d.is}`, says, does: d });
    const rules: Record<string, ReturnType<typeof does>[]> = {
      Start: [does('action', 'changes the assignee', { is: 'owner', field: assignee, to: 'actor' }), does('action', 'sets a field: Priority', { is: 'set', field: priority, value: 'High' })],
      'Ready for QA': [does('validator', 'checks a field: Due Date, Client Program', { is: 'needs', fields: [due, program] }), does('screen', 'opens a form', { is: 'form', fields: [priority, assignee] })],
      Pass: [does('action', 'sets a field: Due Date', { is: 'set', field: due, value: null }), does('action', 'sets a field: Priority', { is: 'set', field: priority, value: 'Someday' })],
    };
    const flow = { ...FLOW, transitions: FLOW.transitions.map((t) => ({ ...t, who: undefined, rules: rules[t.name] ?? [] })) };
    const setup: TrackerSetup = { ...SETUP, components: { list: [{ id: '1', name: 'Web' }] }, workflows: [flow], creates: [{ type: 'Task', needs: [field('summary', 'Summary'), due, assignee, field('components', 'Components'), field('environment', 'Environment')] }] };
    const def = async () => (await kindNamed(m.t.ctx.db, m.source.org_id, 'shop-jira/shop'))!.definition;
    const asks = async () => Object.fromEntries((await def()).moves.flatMap(({ from, to, needs, form, set, owner }) => (needs || form || set || owner ? [[`${from} > ${to}`, { ...(needs ? { needs } : {}), ...(form ? { form } : {}), ...(set ? { set } : {}), ...(owner ? { owner } : {}) }]] : [])));
    const must = async () => (await def()).labels.filter((l) => l.required && l.name !== 'type').map((l) => l.name);
    const r = await applyTrackerSetup(m.t.ctx, m.source, setup);
    expect(await asks()).toEqual({ 'todo > in-progress': { set: { priority: 'high' }, owner: 'actor' }, 'in-progress > qa': { needs: ['label:due'], form: ['label:priority', 'owner'] } });
    expect(await must()).toEqual(['component', 'due']);
    expect(r?.lines.filter((l) => l.includes('come across') && !l.startsWith('board'))).toEqual([
      'new items of shop-jira/shop: a field its tracker asks for does not come across: Environment (the mapping does not place it)',
      'workflow SHOP delivery, move Ready for QA: a check that does not come across whole: checks a field: Due Date, Client Program (Client Program: the mapping does not place it)',
      'workflow SHOP delivery, move Pass: an action that does not come across: sets a field: Due Date (Due Date: label due is never cleared)',
      'workflow SHOP delivery, move Pass: an action that does not come across: sets a field: Priority (Priority: the mapping has no value for Someday)',
    ]);
    expect((await applyTrackerSetup(m.t.ctx, m.source, setup))?.drawn).toEqual([]);
    // What the tracker stops asking goes, and a run that could not read it keeps it.
    await applyTrackerSetup(m.t.ctx, m.source, { ...SETUP, workflows_unread: 'Jira answered 403', creates_unread: 'Jira answered 403' });
    expect([Object.keys(await asks()).length, await must()]).toEqual([2, ['component', 'due']]);
    await applyTrackerSetup(m.t.ctx, m.source, { ...setup, creates: [{ type: 'Task', needs: [] }], workflows: [{ ...flow, transitions: flow.transitions.map((t) => (t.name === 'Ready for QA' ? { ...t, rules: [] } : t)) }] });
    expect(Object.keys(await asks())).toEqual(['todo > in-progress', 'qa > done']);
    expect(await must()).toEqual([]);
    // Cut over, the gate asks for what the tracker asked for, and the move sets what its rules set.
    await applyTrackerSetup(m.t.ctx, m.source, setup);
    await m.t.ctx.db.query('delete from workspace_mirrors where workspace_id = $1', [m.workspaceId]);
    const move = async (key: string, body: object) => m.t.json(`/api/v1/items/${key}/move`, { method: 'POST', headers: { ...m.ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
    expect(JSON.stringify((await move('SHOP-2', { to: 'qa' })).body)).toContain('label due set first');
    expect((await move('SHOP-2', { to: 'qa', labels: { due: '2026-03-01' } })).status).toBe(200);
  });

  test('a need an owner added to a mirrored move outlives the one the tracker drops, and two ways are one move that refuses neither', () => {
    const move = { from: 'todo', to: 'qa', label: 'Ready', who: ['author'] };
    const first = laidOver({ ...move, needs: ['label:due'], set: { priority: 'high' } }, { ...move, needs: ['note'] }, undefined);
    expect(first).toEqual({ move: { ...move, needs: ['label:due', 'note'], set: { priority: 'high' } }, wrote: { needs: ['label:due'], set: { priority: 'high' } } });
    expect(laidOver(move, first.move, first.wrote)).toEqual({ move: { ...move, needs: ['note'] }, wrote: {} });
    // Two ways between the same two states never ask for what one of them let through.
    expect(joined([{ needs: ['label:due', 'owner'], owner: 'actor' }, { needs: ['owner'], form: ['scope'], owner: 'actor' }])).toEqual({ asks: { needs: ['owner'], form: ['scope'], owner: 'actor' }, less: true });
  });
});
