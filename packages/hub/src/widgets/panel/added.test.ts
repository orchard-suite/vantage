/**
 * A panel that adds rows up reads Orrery's own totals over every row, and a
 * list asks Orrery in the words its query takes (VAN-5072).
 */
import { expect, test } from 'bun:test';
import { addedFrame, addUpOf } from './added.ts';
import { CHART_SERIES } from '../../../../render/src/tokens.ts';
import { meansOf } from './meanings.ts';
import { listQuery, type Reader } from './orrery.ts';
import { shapeFrame } from './shape.ts';
import { ViewSchema, type PanelView } from './spec.ts';

const O = { range: '90d' as const, zone: 'UTC', now: Date.parse('2026-03-01T00:00:00Z') };
const dated = (c: string): boolean => c === 'deployed_at';

test('a count and a chart of names show what Orrery added up over every row, never the count of the rows a panel holds', () => {
  const count: PanelView = { show: 'stat', x: 'deployed_at', total: 'count' };
  const one = addUpOf(count, dated)!;
  expect(one).toEqual({ group: [], totals: {} });
  const n = addedFrame({ columns: [], rows: [], kept: 5512 }, one, count);
  expect(shapeFrame(n.frame, n.view, O).stat?.value).toBe(5512);

  const bars: PanelView = { show: 'stacked-bars', x: 'severity', split: 'priority', total: 'count' };
  const grouped = addUpOf(bars, dated)!;
  expect(grouped).toEqual({ group: ['severity', 'priority'], totals: {} });
  const answer = {
    columns: [{ id: 'severity', title: 'Severity' }, { id: 'priority', title: 'Priority' }],
    rows: [],
    kept: 1563,
    groups: [
      { column: 'severity', value: 'high', count: 900, groups: [{ column: 'priority', value: 'now', count: 250 }, { column: 'priority', value: 'normal', count: 650 }] },
      { column: 'severity', value: 'low', count: 663, groups: [{ column: 'priority', value: 'normal', count: 663 }] },
    ],
  };
  const g = addedFrame(answer, grouped, bars);
  const chart = shapeFrame(g.frame, g.view, O).chart!;
  expect(chart.labels).toEqual(['high', 'low']);
  expect(chart.series.map((s) => [s.name, s.values])).toEqual([
    ['normal', [650, 663]],
    ['now', [250, null]],
  ]);

  // A sum is Orrery's total too; a chart along a date still reads rows.
  const spend: PanelView = { show: 'stat', x: 'deployed_at', y: 'cost', total: 'sum' };
  const s = addedFrame({ columns: [{ id: 'cost', title: 'Cost' }], rows: [], kept: 418, totals: { cost: 155.41 } }, addUpOf(spend, dated)!, spend);
  expect(shapeFrame(s.frame, s.view, O).stat?.value).toBe(155.41);
  expect(addUpOf({ show: 'bars', x: 'deployed_at', total: 'count' }, dated)).toBeUndefined();

  // Days along time are the reader's days: a month that starts at midnight UTC is still its own month west of UTC, and an evening deploy is that evening's day.
  const central = { ...O, zone: 'America/Chicago' };
  const days = { columns: [{ id: 'deployed_at', title: 'Deployed', kind: 'datetime' }], rows: ['2026-01-01T00:00:00Z', '2026-02-15T03:00:00Z'].map((at, i) => ({ key: `d${i}`, values: [at] })), kept: 2 };
  const byDay = shapeFrame(days, { show: 'bars', x: 'deployed_at', total: 'count' }, central).chart!;
  expect(byDay.labels.filter((_, i) => byDay.series[0]!.values[i])).toEqual(['Jan 1', 'Feb 14']);

  // A column the view names reads by that name, in place of a title its blueprint never gave it.
  const split = { columns: [{ id: 'month', title: 'month', kind: 'datetime' }, { id: 'ai_cents', title: 'ai_cents', kind: 'number' }], rows: [{ key: 'm', values: ['2026-01-01T00:00:00Z', 5] }], kept: 1 };
  expect(shapeFrame(split, { show: 'bars', x: 'month', y: 'ai_cents', total: 'sum', names: { ai_cents: 'AI' } }, central).chart?.series.map((s) => s.name)).toEqual(['AI']);

  // A value the view gives words reads by them, a yes or no and an empty value as much as a word.
  const failed = { columns: [{ id: 'failed', title: 'failed', kind: 'boolean' }], rows: [true, false, null].map((x, i) => ({ key: `${i}`, values: [x] })), kept: 3 };
  expect(shapeFrame(failed, { show: 'stat', total: 'count', names: { rows: 'deploys' } }, central).stat?.caption).toBe('deploys');
  expect(shapeFrame(failed, { show: 'donut', x: 'failed', total: 'count', values: { Yes: 'Failed change', No: 'Healthy', None: 'Unknown' } }, central).chart?.labels).toEqual(['Failed change', 'Healthy', 'Unknown']);

  // Money Orrery keeps in cents draws in dollars, with its symbol.
  const byResource: PanelView = { show: 'hbars', x: 'title', y: 'cost', total: 'sum' };
  const cents = { columns: [{ id: 'title', title: 'Title' }, { id: 'cost', title: 'Cost', format: { kind: 'currency', currency: 'USD', minor: true } }], rows: [], kept: 2, groups: [{ column: 'title', value: 'gateway', count: 1, totals: { cost: 791089 } }] };
  const m = addedFrame(cents, addUpOf(byResource, dated)!, byResource);
  expect(shapeFrame(m.frame, m.view, O).chart).toMatchObject({ prefix: '$', series: [{ values: [7910.89] }] });
});

