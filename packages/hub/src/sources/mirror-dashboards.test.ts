/** A tracker's shared dashboards in the mirror's space (VAN-3175 point 7): each tile a panel with the tracker's own numbers, or a line that says why not. */
import { expect, test } from 'bun:test';
import type { SetupDashboards, SetupTile, TrackerSetup } from '@vantage/connectors';
import type { DashboardWidget } from '../dashboards/model.ts';
import { memo } from '../widgets/read.ts';
import { readPanel } from '../widgets/panel/read.ts';
import { writeSaved } from '../tracking/saved-query.ts';
import { cutMirror, setSister } from '../workspace-mirror.ts';
import { f, seeded, ticket, who } from './mirror-kit.ts';
import { PRIVATE_LINE } from './mirror-dashboards.ts';
import { applyTrackerSetup } from './mirror-setup.ts';
import { sourceById } from './repo.ts';

const G = 'com.atlassian.jira.gadgets:';
const tile = (id: number, kind: string, title: string, more: Partial<SetupTile> = {}): SetupTile => ({ id: String(id), title, kind: `${G}${kind}`, row: id, column: id % 2, ...more });
const status = (id: string, name: string, cls: 'not-started' | 'in-progress' | 'done') => ({ id, name, class: cls, types: ['Task'] });
const DONE = [status('5', 'Done', 'done'), status('6', 'Closed', 'done')];

const WEEK: SetupDashboards['list'][number] = {
  id: '20',
  name: 'Shop week',
  tiles: [
    tile(1, 'filter-results-gadget', 'Filter Results', { filter: '100', settings: { columnNames: 'issuetype|issuekey|summary|assignee|timespent', num: '20' } }),
    tile(2, 'pie-chart-gadget', 'By status', { project: '10000', settings: { statType: 'statuses' } }),
    tile(3, 'stats-gadget', 'Who has what', { filter: '101', settings: { statType: 'assignees' } }),
    tile(4, 'two-dimensional-stats-gadget', 'Priority by status', { project: '10000', settings: { xstattype: 'priorities', ystattype: 'statuses' } }),
    tile(5, 'assigned-to-me-gadget', 'Mine'),
    tile(6, 'created-vs-resolved-gadget', 'Created and resolved', { project: '10000' }),
    tile(7, 'pie-chart-gadget', 'By component', { project: '10000', settings: { statType: 'components' } }),
    tile(8, 'pie-chart-gadget', 'Finished by person', { filter: '102', settings: { statType: 'assignees' } }),
    tile(9, 'filter-results-gadget', 'Locked', { filter: '103' }),
    tile(10, 'pie-chart-gadget', 'Beacon', { project: '10001', settings: { statType: 'statuses' } }),
  ],
};
const DASHBOARDS: SetupDashboards = {
  project: { id: '10000', name: 'Shop Web' },
  list: [WEEK, { id: '21', name: 'Old numbers', ownerGone: true, tiles: [tile(1, 'bubble-chart-gadget', 'Bubbles')] }],
  filters: [
    { id: '100', name: 'Under way', jql: 'project = "Shop Web" AND status = "In Progress" ORDER BY Rank ASC' },
    { id: '101', name: 'Two projects', jql: 'project in (SHOP, BCN) ORDER BY key DESC' },
    // `state: done` reads every finished state, so this one alone cannot be asked for beside Closed.
    { id: '102', name: 'Finished', jql: 'project = SHOP AND status = Done' },
    { id: '103', name: '103', unread: 'Jira answered 403' },
  ],
};

async function shop() {
  const m = await seeded();
  const source = (await sourceById(m.t.ctx.db, 'jm1'))!;
  const setup = (dashboards: SetupDashboards, statuses: TrackerSetup['statuses'] = [status('1', 'To Do', 'not-started'), status('2', 'In Progress', 'in-progress'), ...DONE]) => applyTrackerSetup(m.t.ctx, source, { statuses, boards: [], dashboards });
  const at = (key: string, state: string, by?: string, priority = 'High') => ticket(key, { fields: { 'Issue Type': f('Task'), Status: f(state), Priority: f(priority), ...(by ? { Assignee: who(by) } : {}) } });
  const rows = () => m.t.ctx.db.query<{ slug: string; name: string; widgets: DashboardWidget[]; updated_at: Date }>('select slug, name, widgets, updated_at from dashboards where workspace_id = $1 order by slug', [m.workspaceId]);
  const queries = () => m.t.ctx.db.query<{ slug: string; name: string; text: string; updated_at: Date }>('select slug, name, text, updated_at from saved_queries where workspace_id = $1 order by slug', [m.workspaceId]);
  /** Each panel as Ada reads it: a table's cells, or a chart's stops and series. */
  const read = async () => {
    const env = { ctx: m.t.ctx, p: m.ada.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: '2026-12-17', once: memo() };
    const out: Record<string, unknown> = {};
    for (const w of (await rows())[0]!.widgets) {
      const got = await readPanel(env, w.panel!);
      if ('missing' in got) throw new Error(got.missing);
      out[w.title!] = got.chart ? { labels: got.chart.labels, series: Object.fromEntries(got.chart.series.map((s) => [s.name, s.values])) } : got.frame!.rows.map((r) => r.values.map((v) => (v && typeof v === 'object' && 'title' in v ? v.title : v)));
    }
    return out;
  };
  return { ...m, source, setup, at, rows, queries, read };
}

