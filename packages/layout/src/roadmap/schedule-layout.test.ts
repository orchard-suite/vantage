/** The Schedule and Ranked as an export draws them (VAN-3166). */
import { describe, expect, test } from 'bun:test';
import { layoutRoadmap } from './index.ts';
import { ROADMAP_FIXTURE } from './fixture.ts';
import { SCHEDULE_FIXTURE } from './schedule-fixture.ts';
import type { Mark } from './types.ts';

const words = (marks: readonly Mark[]): string[] => marks.flatMap((m) => (m.t === 'note' ? [m.label.text] : m.t === 'card' ? [...m.lines.map((l) => l.text), m.id.text] : m.t === 'span' ? [m.label.text] : []));

describe('the schedule as a picture', () => {
  test('each slot is a lane, its cards in order from now as wide as their likely time, then the tray and the folded program', () => {
    const l = layoutRoadmap(ROADMAP_FIXTURE, { look: 'schedule', schedule: SCHEDULE_FIXTURE });
    expect(l.look).toBe('schedule');
    const cards = l.marks.filter((m) => m.t === 'card');
    expect(cards.map((c) => c.t === 'card' && c.key)).toEqual(['SW-12', 'SW-13', 'SW-14']);
    const [a, b] = cards as Extract<Mark, { t: 'card' }>[];
    expect(b!.x).toBeGreaterThan(a!.x + a!.w);
    expect(b!.w).toBe(120 * 3 - 8);
    const said = words(l.marks).join('\n');
    expect(said).toContain('one chain until the audit lifts');
    expect(said).toContain('Ready to hand out: SW-50');
    expect(said).toContain('Payments · 3 open · nobody building');
    expect(said).toContain('waits on SW-12 · frees 1');
  });

  test('no hour line runs through a lane, so none crosses a word', () => {
    const l = layoutRoadmap(ROADMAP_FIXTURE, { look: 'schedule', schedule: SCHEDULE_FIXTURE });
    const lanes = l.marks.filter((m): m is Extract<Mark, { t: 'outcome' }> => m.t === 'outcome');
    for (const t of l.marks.filter((m): m is Extract<Mark, { t: 'tick' }> => m.t === 'tick')) for (const lane of lanes) expect(t.y2 <= lane.y || t.y1 >= lane.y + lane.h).toBe(true);
  });

  test('Ranked lists the order with its rails; with no schedule read, the look draws the timeline', () => {
    const r = layoutRoadmap(ROADMAP_FIXTURE, { look: 'ranked', schedule: SCHEDULE_FIXTURE });
    expect(r.marks.filter((m) => m.t === 'span')).toHaveLength(5);
    expect(r.marks.filter((m) => m.t === 'wait').map((m) => m.t === 'wait' && [m.from, m.to, m.late])).toEqual([
      ['SW-12', 'SW-13', false],
      ['SW-13', 'SW-14', false],
      ['SW-51', 'SW-52', false],
    ]);
    expect(layoutRoadmap(ROADMAP_FIXTURE, { look: 'schedule' }).look).toBe('timeline');
  });
});
