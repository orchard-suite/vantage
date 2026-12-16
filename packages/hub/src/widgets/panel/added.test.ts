/**
 * A panel that adds rows up reads Orrery's own totals over every row (VAN-5072).
 */
import { expect, test } from 'bun:test';
import { addedFrame, addUpOf } from './added.ts';
import { shapeFrame } from './shape.ts';
import type { PanelView } from './spec.ts';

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
});
