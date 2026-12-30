/** Reading a Jira project's setup for its mirror (VAN-3052): statuses with their class and types, boards with their columns, limits, and filters. */
import { describe, expect, test } from 'bun:test';
import { fixtureFetch, fixtureContext } from '../testing.ts';
import { JiraSourceSchema } from './jira.ts';
import { cronOf } from './jira-cron.ts';
import { readJiraSetup } from './jira-setup.ts';
import { TrackerSetupSchema } from './setup.ts';
import { componentValue } from './ticket.ts';

const dir = `${import.meta.dir}/fixtures`;
const config = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });

const gadget = (id: number, kind: string, title: string, row: number, column = 0) => ({ id, title, moduleKey: `com.atlassian.jira.gadgets:${kind}`, position: { row, column } });
const settings = (dashboard: number, tile: number, value: Record<string, unknown>) => ({ match: `/dashboard/${dashboard}/items/${tile}/properties/config`, json: { key: 'config', value } });
/** Four shared dashboards, one of nobody's, and one private to the account that reads: 20 shows the project, 21 is a person's who left, 22 shows another project, 23 does not open. */
const DASHBOARD_ROUTES = [
  { match: /\/dashboard\/search\?.*startAt=0&/, json: { isLast: false, values: [{ id: '20', name: 'Beacon week', owner: { accountId: 'acct-ada', active: true }, sharePermissions: [{ type: 'loggedin' }] }, { id: '21', name: 'Old numbers', owner: { accountId: 'acct-gone', active: false }, sharePermissions: [{ type: 'global' }] }, { id: '24', name: 'My own', owner: { accountId: 'acct-bot', active: true }, sharePermissions: [] }] } },
  { match: /\/dashboard\/search\?.*startAt=3&/, json: { isLast: true, values: [{ id: '22', name: 'Shop week', owner: { accountId: 'acct-ada', active: true }, sharePermissions: [{ type: 'loggedin' }] }, { id: '23', name: 'Locked', owner: { accountId: 'acct-ada', active: true }, sharePermissions: [{ type: 'group' }] }] } },
  { match: /\/dashboard\/20\/gadget$/, json: { gadgets: [gadget(1, 'filter-results-gadget', 'Open work', 0), { ...gadget(2, '', 'By status', 0, 1), moduleKey: undefined, uri: 'rest/gadgets/1.0/g/com.atlassian.jira.gadgets:pie-chart-gadget/gadgets/piechart-gadget.xml' }, gadget(3, 'bubble-chart-gadget', 'Bubbles', 1)] } },
  settings(20, 1, { filterId: 'filter-100', columnNames: 'issuekey|summary', num: 10, isConfigured: true, refresh: '15' }),
  settings(20, 2, { projectOrFilterId: 'project-10000', statType: 'statuses' }),
  { match: /\/dashboard\/21\/gadget$/, json: { gadgets: [gadget(4, 'stats-gadget', 'Numbers', 0)] } },
  settings(21, 4, { projectOrFilterId: 'filter-100', statType: 'assignees', includeResolvedIssues: false }),
  { match: /\/dashboard\/22\/gadget$/, json: { gadgets: [gadget(5, 'stats-gadget', 'Numbers', 0)] } },
  settings(22, 5, { projectOrFilterId: 'project-10001', statType: 'assignees' }),
  { match: /\/dashboard\/23\/gadget$/, json: { errorMessages: ['no'] }, status: 403 },
];

