/** Work played forward: when each piece starts, and when nobody can say. */
import { expect, test } from 'bun:test';
import { minutesLeft, playForward, type AheadWork } from './plan-likely.ts';

const item = (key: string, over: Partial<AheadWork> = {}): AheadWork => ({ key, minutes: 20, waits: [], seats: ['house'], ...over });
const play = (work: AheadWork[], builders = 10) => Object.fromEntries(playForward(work, new Map([['house', builders]])));

test('work starts the moment what it waits on ends, or when a builder is free, in the order given', () => {
  expect(play([item('SW-1', { left: 12 }), item('SW-2', { waits: ['SW-1'] })])['SW-2']).toEqual({ start: 12, end: 32, after: 'SW-1' });
  // One seat: the first in line takes it, though the second has waited for nothing as long.
  expect(play([item('SW-1', { left: 5 }), item('SW-2'), item('SW-3')], 1)).toEqual({ 'SW-1': { start: 0, end: 5 }, 'SW-2': { start: 5, end: 25 }, 'SW-3': { start: 25, end: 45 } });
});

test('a start is never guessed: what follows work with no known end has no time, and that work keeps its builder', () => {
  const late = item('SW-1', { left: null });
  expect(play([late, item('SW-2', { waits: ['SW-1'] }), item('SW-3', { waits: ['SW-2'] })])).toMatchObject({ 'SW-2': { after: 'SW-1' }, 'SW-3': { after: 'SW-2' } });
  expect(play([late, item('SW-2')], 1)['SW-2']).toEqual({});
  expect(play([item('SW-2', { outside: ['BCN-1'] })])['SW-2']).toEqual({ after: 'BCN-1' });
  // Two that wait on each other end the play, never hang it.
  expect(play([item('SW-1', { waits: ['SW-2'] }), item('SW-2', { waits: ['SW-1'] })])).toEqual({ 'SW-1': { after: 'SW-2' }, 'SW-2': { after: 'SW-1' } });
});

test('a plan is likely done when the last of it ends, and says nothing while a part has no usual time', () => {
  const work = [{ key: 'SW-1', minutes: 20, spent: 60, waits: [] }, { key: 'SW-2', minutes: 30, waits: ['SW-1'] }, { key: 'SW-3', minutes: 10, waits: [] }];
  expect([minutesLeft(work, 2), minutesLeft(work, 1)]).toEqual([35, 45]);
  expect(minutesLeft([...work, { key: 'SW-4', waits: [] }], 2)).toBeUndefined();
});
