/** The move report (VAN-3175): each thing a mirrored team uses has one answer, the people the hub cannot name are counted with their open work, and one number heads the space. */
import { expect, test } from 'bun:test';
import type { TrackerSetup, TrackerUses, UsePart } from '@vantage/connectors';
import { PAGE_HEADER } from '../web/app-paths.ts';
import { ingestBatch } from './ingest.ts';
import { f, seeded, ticket, who } from './mirror-kit.ts';
import type { MoveReport } from './move-report.ts';
import { sourceById } from './repo.ts';

const status = (id: string, name: string, cls: 'not-started' | 'in-progress' | 'done') => ({ id, name, class: cls, types: ['Task'] });
const tile = (id: string, kind: string) => ({ id, title: `Tile ${id}`, kind: `com.atlassian.jira.gadgets:${kind}`, row: 0, column: 0, filter: '100', settings: { statType: 'statuses' } });
const COLUMNS = [{ name: 'To Do', statuses: ['1'] }, { name: 'Doing', statuses: ['2'] }, { name: 'Done', statuses: ['3'] }];
const SETUP: TrackerSetup = {
  statuses: [status('1', 'To Do', 'not-started'), status('2', 'In Progress', 'in-progress'), status('3', 'Done', 'done')],
  boards: [
    { id: '1', name: 'SHOP board', type: 'kanban', columns: COLUMNS, filter: 'project = SHOP' },
    { id: '2', name: "Bob's board", type: 'kanban', columns: COLUMNS, unread: 'its filter could not be read: Jira answered 403' },
    { id: '3', name: 'Elsewhere', type: 'kanban', columns: [{ name: 'Open', statuses: ['99'] }] },
  ],
  workflows: [
    { name: 'Shop flow', types: ['Task'], transitions: [{ id: '11', name: 'Start', from: ['1'], to: '2', who: [[{ is: 'assignee', name: 'the assignee' }]] }, { id: '21', name: 'Ship', from: ['2'], to: '3', rules: [{ part: 'validator', key: 'system:validate-field-value', says: 'checks a field: Components' }] }] },
  ],
  dashboards: {
    project: { id: '10000', name: 'Shop Web' },
    list: [
      { id: '20', name: 'Shop health', tiles: [tile('1', 'pie-chart-gadget')] },
      { id: '21', name: 'Shop week', ownerGone: true, tiles: [tile('2', 'filter-results-gadget'), tile('3', 'bubble-chart-gadget')] },
      { id: '22', name: 'Bubbles', tiles: [tile('4', 'bubble-chart-gadget')] },
    ],
    filters: [{ id: '100', name: 'Tiles', jql: 'project = SHOP' }],
  },
  automations: {
    list: [
      { id: 'Close old work', name: 'Close old work', when: { on: 'noted' }, steps: [{ move: 'Done' }] },
      { id: 'Tell the floor', name: 'Tell the floor', when: { on: 'created' }, steps: [{ note: 'Seen' }, { outside: 'posts to Slack' }] },
      { id: 'Mail out', name: 'Mail out', when: { on: 'created' }, steps: [{ outside: 'sends an email' }] },
      { id: 'Copy it', name: 'Copy it', when: { on: 'created' }, steps: [{ none: 'copies an issue' }] },
    ],
  },
  versions: { list: [{ id: '10200', name: '1.0', released: true, archived: false }] },
};
const part = (name: UsePart['part'], things: (Omit<UsePart['things'][number], 'id'> & { id?: string })[], more: Partial<UsePart> = {}): UsePart => ({ part: name, things: things.map((t) => ({ id: t.name, ...t })), ...more });
const USES: TrackerUses = {
  read: new Date().toISOString(),
  parts: [
    part('workflows', [{ name: 'Shop flow', about: '3 statuses, 4 moves' }]),
    part('fields', [{ name: 'Client Program', count: 12 }, { name: 'Environment', count: 3 }, { name: 'Old field', count: 0 }]),
    part('filters', [{ name: 'Tiles', id: '100', query: 'project = SHOP', used: '2020-01-01' }, { name: 'In work', query: 'project = SHOP AND status = "In Progress"' }, { name: 'Odd', query: 'project = SHOP AND summary ~ cart' }, { name: 'Dusty', query: 'project = SHOP', used: '2020-01-01' }]),
    part('sprints', [{ name: 'SHOP board', about: '2 sprints' }]),
    part('automations', [{ name: 'Close old work' }, { name: 'Tell the floor' }, { name: 'Mail out' }, { name: 'Copy it' }, { name: 'Off rule', off: true }, { name: 'By script', about: 'Merge twins' }]),
    part('add-ons', [
      { name: 'Charts', signs: [{ where: 'tile', count: 1 }] },
      { name: 'Ledger Link', signs: [{ where: 'words', count: 4 }] },
      { name: 'Unused', signs: [] },
      { name: 'Kept out', signs: [{ where: 'field', count: 1 }] },
    ]),
    part('request types', [{ name: 'Get help' }]),
    part('queues', [], { unread: { why: "Jira answered 403 to the mirror's sign-in.", reach: 'Service Desk Team, on this project' } }),
    part('targets', [{ name: 'Time to resolution' }]),
    part('approvals', [{ name: 'Waiting for approval' }]),
  ],
};

