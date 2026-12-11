/** A goal kind's settings (VAN-3161): its checkpoints, as it lists them, or as its old review months read. */
import { describe, expect, test } from 'bun:test';
import { CHECK_IN, checkpointsOf, checkpointsText, goalSettings } from './goal-settings.ts';

describe('a goal kind names its checkpoints', () => {
  test('a kind with only the old review months reads as two checkpoints and a weekly check-in', () => {
    const cs = checkpointsOf({ reviews: { mid: 7 } });
    expect(cs.map((c) => [c.id, c.name, c.every ?? c.due])).toEqual([
      ['check-in', 'Weekly check-in', 'week'],
      ['mid-year', 'Mid-year review', { month: 7 }],
      ['year-end', 'Year-end review', { month: 12 }],
    ]);
    // The check-in asks one thing, the owner's confidence; each review a comment to draft and the percent.
    expect(cs[0]).toBe(CHECK_IN);
    expect(cs[0]!.goal).toEqual([{ id: 'confidence', name: 'Confidence', reads: 'confidence' }]);
    expect(cs[1]!.goal).toEqual([{ id: 'comment', name: 'Comment', drafted: true }, { id: 'percent', name: 'Percent complete', reads: 'percent' }]);
    expect(checkpointsText(cs)).toBe('weekly check-in every week, mid-year review in July, year-end review in December');
    expect(checkpointsOf(undefined).map((c) => c.due?.month)).toEqual([undefined, 6, 12]);
  });

  test("a kind's own list takes their place: when each is due, each goal's fields, the person's fields, and the system they go to", () => {
    const s = goalSettings({
      goals: {
        reviews: { mid: 7 },
        checkpoints: [
          { id: 'set', name: 'Goal setting', due: { month: 1, day: 31 }, system: 'the review system', goal: [{ id: 'title', name: 'Goal', reads: 'title' }] },
          { id: 'close', name: 'Year-end close', due: { month: 12 }, system: 'the review system', goal: [{ id: 'status', name: 'Status', reads: 'percent', map: [{ from: 100, says: 'Completed' }, { from: 0, says: 'In Progress' }] }, { id: 'comment', name: 'Comment', drafted: true, ask: 'What you did, and what it changed.', max: 2000 }], person: [{ id: 'overall', name: 'Overall rating', reads: 'percent' }, { id: 'story', name: 'Narrative', drafted: true }] },
        ],
      },
    });
    expect(s.checkpoints.map((c) => [c.id, c.system, c.goal.length, c.person.length])).toEqual([['set', 'the review system', 1, 0], ['close', 'the review system', 2, 2]]);
    expect(checkpointsText(s.checkpoints)).toBe('goal setting on January 31, year-end close in December');
  });
});