test('a list asks Orrery in its own words: every condition value as text, and every column it sorts or draws by read', async () => {
  const asked: Record<string, unknown>[] = [];
  const r: Reader = {
    setting: { url: 'https://catalog.example.com', token: 'catalog-ask' },
    page: () => undefined,
    call: async (_method, path, body) => {
      if (path.startsWith('/v1/blueprints/')) return { id: 'incident', title: 'Incident', fields: { severity: { type: 'enum' }, status: { type: 'enum' }, started_at: { type: 'datetime' }, hours: { type: 'number' } } };
      asked.push(body as Record<string, unknown>);
      return { columns: ['title', 'severity', 'hours', 'started_at'].map((id) => ({ id, title: id })), rows: [{ key: 'i1', values: ['Printer jam', 'high', 2, '2026-02-01T00:00:00Z'] }], kept: 1 };
    },
  };
  const got = await listQuery(r, { blueprints: ['incident'], where: [{ field: 'status', op: 'in', value: ['open', 'acknowledged'] }, { field: 'hours', op: 'gt', value: 0 }], sort: [{ field: 'started_at', desc: true }], fields: ['severity'] }, 6, undefined, { show: 'table', y: 'hours' });
  expect(asked[0]).toMatchObject({
    sources: [{ clauses: [{ field: 'status', op: 'in', value: '["open","acknowledged"]' }, { field: 'hours', op: 'gt', value: '0' }] }],
    columns: ['title', 'severity', 'hours', 'started_at'],
    view: { sort: [{ column: 'started_at', desc: true }] },
  });
  // The column read only to sort by is not shown.
  expect('frame' in got && got.frame.columns.map((c) => c.id)).toEqual(['title', 'severity', 'hours']);

  // A chart along a date reads plain rows, which name no format: money still reads in whole dollars, from the blueprint.
  const plain: Reader = {
    ...r,
    call: async (_method, path) =>
      path.startsWith('/v1/blueprints/')
        ? { id: 'spend', title: 'Spend', fields: { month: { type: 'datetime' }, cost_cents: { type: 'number', format: { kind: 'currency', currency: 'USD', minor: true } } } }
        : { columns: ['month', 'cost_cents'].map((id) => ({ id, title: id })), rows: [{ values: ['2026-02-01T00:00:00Z', 791089] }] },
  };
  const view = { show: 'bars', x: 'month', y: 'cost_cents', total: 'sum' } as const;
  const spend = await listQuery(plain, { blueprints: ['spend'] }, 6, { field: 'month', range: '1y' }, view);
  const monthly = 'frame' in spend ? shapeFrame(spend.frame, view, O).chart : undefined;
  expect(monthly?.prefix).toBe('$');
  expect(monthly?.series[0]!.values.filter((v) => v !== null)).toEqual([7910.89]);
  // The range cut it, so its head says which range; a list counted whole says none.
  expect(spend.ranged).toBe(true);
  expect(got.ranged).toBeUndefined();
});

