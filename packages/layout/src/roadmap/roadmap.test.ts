import { expect, test } from 'bun:test';
import { ROADMAP_FIXTURE as DATA } from './fixture.ts';
import { layoutRoadmap } from './index.ts';
import { outcomeLanes } from './outcomes.ts';
import { roadmapWindow } from './timeline.ts';
import type { Mark } from './types.ts';

const of = <T extends Mark['t']>(marks: readonly Mark[], t: T): Extract<Mark, { t: T }>[] => marks.filter((m): m is Extract<Mark, { t: T }> => m.t === t);

const l = layoutRoadmap(DATA, { look: 'timeline' });
const spans = of(l.marks, 'span');
const span = (k: string): Extract<Mark, { t: 'span' }> => spans.find((s) => s.key === k)!;

test('a roadmap lane holds its own open and recent parts, plans what has not started, and its bars never meet', () => {
  // a lane holds its own parts: finished lately, under way, and not started; a dropped part and old finished ones leave
  {
    const lane = (k: string): string[] => {
      const o = of(l.marks, 'outcome').find((x) => x.key === k)!;
      return spans.filter((s) => s.y > o.y && s.y < o.y + o.h).map((s) => s.key);
    };
    expect(lane('CMT-40').sort()).toEqual(['CMT-23', 'CMT-24', 'CMT-6', 'CMT-9']);
    expect(lane('CMT-41').sort()).toEqual(['CMT-10', 'CMT-11', 'CMT-14', 'CMT-16', 'CMT-20', 'CMT-26']);
    expect(of(l.marks, 'note').some((n) => n.label.text.startsWith('3 more finished before'))).toBe(true);
  }
  // work not started is planned, and what waits on open work says so
  {
    expect(span('CMT-24').kind).toBe('planned');
    expect(span('CMT-24').blocked).toBe(true);
    expect(span('CMT-9').blocked).toBe(false);
    expect(span('CMT-6').kind).toBe('done');
  }
  // bars on one row never meet, names included
  {
    for (const lane of outcomeLanes(DATA, roadmapWindow(DATA).start, 10)) {
      const rows = new Map<number, typeof lane.bars>();
      for (const b of lane.bars) rows.set(b.track, [...(rows.get(b.track) ?? []), b]);
      for (const row of rows.values()) for (let k = 1; k < row.length; k++) expect(row[k]!.span.start).toBeGreaterThanOrEqual(row[k - 1]!.span.end);
    }
  }
});

