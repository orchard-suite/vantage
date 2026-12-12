/** A checkpoint's arithmetic (VAN-3161): its rounds and due days, a computed field in the estate's own words, a person's overall percent, and the fold of a goal's checkpoint events. */
import { describe, expect, test } from 'bun:test';
import { computed, dueOf, isOccurrence, keptOf, mondayOf, occurrenceOf, overallPercent, type GoalFacts } from './goal-checkpoint.ts';

const GOAL: GoalFacts = { percent: 64.6, value: 25, target: 20, unit: 'k USD', state: 'active', confidence: 'medium', title: 'Sign vendors', weight: 40, category: 'Growth' };

describe('a round of a checkpoint', () => {
  test('a yearly one is its year, due on its month and day; a weekly one is its Monday, due that Friday', () => {
    expect(mondayOf('2027-03-03')).toBe('2027-03-01');
    expect(mondayOf('2027-03-07')).toBe('2027-03-01');
    expect(occurrenceOf({ every: 'week' }, 2027, '2027-03-03')).toBe('2027-03-01');
    expect(occurrenceOf({}, 2027, '2027-03-03')).toBe('2027');
    expect(dueOf({ every: 'week' }, '2027-03-01')).toBe('2027-03-05');
    expect(dueOf({ due: { month: 6 } }, '2027')).toBe('2027-06-30');
    expect(dueOf({ due: { month: 2, day: 31 } }, '2027')).toBe('2027-02-28');
    expect(dueOf({ due: { month: 1, day: 15 } }, '2027')).toBe('2027-01-15');
    expect([isOccurrence({}, '2027'), isOccurrence({}, '2027-03-01'), isOccurrence({ every: 'week' }, '2027-03-01'), isOccurrence({ every: 'week' }, '2027-03-03')]).toEqual([true, false, true, false]);
  });
});

describe('a computed field', () => {
  test("reads a goal's percent, value, state, or confidence, mapped to the estate's own words", () => {
    const status = { reads: 'percent', map: [{ from: 100, says: 'Completed' }, { from: 0, says: 'In Progress' }] } as const;
    expect(computed(status, { ...GOAL, percent: 100 })).toBe('Completed');
    expect(computed(status, GOAL)).toBe('In Progress');
    expect(computed(status, { ...GOAL, percent: 0 })).toBe('In Progress');
    // A scale is a map too; with no map, the fact reads as it stands.
    expect(computed({ reads: 'percent', map: [{ from: 0, says: '1' }, { from: 50, says: '2' }, { from: 90, says: '3' }] }, GOAL)).toBe('2');
    expect(computed({ reads: 'percent' }, GOAL)).toBe('65%');
    expect(computed({ reads: 'value' }, GOAL)).toBe('25 k USD');
    expect(computed({ reads: 'target' }, GOAL)).toBe('20 k USD');
    expect(computed({ reads: 'weight' }, GOAL)).toBe('40');
    expect(computed({ reads: 'state', map: [{ is: 'achieved', says: 'Completed' }, { is: 'Active', says: 'On track' }] }, GOAL)).toBe('On track');
    expect(computed({ reads: 'state', map: [{ is: 'achieved', says: 'Completed' }] }, GOAL)).toBe('active');
    expect(computed({ reads: 'confidence' }, GOAL)).toBe('medium');
    expect(computed({ reads: 'confidence', map: [{ is: 'medium', says: 'Amber' }] }, GOAL)).toBe('Amber');
    expect([computed({ reads: 'title' }, GOAL), computed({ reads: 'category' }, GOAL)]).toEqual(['Sign vendors', 'Growth']);
    // A goal with no such fact says nothing, and a drafted field is never computed.
    expect(computed({ reads: 'confidence' }, { state: 'draft', title: 'New' })).toBeUndefined();
    expect(computed({}, GOAL)).toBeUndefined();
  });

  test("a person's overall percent is their goals' percents by review weight", () => {
    expect(overallPercent([{ percent: 100, weight: 25 }, { percent: 50, weight: 75 }])).toBe(62.5);
    expect(overallPercent([{ percent: 100 }, { percent: 50 }])).toBe(75);
    // A goal not measured yet counts for nothing, and a weighted goal leaves an unweighted one out.
    expect(overallPercent([{ percent: 80, weight: 50 }, { weight: 50 }, { percent: 10 }])).toBe(80);
    expect(overallPercent([{ weight: 50 }])).toBeUndefined();
  });
});

describe("a goal's checkpoint events", () => {
  test('fold to the newest words; a draft never takes the place of what the person wrote; sent says when, and whether it changed since', () => {
    const k = keptOf([
      { at: '2027-06-20T10:00:00.000Z', draft: true, fields: { comment: 'Drafted from the notes.', learned: 'Drafted too.' } },
      { at: '2027-06-21T10:00:00.000Z', fields: { comment: 'In my own words.' } },
      { at: '2027-06-22T10:00:00.000Z', draft: true, fields: { comment: 'A newer draft.', learned: 'A newer draft.' } },
    ]);
    expect(k).toEqual({ fields: { comment: { text: 'In my own words.', draft: false, at: '2027-06-21T10:00:00.000Z', position: 0 }, learned: { text: 'A newer draft.', draft: true, at: '2027-06-22T10:00:00.000Z', position: 0 } } });
    const sent = keptOf([{ at: '2027-06-28T10:00:00.000Z', fields: { comment: 'Sent.', percent: '65%' }, sent: true }]);
    expect(sent.sent).toEqual({ at: '2027-06-28T10:00:00.000Z', changed: false });
    expect(keptOf([{ at: '2027-06-28T10:00:00.000Z', fields: { comment: 'Sent.' }, sent: true }, { at: '2027-06-29T10:00:00.000Z', fields: { comment: 'One more line.' } }]).sent).toEqual({ at: '2027-06-28T10:00:00.000Z', changed: true });
    // A draft after it was sent changes nothing the person sent.
    expect(keptOf([{ at: '2027-06-28T10:00:00.000Z', fields: { comment: 'Sent.' }, sent: true }, { at: '2027-06-29T10:00:00.000Z', draft: true, fields: { comment: 'Later draft.' } }])).toEqual({ fields: { comment: { text: 'Sent.', draft: false, at: '2027-06-28T10:00:00.000Z', position: 0 } }, sent: { at: '2027-06-28T10:00:00.000Z', changed: false } });
    expect(keptOf([])).toEqual({ fields: {} });
  });
});
