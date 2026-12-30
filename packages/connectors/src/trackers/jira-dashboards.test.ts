/** Reading a Jira site's shared dashboards for a mirror (VAN-3175 point 7): the ones that show the project, their tiles, and the filter behind each. */
import { expect, test } from 'bun:test';
import { keptStore } from '../kept.ts';
import { fixtureContext, fixtureFetch, TEST_NOW } from '../testing.ts';
import { SetupDashboardsSchema } from './dashboards.ts';
import { jiraDashboards, namesProject, tileShows } from './jira-dashboards.ts';
import { JiraSourceSchema } from './jira.ts';
import { setupRoutes } from './jira-setup.test.ts';

const config = JiraSourceSchema.parse({ url: 'https://example.atlassian.net', project: 'BCN', email: 'ada@example.com', token: 'https://vault.example.com/secrets/jira' });
const secrets = { 'https://vault.example.com/secrets/jira': 't' };

test('each shared dashboard that shows the project comes with its tiles and the filter behind each, and one that does not open is said', async () => {
  const f = fixtureFetch(`${import.meta.dir}/fixtures`, setupRoutes());
  const read = SetupDashboardsSchema.parse(await jiraDashboards(fixtureContext(config, f.fetch, secrets), false));
  expect(read).toEqual({
    project: { id: '10000', name: 'Beacon' },
    list: [
      {
        id: '20',
        name: 'Beacon week',
        tiles: [
          { id: '1', title: 'Open work', kind: 'com.atlassian.jira.gadgets:filter-results-gadget', row: 0, column: 0, filter: '100', settings: { columnNames: 'issuekey|summary', num: '10' } },
          { id: '2', title: 'By status', kind: 'com.atlassian.jira.gadgets:pie-chart-gadget', row: 0, column: 1, project: '10000', settings: { statType: 'statuses' } },
          { id: '3', title: 'Bubbles', kind: 'com.atlassian.jira.gadgets:bubble-chart-gadget', row: 1, column: 0, unread: 'Jira keeps no settings for it' },
        ],
      },
      { id: '21', name: 'Old numbers', ownerGone: true, tiles: [{ id: '4', title: 'Numbers', kind: 'com.atlassian.jira.gadgets:stats-gadget', row: 0, column: 0, filter: '100', settings: { statType: 'assignees', includeResolvedIssues: 'false' } }] },
    ],
    filters: [{ id: '100', name: expect.any(String), jql: 'project = BCN ORDER BY Rank ASC' }],
    unread: 'these did not open: Locked (Jira answered 403)',
  });
  // A dashboard this account shares with nobody is its own, and a filter two tiles show is read once.
  expect(f.calls.some((c) => c.url.includes('/dashboard/24/'))).toBe(false);
  expect(f.calls.filter((c) => c.url.endsWith('/filter/100'))).toHaveLength(1);
});

test('dashboards are read once a day, sent again by the runs between, and a read that fails sends the last one and says so', async () => {
  const routes = setupRoutes();
  const run = async (from: Record<string, unknown>, hours: number, refused = false) => {
    const f = fixtureFetch(`${import.meta.dir}/fixtures`, refused ? [{ match: '/dashboard/search', json: {}, status: 403 }, ...routes] : routes);
    const kept = keptStore(from);
    const read = await jiraDashboards({ ...fixtureContext(config, f.fetch, secrets), kept, now: () => new Date(Date.parse(TEST_NOW) + hours * 3_600_000) }, false);
    return { read, calls: f.calls.length, kept: kept.entries() };
  };
  const first = await run({}, 0);
  const between = await run(first.kept, 23);
  expect([between.calls, between.read]).toEqual([0, first.read]);
  const failed = await run(between.kept, 25, true);
  expect([failed.read.list.length, failed.read.unread]).toEqual([2, 'they could not be read: Jira answered 403']);
  // The failed read is no read: the next run asks again.
  expect((await run(failed.kept, 25)).calls).toBeGreaterThan(5);
});

test('a tile names what it shows in the shapes Jira keeps, and a shape not known names nothing', () => {
  expect(['filter-10', '10'].map((filterId) => tileShows({ filterId }))).toEqual([{ filter: '10' }, { filter: '10' }]);
  expect(tileShows({ projectOrFilterId: 'project-7' })).toEqual({ project: '7' });
  expect(tileShows({ id: 'filter-9', type: 'filter' })).toEqual({ filter: '9' });
  expect(tileShows({ id: '9', type: 'project' })).toEqual({ project: '9' });
  expect([{ projectOrFilterId: '10' }, { id: '9' }, {}].map(tileShows)).toEqual([{}, {}, {}]);
  const p = { key: 'BCN', id: '10000', name: 'Beacon Web' };
  expect(['project = bcn', 'project in (SHOP,BCN)', 'project="Beacon Web"', 'project = 10000'].map((q) => namesProject(q, p))).toEqual([true, true, true, true]);
  expect(['project = BCNX', 'summary ~ BCN', 'assignee = currentUser()'].map((q) => namesProject(q, p))).toEqual([false, false, false]);
});