test("a panel's own columns say its caption, its change, its light, and its target, and a column it lacks is refused by name", async () => {
  // A saved query's one row: the number, what it means, its change, and where it stands.
  const kpi = { columns: [{ id: 'spend', title: 'Spend', kind: 'number' }, { id: 'note', title: 'Note' }, { id: 'change', title: 'Change' }, { id: 'pace', title: 'Pace' }], rows: [{ key: 'r', values: [4200, 'Behind plan by 8%', '-12%', 'Behind'] }], kept: 1 };
  const words: PanelView = { show: 'stat', caption: 'note', delta: 'change', light: 'pace', tones: { Behind: 'bad', 'On plan': 'good' } };
  expect(shapeFrame(kpi, words, O).stat).toMatchObject({ value: 4200, line: 'Behind plan by 8%', delta: '▼ 12%', light: 'off', lightWord: 'Behind' });
  // A headline shows none of the words' columns as numbers of its own, and says them of its first.
  const head = shapeFrame({ ...kpi, columns: kpi.columns.map((c) => (c.id === 'change' ? { ...c, kind: 'number' } : c)), rows: [{ key: 'r', values: [4200, 'Behind plan by 8%', 3, 'On plan'] }] }, { ...words, show: 'headline' }, O).headline!;
  expect(head.map((s) => s.caption)).toEqual(['Spend']);
  expect(head[0]).toMatchObject({ delta: '▲ 3', light: 'ok', lightWord: 'On plan' });
  // An arrow it already has stays; a value no tone names lights nothing.
  expect(shapeFrame({ ...kpi, rows: [{ key: 'r', values: [1, '', '▲ 2 pts', 'Unknown'] }] }, words, O).stat).toMatchObject({ delta: '▲ 2 pts' });
  expect(shapeFrame({ ...kpi, rows: [{ key: 'r', values: [1, '', '', 'Unknown'] }] }, words, O).stat?.light).toBeUndefined();

  // A budget Orrery judges the number by wins over the panel's own light.
  const judged = { columns: [...kpi.columns, { id: 'spend_light', title: 'Spend light', kind: 'light', lights: 'spend' }], rows: [{ key: 'r', values: [4200, '', '', 'Behind', 'on_track'] }], kept: 1 };
  expect(shapeFrame(judged, words, O).stat).toMatchObject({ light: 'ok' });
  expect(shapeFrame(judged, words, O).stat?.lightWord).toBeUndefined();

  // On rows the caption is a line under them, never a column, and the light column's cells wear their tones.
  const rows = shapeFrame({ ...kpi, rows: [kpi.rows[0]!, { key: 's', values: [10, 'ignored', '', 'On plan'] }] }, { show: 'table', caption: 'note', light: 'pace', tones: { Behind: 'bad', 'On plan': 'good' } }, O);
  expect(rows.caption).toBe('Behind plan by 8%');
  expect(rows.frame?.columns.map((c) => c.id)).toEqual(['spend', 'change', 'pace']);
  expect(rows.frame?.columns[2]?.tones).toEqual({ Behind: 'off', 'On plan': 'ok' });

  // A target is a dashed line at each x, named by its heading, never a series; a stacked chart's colors hold by series.
  const days = { columns: [{ id: 'day', title: 'Day' }, { id: 'team', title: 'Team' }, { id: 'done', title: 'Done', kind: 'number' }, { id: 'goal', title: 'Goal', kind: 'number' }], rows: [['Mon', 'web', 3, 10], ['Mon', 'api', 4, 10], ['Tue', 'web', 6, 12]].map((values, i) => ({ key: `${i}`, values })), kept: 3 };
  const bars = shapeFrame(days, { show: 'stacked-bars', x: 'day', split: 'team', target: 'goal', colors: { web: '#2f7d4f', api: 'bad' } }, O).chart!;
  expect(bars.series.map((s) => [s.name, s.paint])).toEqual([['web', '#2f7d4f'], ['api', 'var(--health-off)']]);
  expect(bars.limits).toMatchObject([{ name: 'Goal', values: [10, 12] }]);
  expect(shapeFrame(days, { show: 'line', x: 'day', target: 'goal' }, O).chart?.series.map((s) => s.name)).toEqual(['Done']);

  // A column the result lacks is refused, naming the columns it has.
  expect(() => shapeFrame(kpi, { show: 'stat', caption: 'notes' }, O)).toThrow('caption: the panel\'s result has no column "notes"; it has spend, note, change, pace');
  expect(() => shapeFrame(days, { show: 'bars', x: 'day', target: 'plan' }, O)).toThrow('no column "plan"');
  // A word read from a row is refused where Orrery adds every row up, unless the rows group by it.
  await expect(listQuery({ setting: { url: 'https://catalog.example.com', token: 't' }, page: () => undefined, call: async () => ({ id: 'x', title: 'X', fields: {} }) }, { blueprints: ['x'] }, 6, undefined, { show: 'stat', y: 'cost', total: 'sum', caption: 'note' })).rejects.toThrow('caption: note is read from a row, and this panel adds its rows up');
  // Orrery adds the target up as its most in each group, and it is no series.
  const target = addUpOf({ show: 'bars', x: 'team', y: 'done', target: 'goal' }, dated)!;
  expect(target).toEqual({ group: ['team'], totals: { done: 'sum' }, target: 'goal' });
  const g = addedFrame({ columns: [], rows: [], kept: 2, groups: [{ value: 'web', count: 2, totals: { done: 9, goal: 12 } }] }, target, { show: 'bars', x: 'team', y: 'done', target: 'goal' });
  expect(shapeFrame(g.frame, g.view, O).chart).toMatchObject({ series: [{ name: 'done', values: [9] }], limits: [{ name: 'goal', values: [12] }] });

  // A word a view cannot draw, and a light with no tones, are refused as the panel is written.
  const refused = (v: unknown): string => ViewSchema.safeParse(v).error?.issues.map((i) => i.message).join('; ') ?? '';
  expect(refused({ show: 'pie', target: 'goal' })).toBe('target draws on bars, stacked-bars, line, area, meters, not on pie');
  expect(refused({ show: 'table', colors: { web: 'bad' } })).toContain('colors draws on');
  expect(refused({ show: 'stacked-bars', colors: { web: 'green' } })).toContain('a color is a hex color');
  expect(refused({ show: 'stat', light: 'pace' })).toContain('light reads its column by tones');
  expect(refused({ show: 'table', delta: 'change' })).toBe('delta draws on stat, gauge, headline, not on table');
});

