import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { AnalyticsModel, AnTable } from '../../../hub/src/web/analytics-page.ts';
import type { SpaceHead } from '../../../hub/src/web/space-head.ts';
import { drawIn } from '../testing/frame.tsx';
import { AnalyticsView } from './analytics.tsx';

withDom();

const head: SpaceHead = { slug: 'harbor', name: 'Harbor', kind: 'team', author: true, visiting: false, pills: [], copies: [], scopes: [] };
const table = (title: string, machine: boolean, o: Partial<AnTable> = {}): AnTable => ({ title, machine, rows: [{ name: `${title} one`, ...(machine ? { machine: 'laptop-1' } : {}), runs: 2, shipped: 1, median: '3h', cameBack: 0, waited: 'none', commits: 4 }], all: 1, ...o });

const model: AnalyticsModel = {
  scope: 'Harbor, everyone, 1 workspace you may open',
  week: 'Nov 30, 2026',
  zooms: [
    { text: 'Harbor', href: '/w/harbor?tab=analytics&p=week%3A2026-11-30', on: true },
    { text: 'My workspaces', href: '/analytics/~?p=week%3A2026-11-30', on: false },
  ],
  whose: [
    { text: 'Everyone', href: '/w/harbor?tab=analytics&p=week%3A2026-11-30', on: true },
    { text: 'Mine', href: '/w/harbor?tab=analytics&p=mine%2Cweek%3A2026-11-30', on: false },
  ],
  earlier: '/w/harbor?tab=analytics&p=week%3A2026-11-23',
  later: '/w/harbor?tab=analytics&p=week%3A2026-12-07',
  tiles: [
    { n: '3', what: 'runs' },
    { n: '2', what: 'items shipped', change: { text: '+1 on the week before', up: true } },
  ],
  shipped: { names: ['Harbor', 'Other'], days: [{ label: 'Mon', title: 'Nov 30: 2 shipped', parts: [{ series: 1, pct: 50, title: 'Harbor: 1' }, { series: 2, pct: 50, title: 'Other: 1' }] }] },
  sizes: [{ kind: 'HBR Harbor work', sizes: [{ size: 'S', pct: 100, took: '3h', title: '1 shipped' }] }],
  tables: [table('Agent', true), table('Person', false, { note: 'Numbers by person show only your own.', all: 3, more: '/analytics/~?p=people' }), table('Area', false), table('Workspace', false)],
  load: { rows: [{ name: 'A User', open: 9, mirrored: 0, perWeek: 0.5, weeks: 'about 18 weeks', over: true }], all: 1 },
  orrery: ['vantage_runs', 'vantage_items'],
};

describe('Analytics', () => {
  test('a space tab wears the work head with Analytics pressed, then the week at its zoom', () => {
    const work = { title: 'Harbor work', words: 'How work flows, week of Nov 30, 2026', label: 'Views of the work', tabs: [{ label: 'List', href: '/w/harbor?tab=work&view=list' }, { label: 'Analytics', href: '/w/harbor?tab=analytics', current: true, sep: true }] };
    const { container } = drawIn(<AnalyticsView view={{ kind: 'analytics', head, work, analytics: model }} />);
    expect(container.querySelector('h1')?.textContent).toBe('Harbor work');
    expect(container.querySelector('.vtabs a[aria-current="page"]')?.textContent).toBe('Analytics');
    expect(container.querySelector('.vtabs .vtab.sep')?.textContent).toBe('Analytics');
    expect(container.querySelector('.seg[aria-label="Zoom"] a[aria-current="page"]')?.textContent).toBe('Harbor');
    expect(container.querySelector('.seg[aria-label="Whose"] a:last-child')?.getAttribute('href')).toBe('/w/harbor?tab=analytics&p=mine%2Cweek%3A2026-11-30');
    expect(container.querySelector('.runs-bar .when')?.textContent).toBe('Week of Nov 30, 2026');
    expect(container.querySelector('.an-tiles em.up')?.textContent).toBe('+1 on the week before');
  });

  test('stacks each day by workspace, lists sizes by kind, and keeps the legend flat', () => {
    const { container } = drawIn(<AnalyticsView view={{ kind: 'analytics', title: 'Analytics: your workspaces', analytics: model }} />);
    expect(container.querySelector('h1')?.textContent).toBe('Analytics: your workspaces');
    expect([...container.querySelectorAll('.an-cols i')].map((i) => (i as HTMLElement).style.height)).toEqual(['50%', '50%']);
    expect(container.querySelector('.an-legend')?.children).toHaveLength(2);
    expect(container.querySelector('.an-legend')?.textContent).toBe('HarborOther');
    expect(container.querySelector('.run-sec')?.textContent).toBe('HBR Harbor work');
  });

  test('a breakdown names an agent with its machine, a person table its note and the rest, and load marks who is over', () => {
    const { container } = drawIn(<AnalyticsView view={{ kind: 'analytics', analytics: model }} />);
    const boxes = [...container.querySelectorAll('.runs-box')];
    const agents = boxes.find((b) => b.querySelector('h2')?.textContent === 'By agent')!;
    expect([...agents.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['Agent', 'Machine', 'Agent work', 'Shipped', 'Median', 'Came back', 'Waited']);
    const people = boxes.find((b) => b.querySelector('h2')?.textContent === 'By person')!;
    expect(people.querySelector('.runs-note')?.textContent).toBe('Numbers by person show only your own.');
    expect(people.querySelector('a[href="/analytics/~?p=people"]')?.textContent).toBe('All 3');
    expect(container.querySelector('tr.an-over td')?.textContent).toBe('A User');
    expect(container.querySelectorAll('code')).toHaveLength(2);
  });
});
