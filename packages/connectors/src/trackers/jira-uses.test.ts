/** Reading what a team uses in Jira for the move report (VAN-3175): each part on its own, a refused one with its reach, and the signs an add-on leaves. */
import { expect, test } from 'bun:test';
import { fixtureContext, fixtureFetch, type Route } from '../testing.ts';
import type { FetchLike } from '../connector.ts';
import { addonWords } from './jira-addons.ts';
import { namesProject } from './jira-dashboards.ts';
import { readJiraUses } from './jira-uses.ts';
import type { SetupDashboards } from './dashboards.ts';
import { JiraSourceSchema } from './jira.ts';
import type { SetupBoard } from './setup.ts';
import { TrackerUsesSchema, type TrackerUses } from './uses.ts';

const config = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });
const board = (id: string, type: string, filter: string): SetupBoard => ({ id, name: `Board ${id}`, type, columns: [], filter });
const BOARDS = [board('1', 'scrum', 'project = BCN ORDER BY Rank ASC'), board('2', 'kanban', 'project = BCN')];
/** One dashboard with an add-on's tile on the project, and the same add-on's tile on another. */
const DASHBOARDS: SetupDashboards = {
  project: { id: '10000', name: 'Beacon' },
  list: [{ id: '5', name: 'Beacon health', tiles: [{ id: '50', title: 'Pie', kind: 'com.example.charts:pie', row: 0, column: 0, filter: '7' }, { id: '51', title: 'Other', kind: 'com.example.charts:pie', row: 1, column: 0, project: '20000' }] }],
  filters: [{ id: '7', name: 'Late work', jql: 'project in ("Beacon", OTHER) AND due < now()' }],
};
const list = (values: unknown[]) => ({ values, isLast: true, isLastPage: true });
const refused = (match: RegExp): Route => ({ match, json: { errorMessages: ['no'] }, status: 403 });

const ROUTES: Route[] = [
  { match: /\/project\/BCN$/, json: { id: '10000', key: 'BCN', name: 'Beacon', projectTypeKey: 'service_desk' } },
  {
    match: /\/workflows\/search\?projectId=10000/,
    json: {
      statuses: [{ statusReference: 'r1', name: 'Open' }, { statusReference: 'r2', name: 'Waiting for approval' }],
      values: [{ id: 'w1', name: 'Beacon flow', statuses: [{ statusReference: 'r1' }, { statusReference: 'r2', approvalConfiguration: { active: 'true' } }], transitions: [{ id: '1', actions: [{ ruleKey: 'connect:remote', parameters: { appKey: 'com.example.stamper' } }] }] }],
      isLast: true,
    },
  },
  { match: /\/field\/search\?type=custom/, json: list([{ id: 'customfield_1', name: 'Client Program', schema: { custom: 'x:select' } }, { id: 'customfield_2', name: 'Old field', schema: { custom: 'x:text' } }]) },
  { match: /\/filter\/search\?.*overrideSharePermissions=true/, json: { errorMessages: ['Administer Jira is needed'] }, status: 400 },
  { match: /\/filter\/search\?/, json: list([{ id: '7', name: 'Late work', jql: 'project in ("Beacon", OTHER) AND due < now()', approximateLastUsed: '2026-10-01T00:00:00.000+0000' }, { id: '8', name: 'Board filter', jql: 'project = BCN' }, { id: '9', name: 'Elsewhere', jql: 'project = OTHER' }]) },
  { match: /\/board\/1\/sprint/, json: list([{ id: 1, name: 'Sprint 1', state: 'closed' }, { id: 2, name: 'Sprint 2', state: 'active' }]) },
  { match: /\/_edge\/tenant_info$/, json: { cloudId: 'cloud' } },
  { match: /\/rule\/summary\?cursor=2$/, json: { links: { next: null }, data: [{ uuid: 'c', name: 'Elsewhere', state: 'ENABLED', ruleScopeARIs: ['ari:cloud:jira:cloud:project/100001'] }, { uuid: 'd', name: 'Every project', state: 'ENABLED', ruleScopeARIs: ['ari:cloud:jira::site/cloud'] }] } },
  { match: /\/rule\/summary/, json: { links: { next: '?cursor=2' }, data: [{ uuid: 'a', name: 'Close old work', state: 'DISABLED', ruleScopeARIs: ['ari:cloud:jira:cloud:project/10000'] }] } },
  { match: /\/rest\/plugins\/1\.0\/$/, json: { plugins: [{ key: 'com.example.charts', name: 'Charts', enabled: true, userInstalled: true }, { key: 'com.example.stamper', name: 'Stamper', enabled: true, userInstalled: true }, { key: 'com.harborline.addon', name: 'Ledger Link', enabled: true, userInstalled: true, vendor: { name: 'Harborline' } }, { key: 'com.example.stamper-pro', name: 'Unused', enabled: true, userInstalled: true }, { key: 'jira.core', name: 'Core', enabled: true, userInstalled: false }] } },
  { match: /\/user\/search\?query=Ledger/, json: [{ accountId: 'app-1', accountType: 'app', displayName: 'Ledger Link' }] },
  { match: /\/user\/search/, json: [] },
  { match: /\/requesttype\?/, json: list([{ id: '1', name: 'Get help' }]) },
  refused(/\/queue\?/),
  { match: /\/search\/jql$/, json: { issues: [{ key: 'BCN-1' }] } },
  { match: /\/request\/BCN-1\/sla/, json: list([{ id: '1', name: 'Time to resolution' }]) },
];