test('a value is colored by what it means, and the first that says so wins: the view, then its field, then its word, and never a yes or a team on its own', () => {
  const ask = (rows: readonly (readonly [unknown, number])[], view: unknown, colors?: Record<string, string>) => shapeFrame({ columns: [{ id: 'v', title: 'Value', ...meansOf(colors) }, { id: 'n', title: 'Deploys', kind: 'number' }], rows: rows.map((values, i) => ({ key: `${i}`, values })), kept: rows.length }, ViewSchema.parse(view), O);
  const lights = (rows: readonly (readonly [unknown, number])[], view: object, colors?: Record<string, string>) => {
    const { chart } = ask(rows, { show: 'donut', x: 'v', y: 'n', ...view }, colors);
    return chart!.labels.map((l, i) => `${l} ${chart!.means?.[i]?.light ?? 'none'}`);
  };
  const failed = [[false, 90], [true, 13]] as const;
  expect(lights(failed, {})).toEqual(['No none', 'Yes none']);
  expect(lights(failed, {}, { true: 'red', false: 'green' })).toEqual(['No ok', 'Yes off']);
  expect(lights(failed, { colors: { Yes: 'warn' } }, { true: 'red', false: 'green' })).toEqual(['No ok', 'Yes look']);
  // A value the view renamed keeps what its field, or its own word, said of it.
  expect(lights(failed, { values: { Yes: 'Rolled back' } }, { true: 'red' })).toEqual(['No none', 'Rolled back off']);
  expect(lights([['succeeded', 9], ['FAILED', 2], ['web', 1]], {})).toEqual(['succeeded ok', 'FAILED off', 'web none']);
  // A field that also uses a color with no judgment in it tells its values apart: its red is a color, never a fault.
  expect(meansOf({ web: 'blue', stores: 'red' }).means).toEqual({ web: { paint: 'var(--path-blue)' }, stores: { paint: 'var(--path-red)' } });
  expect(Object.values(meansOf({ high: 'red', medium: 'orange', low: 'yellow', none: 'green' }).means!).map((m) => m.light)).toEqual(['off', 'look', 'look', 'ok']);
  // Two bad values are two shades of one color, and bars of one series wear what their own label means.
  const two = ask([['failed', 9], ['errored', 2]], { show: 'donut', x: 'v', y: 'n' }).chart!.means!;
  expect(two[0]!.light).toBe(two[1]!.light);
  expect(two[0]!.paint).not.toBe(two[1]!.paint);
  expect(ask([['failed', 9], ['web', 2]], { show: 'hbars', x: 'v', y: 'n' }).chart!.means!.map((m) => m?.light)).toEqual(['off', undefined]);
  expect(ask([['failed', 9], ['web', 2]], { show: 'share', x: 'v', y: 'n' }).share!.parts.map((p) => p.light)).toEqual(['off', undefined]);
  expect(ask([['success', 9], ['failed', 2]], { show: 'stacked-bars', split: 'v', y: 'n' }).chart!.series.map((s) => s.light)).toEqual(['ok', 'off']);
  // A color with no meaning is never one that has one.
  expect(CHART_SERIES.filter((c) => ['emerald', 'lime', 'amber', 'orange', 'red'].includes(c))).toEqual([]);
});