test("each tile that lists or counts shows the tracker's own work and numbers, and every tile that cannot is said with why", async () => {
  const m = await shop();
  await m.setup(DASHBOARDS);
  await m.push([m.at('SHOP-1', 'To Do', 'acct-ada'), m.at('SHOP-2', 'In Progress', 'acct-bob', 'Medium'), m.at('SHOP-3', 'In Progress', 'acct-ada'), m.at('SHOP-4', 'Done', 'acct-ada'), m.at('SHOP-5', 'Closed', 'acct-bob')]);
  const r = await m.setup(DASHBOARDS);
  expect((await m.rows()).map((d) => [d.slug, d.name])).toEqual([['shop-week', 'Shop week']]);
  const got = await m.read();
  expect((got['Under way'] as unknown[][]).map((x) => x.slice(0, 2)).sort()).toEqual([['Task', 'SHOP-2'], ['Task', 'SHOP-3']]);
  expect(got['By status']).toEqual({ labels: expect.arrayContaining(['In progress', 'To do', 'Done', 'Closed']), series: { Items: [2, 1, 1, 1] } });
  // Jira's table of counts leaves finished work out.
  expect(got['Who has what']).toEqual([['ada', 2], ['bob', 1]]);
  expect(got['Priority by status']).toMatchObject({ labels: ['high', 'medium'] });
  expect((got['Mine'] as unknown[][]).map((x) => x[0]).sort()).toEqual(['SHOP-1', 'SHOP-3']);
  expect(Object.keys(got)).toHaveLength(5);
  expect(r!.lines.filter((l) => /^(dashboard|filter)/.test(l))).toEqual([
    'filter Under way: orders by Rank, which the hub does not; its lists read newest change first',
    'dashboard Shop week: tile Under way leaves out the columns timespent, which the mirror does not carry',
    'dashboard Shop week: tile Created and resolved does not come across: Vantage has no form for created vs resolved',
    'dashboard Shop week: tile By component does not come across: it counts by components, which holds several values on one ticket, and the hub counts them as one',
    'dashboard Shop week: tile Finished by person does not come across: its filter does not come across, as its status Done shares a state here with another status',
    'dashboard Shop week: tile Locked does not come across: its filter could not be read: Jira answered 403',
    'dashboard Shop week: tile Beacon does not come across: it shows another project than SHOP',
    "dashboard Shop week: Who has what, Mine showed other projects too, and show SHOP's part here",
    'dashboard Old numbers: its owner has left Jira, so nobody there keeps it; name who keeps it here',
    'dashboard Old numbers: tile Bubbles does not come across: Vantage has no form for bubble chart',
    'dashboard Old numbers: none of its tiles come across, so it makes no dashboard',
    PRIVATE_LINE,
  ]);
});

test("a run writes only what changed, takes away what Jira no longer has once it read the whole list, and never touches a person's own", async () => {
  const m = await shop();
  await m.setup(DASHBOARDS);
  const org = m.source.org_id;
  await m.t.ctx.db.query("insert into dashboards (id, org_id, workspace_id, slug, name) values ('own', $1, $2, 'ours', 'Ours')", [org, m.workspaceId]);
  const before = [await m.rows(), await m.queries()];
  expect(before[1]!.map((q) => q.slug)).toEqual(['shop-jira-two-projects', 'shop-jira-under-way']);
  await m.setup(DASHBOARDS);
  expect([await m.rows(), await m.queries()]).toEqual(before as never);
  // A new name keeps the address.
  await m.setup({ ...DASHBOARDS, list: [{ ...WEEK, name: 'Our week' }] });
  expect((await m.rows()).map((d) => [d.slug, d.name])).toEqual([['ours', 'Ours'], ['shop-week', 'Our week']]);
  await m.setup({ ...DASHBOARDS, list: [], filters: [], unread: 'they could not be read: Jira answered 403' });
  expect([(await m.rows()).length, (await m.queries()).length]).toEqual([2, 2]);
  await m.setup({ ...DASHBOARDS, list: [], filters: [] });
  expect([(await m.rows()).map((d) => d.slug), await m.queries()]).toEqual([['ours'], []]);
});

test("a filter's saved query never holds back a workflow that drops its state, and is its owner's to change only after the cutover", async () => {
  const m = await shop();
  const named = (name: string) => m.setup({ ...DASHBOARDS, filters: [{ ...DASHBOARDS.filters[0]!, jql: `project = SHOP AND status = ${name}` }] }, [status('1', 'To Do', 'not-started'), status('2', name, 'in-progress'), ...DONE]);
  await named('QA');
  expect((await m.queries())[0]!.text).toContain('state: qa');
  expect((await named('Testing'))!.drawn).toEqual(['shop-jira/shop']);
  expect((await m.queries())[0]!.text).toContain('state: testing');
  const mine = () => writeSaved(m.t.ctx, m.ada.principal, 'shop-jira-under-way', 'kind: shop-jira/shop state: open');
  await expect(mine()).rejects.toThrow('follows a filter in its tracker until shop-jira cuts over');
  await setSister(m.t.ctx, m.ada.principal, m.mirror, null);
  await cutMirror(m.t.ctx, m.ada.principal, m.mirror);
  expect((await mine()).status).toBe('saved');
  expect((await m.rows()).map((d) => d.slug)).toEqual(['shop-week']);
});
