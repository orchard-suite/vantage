/** The whole plan on a timeline (VAN-3053): a parent's window, the tray, many milestones, and live wait lines, on the page and in the picture. */
import { describe, expect, test } from 'bun:test';
import { ROADMAP_FIXTURE as DATA } from './fixture.ts';
import { layoutRoadmap } from './index.ts';
import { dayNumber } from './common.ts';
import { outcomeLanes, spanOf } from './outcomes.ts';
import { milestonesOf, undatedOf, waitLines } from './plan.ts';
import { roadmapWindow } from './timeline.ts';
import type { Mark, RoadmapData } from './types.ts';

const of = <T extends Mark['t']>(marks: readonly Mark[], t: T): Extract<Mark, { t: T }>[] => marks.filter((m): m is Extract<Mark, { t: T }> => m.t === t);
const lanesOf = (d: RoadmapData) => outcomeLanes(d, roadmapWindow(d).start, 10);

describe('a parent behind its parts', () => {
  test("an outcome's own plan and its forecast band shade its lane", () => {
    const d: RoadmapData = { ...DATA, items: DATA.items.map((i) => (i.key === 'CMT-40' ? { ...i, planned: { start: '2026-02-02', end: '2026-03-18' } } : i)) };
    const early = lanesOf(d).find((l) => l.item?.key === 'CMT-40')!;
    expect(early.plan).toEqual({ from: dayNumber('2026-02-02'), to: dayNumber('2026-03-18') + 1 });
    expect(early.band).toEqual({ from: dayNumber('2026-03-16'), to: dayNumber('2026-03-20') + 1 });
    const mark = of(layoutRoadmap(d, { look: 'timeline' }).marks, 'outcome').find((o) => o.key === 'CMT-40')!;
    expect(mark.plan!.w).toBeGreaterThan(0);
    expect(mark.band!.w).toBeGreaterThan(0);
  });
});

describe('work with no date', () => {
  test('waits in the tray, not on today; a plan puts it on the timeline', () => {
    expect(undatedOf(DATA).map((i) => i.key)).toEqual(['CMT-15']);
    expect(lanesOf(DATA).flatMap((l) => l.bars.map((b) => b.item.key))).not.toContain('CMT-15');
    const dated = DATA.items.find((i) => i.key === 'CMT-12')!;
    expect(spanOf(dated, dayNumber(DATA.today))).toEqual({ start: dayNumber('2026-03-23'), end: dayNumber('2026-03-27') + 1, kind: 'planned' });
  });

  test('the picture names it under the lanes', () => {
    const notes = of(layoutRoadmap(DATA, { look: 'timeline' }).marks, 'note').map((n) => n.label.text);
    expect(notes).toContain('1 not dated yet: CMT-15');
  });
});

describe('many milestones', () => {
  const second = { ...DATA.milestone!, key: 'CMT-31', title: 'Demo day', date: '2026-03-20', atRisk: false };
  const d: RoadmapData = { ...DATA, milestones: [second, DATA.milestone!] };

  test('each draws its line, red when its path lands after it', () => {
    expect(milestonesOf(d).map((m) => m.key)).toEqual(['CMT-31', 'CMT-30']);
    const marks = of(layoutRoadmap(d, { look: 'timeline' }).marks, 'milestone');
    expect(marks.map((m) => [m.label.text.split(',')[0], m.atRisk])).toEqual([['Demo day', false], ['Playable start to finish', true]]);
    expect(marks[1]!.y).toBeGreaterThan(marks[0]!.y);
  });

  test('one named alone still draws', () => {
    expect(milestonesOf(DATA).map((m) => m.key)).toEqual(['CMT-30']);
  });
});

describe('wait lines', () => {
  // Oil fields planned to start before the wells it waits on are likely done.
  const SOON: RoadmapData = { ...DATA, items: DATA.items.map((i) => (i.key === 'CMT-24' ? { ...i, planned: { start: '2026-03-11', end: '2026-03-18' } } : i)) };

  test('join the end of the work waited on to the start of the work that waits', () => {
    const lines = waitLines(lanesOf(DATA)).map((l) => `${l.from.item.key}>${l.to.item.key}`);
    expect(lines).toContain('CMT-9>CMT-26');
    expect(lines).toContain('CMT-23>CMT-24');
  });

  test('turn late when the forecast of the work waited on passes the planned start', () => {
    expect(waitLines(lanesOf(DATA)).find((l) => l.to.item.key === 'CMT-24')!.late).toBe(false);
    expect(waitLines(lanesOf(SOON)).find((l) => l.to.item.key === 'CMT-24')!.late).toBe(true);
  });

  test('draw in the picture under the bars', () => {
    const waits = of(layoutRoadmap(SOON, { look: 'timeline' }).marks, 'wait');
    const w = waits.find((x) => x.to === 'CMT-24')!;
    expect(w.late).toBe(true);
    expect(w.x2).toBeGreaterThanOrEqual(w.x1 - 200);
  });
});
