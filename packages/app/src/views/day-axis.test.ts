/** Your day's elastic axis: hours earn their room, quiet past hours fold, the hours outside work fold into caps. */
import { describe, expect, test } from 'bun:test';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { axisOf, columnsOf, dodge, rowsByPixels, workOf } from './day-axis.ts';

const W = { full: 160, future: 120, fold: 24, cap: 90 };

describe("Your day's axis", () => {
  test('the working day is the working hours, widened to the hour of what the person did and of now', () => {
    expect(workOf([], undefined)).toEqual({ from: 480, to: 1080 });
    expect(workOf([7 * 60 + 40, 19 * 60 + 5], undefined)).toEqual({ from: 420, to: 1200 });
    expect(workOf([], 21 * 60 + 30)).toEqual({ from: 480, to: 1320 });
  });

  test('today, a past hour that held nothing folds, the hour of now is wide, and the hours to come are narrower', () => {
    const a = axisOf({ points: [9 * 60 + 10], spans: [], own: [], now: 11 * 60 + 20, widths: W });
    const kinds = a.segs.map((s) => [s.from / 60, s.kind]);
    expect(kinds.slice(0, 5)).toEqual([[0, 'cap'], [8, 'fold'], [9, 'full'], [10, 'fold'], [11, 'full']]);
    expect(kinds.slice(5, 7)).toEqual([[12, 'future'], [13, 'future']]);
    expect(kinds.at(-1)).toEqual([18, 'cap']);
    expect(a.width).toBe(90 + 24 + 160 + 24 + 160 + 6 * 120 + 90);
    // A minute sits in its own stretch, in proportion.
    expect(a.x(9 * 60 + 30)).toBe(90 + 24 + 80);
    expect(a.x(0)).toBe(0);
    expect(a.x(1440)).toBe(a.width);
  });

  test('a meeting that runs across an hour makes every hour it touches wide, and a past day has nothing to come', () => {
    const a = axisOf({ points: [], spans: [[9 * 60 + 30, 11 * 60 + 15]], own: [], widths: W });
    expect(a.segs.filter((s) => s.kind === 'full').map((s) => s.from / 60)).toEqual([9, 10, 11]);
    expect(a.segs.some((s) => s.kind === 'future')).toBe(false);
  });

  test('an opened cap gives its hours back, each folding or widening as any other', () => {
    const a = axisOf({ points: [3 * 60], spans: [], own: [], widths: W, open: { before: true } });
    expect(a.segs.slice(0, 4).map((s) => [s.from / 60, s.kind])).toEqual([[0, 'fold'], [1, 'fold'], [2, 'fold'], [3, 'full']]);
    expect(a.segs.filter((s) => s.kind === 'cap').map((s) => s.side)).toEqual(['after']);
  });
});

describe("Your day's marks", () => {
  test('spans take the first row free by their drawn width', () => {
    expect(rowsByPixels([{ l: 0, r: 150 }, { l: 100, r: 200 }, { l: 160, r: 260 }])).toEqual({ rows: [0, 1, 0], count: 2 });
  });

  test('pins step aside so none covers the last', () => {
    expect(dodge([10, 12, 40, 100], 24)).toEqual([10, 34, 58, 100]);
    // A run that would pass now is drawn back to end at now.
    expect(dodge([90, 92, 95], 24, 100)).toEqual([52, 76, 100]);
    expect(dodge([10, 12], 24, 100)).toEqual([10, 34]);
  });

  test('mail stacks in columns, each mark numbered from the line', () => {
    const m = (id: string): Activity => ({ id, kind: 'mail-in', at: '2026-12-11T15:00:00Z', title: id, who: [] });
    const { marks, columns } = columnsOf([{ a: m('a'), x: 100 }, { a: m('b'), x: 105 }, { a: m('c'), x: 140 }], 18);
    expect(marks.map((s) => [s.a.id, s.n, s.col])).toEqual([['a', 0, 6], ['b', 1, 6], ['c', 0, 8]]);
    expect(columns.get(6)!.map((a) => a.id)).toEqual(['a', 'b']);
  });
});