/** The site; a count answers by what its query asks. */
function site(over: Route[] = []): FetchLike {
  const f = fixtureFetch(import.meta.dir, [...over, ...ROUTES]);
  return async (input, init) => {
    if (!String(input).endsWith('/search/approximate-count')) return f.fetch(input, init);
    const { jql } = JSON.parse(String(init?.body)) as { jql: string };
    const count = jql.includes('cf[1]') ? 12 : jql.includes('updatedBy("app-1"') ? 3 : jql.includes('harborline') ? 4 : 0;
    return new Response(JSON.stringify({ count }), { headers: { 'content-type': 'application/json' } });
  };
}

const read = async (over?: Route[], ms?: number): Promise<TrackerUses> => TrackerUsesSchema.parse(await readJiraUses(fixtureContext(config, site(over), { 'https://vault.example.com/secrets/jira': 't' }), { boards: BOARDS, dashboards: DASHBOARDS }, ms));
const part = (u: TrackerUses, name: string) => u.parts.find((p) => p.part === name)!;

test('each part lists only what is the project’s own, and an add-on carries every sign of use, the ones only tickets show too', async () => {
  const u = await read();
  expect(part(u, 'workflows').things).toEqual([{ id: 'w1', name: 'Beacon flow', about: '2 statuses, 1 move' }]);
  expect(part(u, 'fields').things.map((f) => [f.name, f.count])).toEqual([['Client Program', 12], ['Old field', 0]]);
  // A filter that names the project by its name counts; a board's own filter is the board's.
  expect(part(u, 'filters').things.map((f) => [f.name, f.used])).toEqual([['Late work', '2026-10-01']]);
  expect(part(u, 'filters').unread?.reach).toContain('Administer Jira');
  expect(part(u, 'sprints').things).toEqual([{ id: '1', name: 'Board 1', about: '2 sprints; running now: Sprint 2' }]);
  expect(part(u, 'automations').things.map((x) => [x.name, x.off ?? false])).toEqual([['Close old work', true], ['Every project', false]]);
  expect(part(u, 'add-ons').things.map((x) => [x.name, x.signs])).toEqual([
    ['Charts', [{ where: 'tile', count: 1 }]],
    ['Stamper', [{ where: 'step', count: 1 }]],
    ['Ledger Link', [{ where: 'ticket', count: 3 }, { where: 'words', count: 4 }]],
    ['Unused', []],
  ]);
  expect(part(u, 'request types').things).toHaveLength(1);
  expect(part(u, 'targets').things.map((x) => x.name)).toEqual(['Time to resolution']);
  expect(part(u, 'approvals').things.map((x) => x.name)).toEqual(['Waiting for approval']);
  // A refused part says why and the reach that opens it, and the rest still came.
  expect(part(u, 'queues')).toEqual({ part: 'queues', things: [], unread: { why: "Jira answered 403 to the mirror's sign-in.", reach: 'Service Desk Team, on this project' } });
});

test('a project that is no service desk has no desk parts, and a name in a filter or a key is never taken for another', async () => {
  const u = await read([{ match: /\/project\/BCN$/, json: { id: '10000', key: 'BCN', name: 'Beacon', projectTypeKey: 'software' } }]);
  expect(u.parts.map((p) => p.part)).toEqual(['workflows', 'fields', 'filters', 'sprints', 'automations', 'add-ons']);
  const p = { id: '10000', key: 'BCN', name: 'Beacon (old), east' };
  expect(['project = bcn', 'project in (OTHER, BCN)', 'type = Bug AND project="10000"'].map((q) => namesProject(q, p))).toEqual([true, true, true]);
  expect(['project = BCNX', 'project != BCN', 'project not in (BCN)', 'summary ~ BCN'].map((q) => namesProject(q, p))).toEqual([false, false, false, false]);
  expect(addonWords({ key: 'com.harborlineEast.jira.addon', name: 'Ledger Link' })).toEqual(['ledger link', 'harborline']);
});