/** Jira's setup routes; `refused` answers the project's statuses with that status, `workflows` its workflows, `versions` its versions, `components` its components, and `asks` its forms and what a new ticket needs. */
export function setupRoutes(o: { refused?: number; workflows?: number; versions?: number; components?: number; asks?: number } = {}) {
  return [
    o.workflows ? { match: /\/api\/3\/workflows$/, json: { errorMessages: ['no'] }, status: o.workflows } : { match: /\/api\/3\/workflows$/, file: 'jira-workflows.json' },
    { match: /\/project\/BCN\/role$/, json: { 'QA leads': 'https://example.atlassian.net/rest/api/3/project/10000/role/10100' } },
    { match: /\/group\/bulk\?/, json: { values: [{ groupId: 'g-qa', name: 'qa-team' }] } },
    ...(o.asks
      ? [{ match: /\/(createmeta|screens)\//, json: { errorMessages: ['no'] }, status: o.asks }]
      : [
          { match: /\/issue\/createmeta\/BCN\/issuetypes\/1\?startAt=0/, json: { total: 3, fields: [{ fieldId: 'summary', name: 'Summary', required: true, hasDefaultValue: false }, { fieldId: 'priority', name: 'Priority', required: true, hasDefaultValue: true, allowedValues: [{ id: '2', name: 'High' }] }] } },
          { match: /\/issue\/createmeta\/BCN\/issuetypes\/1\?startAt=2/, json: { total: 3, fields: [{ fieldId: 'duedate', name: 'Due date', required: true, hasDefaultValue: false }] } },
          { match: /\/issue\/createmeta\/BCN\/issuetypes\/2\?/, json: { total: 1, fields: [{ fieldId: 'summary', name: 'Summary', required: true, hasDefaultValue: false }] } },
          { match: /\/screens\/10\/tabs\?/, json: [{ id: 1, name: 'Main' }, { id: 2, name: 'More' }] },
          { match: /\/screens\/10\/tabs\/1\/fields\?/, json: [{ id: 'customfield_10050', name: 'Client Program' }, { id: 'resolution', name: 'Resolution' }] },
          { match: /\/screens\/10\/tabs\/2\/fields\?/, json: [{ id: 'assignee', name: 'Assignee' }] },
        ]),
    { match: /\/field\/search\?/, json: { values: [] } },
    o.refused ? { match: /\/project\/BCN\/statuses$/, json: { errorMessages: ['no'] }, status: o.refused } : { match: /\/project\/BCN\/statuses$/, file: 'jira-project-statuses.json' },
    o.versions ? { match: /\/project\/BCN\/versions$/, json: { errorMessages: ['no'] }, status: o.versions } : { match: /\/project\/BCN\/versions$/, file: 'jira-project-versions.json' },
    { match: /\/project\/BCN$/, json: { id: '10000', key: 'BCN', name: 'Beacon' } },
    o.components ? { match: /\/project\/BCN\/components$/, json: { errorMessages: ['no'] }, status: o.components } : { match: /\/project\/BCN\/components$/, file: 'jira-project-components.json' },
    { match: /\/agile\/1\.0\/board\?projectKeyOrId=BCN/, file: 'jira-boards.json' },
    ...[1, 2, 3, 4].map((id) => ({ match: new RegExp(`/agile/1\\.0/board/${id}/configuration$`), file: `jira-board-${id}-configuration.json` })),
    { match: /\/filter\/102$/, json: { errorMessages: ['The filter is private'] }, status: 403 },
    { match: /\/project\/BCN$/, json: { id: '10000', key: 'BCN', name: 'Beacon' } },
    ...DASHBOARD_ROUTES,
    ...['100', '101', '103'].map((id) => ({ match: new RegExp(`/filter/${id}$`), file: `jira-filter-${id}.json` })),
  ];
}

describe('jira setup reader (VAN-3052)', () => {
  test('reads each status once with its class and the types that hold it, and each board with its columns, limits, and filter', async () => {
    const f = fixtureFetch(dir, setupRoutes());
    const extra = { read: [{ id: 'customfield_10050', name: 'Client Program', as: 'customfield_10050', type: 'option' }, { id: 'duedate', name: 'Due date', as: 'Due date', type: 'date' }], missing: [] };
    const setup = TrackerSetupSchema.parse(await readJiraSetup(fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), extra));
    expect(setup.statuses.map((s) => [s.name, s.class, s.types])).toEqual([
      ['Backlog', 'not-started', ['Task']],
      ['To Do', 'not-started', ['Task', 'Bug']],
      ['In Progress', 'in-progress', ['Task', 'Bug']],
      ['QA', 'in-progress', ['Task']],
      ['Waiting for Client', 'in-progress', ['Task']],
      ['Done', 'done', ['Task', 'Bug']],
      ['Canceled', 'done', ['Task']],
    ]);
    expect(setup.boards.map((b) => b.name)).toEqual(['BCN board', "Ada's BCN board", "Bob's BCN board", 'Client view']);
    expect(setup.boards[0]!.columns[2]).toEqual({ name: 'Doing', statuses: ['3', '10002'], max: 3 });
    expect(setup.boards[0]!.filter).toBe('project = BCN ORDER BY Rank ASC');
    expect(setup.boards[2]).toMatchObject({ unread: 'its filter could not be read: Jira answered 403' });
    expect(setup.boards[2]!.filter).toBeUndefined();
    expect(setup.boards[3]!.columns.at(-1)).toEqual({ name: 'Empty', statuses: [] });
    // The custom fields the run reads, by id and name, and no field Jira ships; no field list is read for them.
    expect(setup.fields).toEqual([{ id: 'customfield_10050', name: 'Client Program' }]);
    expect(f.calls.some((c) => c.url.endsWith('/rest/api/3/field'))).toBe(false);
    // Each version with its dates and what Jira says of it.
    expect(setup.versions).toEqual({
      list: [
        { id: '10200', name: '1.0', description: 'The first checkout.', start: '2026-01-05', date: '2026-02-02', released: true, archived: false },
        { id: '10201', name: '2.0', date: '2026-03-02', released: false, archived: false },
        { id: '10202', name: 'Old wallet', released: false, archived: true },
      ],
    });
  });

  test('a component names whom it assigns only when that person is its own, never the project default', async () => {
    const f = fixtureFetch(dir, setupRoutes());
    const setup = TrackerSetupSchema.parse(await readJiraSetup(fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' })));
    expect(setup.components).toEqual({
      list: [
        { id: '10300', name: 'Payments', assignee: { login: 'acct-ada', name: 'Ada' } },
        { id: '10301', name: 'Web', assignee: { login: 'acct-bob', name: 'Bob' } },
        { id: '10302', name: 'Search, "old"' },
        { id: '10303', name: 'Docs' },
        { id: '10304', name: 'Wallet' },
      ],
    });
    // As a ticket's value and in a rule's query, a name can hold neither the comma between values nor a quote.
    expect(setup.components!.list.map((c) => componentValue(c.name))).toEqual(['Payments', 'Web', 'Search / old', 'Docs', 'Wallet']);
  });

  test('versions or components Jira refuses are said, and the workflow and boards still come across', async () => {
    const f = fixtureFetch(dir, setupRoutes({ versions: 403, components: 403 }));
    const setup = await readJiraSetup(fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }));
    expect(setup.versions).toEqual({ list: [], unread: 'they could not be read: Jira answered 403' });
    expect(setup.components).toEqual({ list: [], unread: 'they could not be read: Jira answered 403' });
    expect([setup.statuses.length, setup.boards.length]).toEqual([7, 4]);
  });

  test("reads each rule that is on and reaches the project, its ids by name, and never what a step sends outside; a rule list this account may not read says who may", async () => {
    const aris = (...p: string[]) => p.map((x) => `ari:cloud:jira:cloud-1:project/${x}`);
    const api = '/gateway/api/automation/public/jira/cloud-1/rest/v1/rule/';
    const rules = [
      { match: '/_edge/tenant_info', json: { cloudId: 'cloud-1' } },
      { match: /\/project\/BCN$/, json: { id: '10000' } },
      { match: /rest\/api\/3\/priority$/, json: [{ id: '1', name: 'Highest' }, { id: '2', name: 'High' }] },
      { match: /issueLinkType$/, json: { issueLinkTypes: [{ id: '10003', name: 'Relates', outward: 'relates to', inward: 'relates to' }] } },
      { match: /customFieldOption\/20001$/, json: { value: 'Beacon Retail' } },
      { match: `${api}summary?limit=100`, json: { data: [{ uuid: 'r-close', name: 'Close', state: 'ENABLED', ruleScopeARIs: aris('10000') }, { uuid: 'r-off', name: 'Off', state: 'DISABLED', ruleScopeARIs: aris('10000') }, { uuid: 'r-other', name: 'Other', state: 'ENABLED', ruleScopeARIs: aris('10001') }], links: { self: null, prev: null, next: '?cursor=two&limit=100' } } },
      { match: `${api}summary?cursor=two`, json: { data: [{ uuid: 'r-triage', name: 'Triage', state: 'ENABLED', ruleScopeARIs: ['ari:cloud:jira::site/cloud-1'] }], links: { self: null, prev: null, next: null } } },
      { match: `${api}r-close?redactSensitiveFields=true`, file: 'jira-rule-close.json' },
      { match: `${api}r-triage?redactSensitiveFields=true`, file: 'jira-rule-triage.json' },
    ];
    const read = async (extra: Parameters<typeof fixtureFetch>[1]) => TrackerSetupSchema.parse(await readJiraSetup(fixtureContext(config, fixtureFetch(dir, [...extra, ...setupRoutes()]).fetch, { 'https://vault.example.com/secrets/jira': 't' }))).automations!;
    const got = await read(rules);
    expect(got).toEqual({
      off: 1,
      list: [
        { id: 'r-close', name: 'Close the epic when its stories are done', when: { on: 'moved', to: ['Done'] }, steps: [{ each: 'parent', then: [{ ask: { parts: 'statusCategory = Done' }, then: [{ move: 'Done' }] }] }] },
        {
          id: 'r-triage',
          name: 'Sort new work',
          alone: true,
          when: { on: 'created' },
          steps: [
            { ask: { jql: '("Priority" in ("Highest", "High")) AND ("customfield_10050" = "Beacon Retail")' }, then: [{ give: { id: 'acct-ada' } }, { tell: { who: [{ id: 'acct-ada' }], say: '{{issue.key}} is urgent\n\nLook at {{issue.summary}} now.' } }], else: [{ note: 'Thanks, {{issue.reporter.displayName}}.' }] },
            { outside: 'sends a web request' },
          ],
        },
      ],
    });
    expect(JSON.stringify(got)).not.toContain('not-a-real-secret');
    const refused = await read([rules[0]!, rules[1]!, { match: `${api}summary`, json: {}, status: 403 }]);
    expect(refused.list).toEqual([]);
    expect(refused.unread).toContain('only a Jira administrator reads them');
  });

  test('a time Jira keeps as Quartz, a rate, or an RRULE is the same time in five cron fields, and one they cannot say is said', () => {
    const at = (s: object) => cronOf(s as Record<string, unknown>);
    expect(at({ method: 'CRON', cronExpression: '0 30 9 ? * MON-FRI' })).toEqual({ cron: '30 9 * * 1-5' });
    expect(at({ method: 'CRON', cronExpression: '0 0/15 8 1 JAN 2,6 *' })).toEqual({ cron: '0/15 8 1 1 1,5' });
    expect(at({ method: 'FIXED', cronExpression: '', rate: 4, rateInterval: 3600 })).toEqual({ cron: '0 */4 * * *' });
    expect(at({ method: 'BASIC', rRule: 'DTSTART:20260105T073000Z\nRRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE' })).toEqual({ cron: '30 7 * * 1,3' });
    for (const s of [{ method: 'CRON', cronExpression: '0 0 9 L * ?' }, { method: 'CRON', cronExpression: '0 0 9 ? * 2#1' }, { method: 'FIXED', rate: 5, rateInterval: 86400 }, { rRule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO' }]) expect(at(s)).toHaveProperty('none');
  });

  test("reads each workflow's moves with who Jira lets make them and its other rules, names nobody, and says why when Jira refuses (VAN-3175)", async () => {
    const read = async (o: { workflows?: number; asks?: number } = {}) => {
      const f = fixtureFetch(dir, setupRoutes(o));
      const extra = { read: [{ id: 'customfield_10050', name: 'Client Program', as: 'customfield_10050', type: 'option' }], missing: [] };
      return { f, setup: TrackerSetupSchema.parse(await readJiraSetup(fixtureContext(config, f.fetch, { 'https://vault.example.com/secrets/jira': 't' }), extra)) };
    };
    const { f, setup } = await read();
    // One call for every type, and one more for the type whose statuses no workflow of the answer holds exactly.
    expect(f.calls.filter((c) => c.url.endsWith('/rest/api/3/workflows')).map((c) => JSON.parse(c.body!) as unknown)).toEqual([['1', '2'], ['2']].map((of) => ({ projectAndIssueTypes: of.map((issueTypeId) => ({ projectId: '10000', issueTypeId })) })));
    expect(setup.workflows!.map((w) => [w.name, w.types])).toEqual([['BCN delivery', ['Task', 'Bug']]]);
    const moves = setup.workflows![0]!.transitions;
    // The move that makes a ticket is no move; one with no status to leave comes from any.
    expect(moves.map((t) => [t.name, t.from ?? 'any', t.to])).toEqual([
      ['Plan', ['10000'], '10001'],
      ['Start', ['10001'], '3'],
      ['Ready for QA', ['3'], '10002'],
      ['Pass', ['10002', '10003'], '10004'],
      ['Shipped by the build', ['3'], '10004'],
      ['Cancel', 'any', '10005'],
    ]);
    expect(moves[1]!.who).toEqual([[{ is: 'assignee', name: 'the assignee' }, { is: 'person', name: '2 people named by account' }]]);
    expect(JSON.stringify(setup.workflows)).not.toContain('acct-');
    // Either of a role and a group, and a permission besides.
    expect(moves[3]!.who).toEqual([[{ is: 'role', id: '10100', name: 'QA leads' }, { is: 'group', id: 'g-qa', name: 'qa-team' }], [{ is: 'permission', name: 'CLOSE_ISSUES' }]]);
    expect(moves[3]!.rules!.map((r) => [r.part, r.says])).toEqual([['condition', 'keeps off whoever made an earlier move'], ['action', 'copies one field to another: reporter, Assignee'], ['action', 'sets a field: Due Date'], ['action', 'sets a field: Labels'], ['action', 'sets a field: reporter']]);
    expect(moves[4]!.who).toEqual([[{ is: 'rule', name: 'hidden from everyone' }]]);
    // What Jira does after every move of its own accord is no rule of the team's.
    expect(moves[2]!.rules!.map((r) => [r.part, r.says])).toEqual([['validator', 'checks a field: Client Program, Due Date'], ['action', 'changes the assignee'], ['screen', 'opens a form']]);
    // What each asks for and sets, by the names a mapping knows; a list added to, a lead named, and a person's account are no move's to do.
    const does = (i: number) => (moves[i]!.rules ?? []).map((r) => r.does);
    const program = { id: 'customfield_10050', name: 'Client Program' };
    const assignee = { id: 'assignee', name: 'Assignee' };
    const due = { id: 'duedate', name: 'Due Date' };
    expect(does(1)).toEqual([{ is: 'owner', field: assignee, to: 'actor' }, { is: 'set', field: { id: 'priority', name: 'Priority' }, value: 'High' }]);
    expect(does(2)).toEqual([{ is: 'needs', fields: [program, due] }, undefined, { is: 'form', fields: [program, { id: 'resolution', name: 'Resolution' }, assignee] }]);
    expect(does(3)).toEqual([undefined, { is: 'owner', field: assignee, to: 'asker' }, { is: 'set', field: due, value: null }, undefined, undefined]);
    expect(setup.workflows![0]!.creates!.map((r) => r.does)).toEqual([{ is: 'needs', fields: [{ id: 'components', name: 'Components' }] }]);
    // A field Jira fills itself is not one a new ticket needs.
    expect(setup.creates!.map((c) => [c.type, c.needs.map((f) => f.name)])).toEqual([['Task', ['Summary', 'Due Date']], ['Bug', ['Summary']]]);
    const shut = (await read({ asks: 403 })).setup;
    expect([shut.creates, shut.creates_unread, shut.workflows![0]!.transitions[2]!.rules!.at(-1)]).toEqual([undefined, 'Jira answered 403', { part: 'screen', key: 'system:transition-screen', says: 'opens a form, whose fields could not be read: Jira answered 403' }]);
    const refused = (await read({ workflows: 403 })).setup;
    expect([refused.workflows, refused.workflows_unread, refused.statuses.length]).toEqual([undefined, 'Jira answered 403', 7]);
  });
});