test('every part a team uses is listed with one answer each, and the space and the one its team works in show how much comes across', async () => {
  const m = await seeded();
  const ingest = async (setup: TrackerSetup, tickets = [] as ReturnType<typeof ticket>[]) => ingestBatch(m.t.ctx, { source: (await sourceById(m.t.ctx.db, 'jm1'))!, batch: { source: 'jira-mirror', observed: new Date().toISOString(), partial: true, entities: [], relations: [], tickets, setup }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
  const answer = async () => (await m.t.json(`/api/v1/workspaces/${m.mirror}/mirror`, { headers: m.ada.headers })).body as { uses?: MoveReport; carried?: { across: number; total: number } };
  const zed = (key: string, state: string) => ticket(key, { fields: { ...ticket(key).fields, Status: f(state), Assignee: who('acct-zed'), Components: f('Cart') } });
  // Until the team's use is read there is no report and no number.
  expect((await ingest(SETUP, [ticket('SHOP-1'), zed('SHOP-2', 'To Do'), zed('SHOP-3', 'In Progress'), zed('SHOP-4', 'Done')])).warnings.filter((w) => w.includes('report'))).toEqual([]);
  expect(await answer()).not.toHaveProperty('uses');

  await m.t.ctx.db.query('update workspace_mirrors set mapping = mapping || $1', ['addons: { Kept out: dropped }\nautomations: { By script: vantage }\n']);
  await ingest({ ...SETUP, uses: USES });
  const { uses, carried } = await answer();
  const said = Object.fromEntries(uses!.parts.map((p) => [p.part, Object.fromEntries(p.lines.map((l) => [l.name, l.answer]))]));
  expect(said).toEqual({
    workflows: { 'Shop flow': 'comes across in part' },
    fields: { 'Issue Type': 'comes across', Status: 'comes across', Assignee: 'comes across', Priority: 'comes across', Components: 'comes across', 'Client Program': 'no answer yet', Environment: 'no answer yet', 'Old field': 'not used' },
    boards: { 'SHOP board': 'comes across', "Bob's board": 'comes across in part', Elsewhere: 'no answer yet' },
    versions: { '1.0': 'comes across' },
    filters: { Tiles: 'comes across', 'In work': 'comes across in part', Odd: 'no answer yet', Dusty: 'not used' },
    sprints: { 'SHOP board': 'no answer yet' },
    dashboards: { 'Shop health': 'comes across', 'Shop week': 'comes across in part', Bubbles: 'no answer yet' },
    automations: { 'Close old work': 'comes across', 'Tell the floor': 'comes across in part', 'Mail out': 'the estate rebuilds it', 'Copy it': 'no answer yet', 'Off rule': 'not used', 'By script': 'Vantage takes it on' },
    'add-ons': { Charts: 'Vantage takes it on', 'Ledger Link': 'the estate rebuilds it', Unused: 'dropped', 'Kept out': 'dropped' },
    'request types': { 'Get help': 'no answer yet' },
    targets: { 'Time to resolution': 'no answer yet' },
    approvals: { 'Waiting for approval': 'no answer yet' },
  });
  expect(uses!.parts.flatMap((p) => p.lines).filter((l) => !l.says.trim())).toEqual([]);
  expect(uses!.parts.find((p) => p.part === 'filters')!.lines[1]!.says).toBe('Here it reads: state: in-progress. Nobody has saved it here yet.');
  // Each who and rule of a workflow says what became of it.
  expect(uses!.parts.find((p) => p.part === 'workflows')!.lines[0]!.notes).toEqual(["Move Start: the tracker lets the assignee; here it is the item's owner.", 'Move Ship: a check that does not come across: checks a field: Components.']);
  // So does a rule that comes across in part.
  expect(uses!.parts.find((p) => p.part === 'automations')!.lines[1]!.notes).toEqual(['It posts to Slack, which no rule here does; the estate builds that part as its own listener, and the rest of the rule is written.']);
  // Things nobody uses are out of the count: 10 of 29 in use come across.
  expect(carried).toEqual({ across: 10, total: 29 });
  expect(uses!.people).toEqual({ count: 1, open: 2, names: [{ name: 'No name in the tracker', open: 2 }] });
  expect(uses!.unread.map((u) => [u.part, u.reach])).toEqual([['queues', 'Service Desk Team, on this project'], ['boards', 'The owner of each filter shares it with this project'], ['dashboards', 'Each owner shares theirs']]);

  // The number heads the copy and the space its team works in.
  const head = async (slug: string) => JSON.stringify(await (await m.t.json(`/w/${slug}`, { headers: { ...m.ada.headers, [PAGE_HEADER]: '1' } })).body);
  expect(await head(m.mirror)).toContain('"carried":{"across":10,"total":29}');
  expect(await head(m.native)).toContain('"carried":{"across":10,"total":29}');

  // A run that did not read the use again still answers by the mapping as it is now.
  const row = (await m.t.ctx.db.query<{ mapping: string }>('select mapping from workspace_mirrors'))[0]!;
  await m.t.ctx.db.query('update workspace_mirrors set mapping = $1', [row.mapping.replace('labels:', 'labels:\n  Client Program: { label: program }')]);
  const { workflows: [flow] = [], ...rest } = SETUP;
  await ingest({ ...SETUP, workflows: [{ ...flow!, transitions: flow!.transitions.map(({ rules: _, ...t }) => t) }] });
  expect((await answer()).carried).toEqual({ across: 12, total: 29 });
  // A field the tracker asks of every new ticket, and no new item here must name, is said on that field.
  await ingest({ ...SETUP, creates: [{ type: 'Task', needs: [{ id: 'environment', name: 'Environment' }] }] });
  const asked = (await answer()).uses!.parts.find((p) => p.part === 'fields')!.lines.find((l) => l.name === 'Environment')!;
  expect([asked.answer, asked.notes?.[0]]).toEqual(['no answer yet', expect.stringContaining('A new item here goes without it')]);
  // Moves the sign-in could not read are named with the reach that opens them.
  await ingest({ ...rest, workflows_unread: 'Jira answered 403' });
  const later = await answer();
  expect(later.carried).toEqual({ across: 11, total: 29 });
  expect(later.uses!.unread.find((u) => u.part === 'workflows')?.why).toBe('Who may make each move was not read: Jira answered 403.');
});

test('what a sign-in could not see is never said to be missing: an add-on is dropped with the places left unread', async () => {
  const m = await seeded();
  const uses: TrackerUses = { read: new Date().toISOString(), parts: [part('fields', [], { unread: { why: 'No.', reach: 'More' } }), part('add-ons', [{ name: 'Unused', signs: [] }])] };
  await ingestBatch(m.t.ctx, { source: (await sourceById(m.t.ctx.db, 'jm1'))!, batch: { source: 'jira-mirror', observed: new Date().toISOString(), partial: true, entities: [], relations: [], setup: { ...SETUP, uses } }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
  const report = (await m.t.ctx.db.query<{ report: MoveReport }>('select report from workspace_mirror_reports'))[0]!.report;
  expect(report.parts.find((p) => p.part === 'add-ons')!.lines[0]!.says).toBe('No sign of use here: no dashboard tile, no workflow move, no ticket of the last year. The sign-in could not read the fields, so look there first.');
});