test('a chart along time spans every day of the range it says it shows, empty where nothing fell but a count, and a trend point, dated at the end of the day it holds, draws on that day', () => {
  const at = { range: '7d' as const, zone: 'America/Chicago', now: Date.parse('2026-03-01T18:00:00Z') };
  const rows = [
    { key: 'a', values: ['2026-02-25T15:00:00Z', 2] },
    { key: 'b', values: ['2026-02-27T15:00:00Z', null] },
  ];
  const f = { columns: [{ id: 'at', title: 'At', kind: 'datetime' }, { id: 'cost', title: 'Cost', kind: 'number' }], rows, kept: 2 };
  const chart = shapeFrame(f, ViewSchema.parse({ show: 'bars', x: 'at', y: 'cost', total: 'sum' }), at).chart!;
  expect(chart.labels).toEqual(['Feb 22', 'Feb 23', 'Feb 24', 'Feb 25', 'Feb 26', 'Feb 27', 'Feb 28', 'Mar 1']);
  expect(chart.series[0]!.values).toEqual([null, null, null, 2, null, null, null, null]);
  const dates = { columns: [f.columns[0]!], rows: rows.map((r) => ({ key: r.key, values: [r.values[0]] })), kept: 2 };
  const counted = shapeFrame(dates, ViewSchema.parse({ show: 'bars', x: 'at', total: 'count' }), at).chart!;
  expect(counted.series[0]!.values).toEqual([0, 0, 0, 1, 0, 1, 0, 0]);
  const trend = { columns: [{ id: 'title', title: 'Title' }, { id: 'calls', title: 'Calls', kind: 'trend' }], rows: [{ key: 'api', values: ['Orders', { points: [{ at: '2026-03-01T00:00:00.000Z', value: 5 }, { at: '2026-03-02T00:00:00.000Z', value: 7 }] }] }], kept: 1 };
  const drawn = shapeFrame(trend, ViewSchema.parse({ show: 'line', y: 'calls' }), at).chart!;
  expect(drawn.labels.slice(-2)).toEqual(['Feb 28', 'Mar 1']);
  expect(drawn.series[0]!.values).toEqual([null, null, null, null, null, null, 5, 7]);
  // A point dated as a day is that day's own count, never the day before.
  const daily = { ...trend, rows: [{ key: 'api', values: ['Orders', { points: [{ at: '2026-02-28', value: 5 }, { at: '2026-03-01', value: 7 }] }] }] };
  expect(shapeFrame(daily, ViewSchema.parse({ show: 'line', y: 'calls' }), at).chart!.series[0]!.values).toEqual([null, null, null, null, null, null, 5, 7]);
});
