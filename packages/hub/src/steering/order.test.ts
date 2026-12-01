/** The queue's order under steering (VAN-3086), as a pure rule: floors, then the lineup, then rotation, never past a cap. */
import { describe, expect, test } from 'bun:test';
import { steer, type Candidate, type ProgramLoad } from './order.ts';

const item = (id: string, program: string | undefined, more: Partial<Candidate> = {}): Candidate => ({ id, started: false, resume: false, seats: program === undefined ? [] : [{ dept: 'd', program }], ...more });
const programs = (entries: Record<string, Partial<ProgramLoad>>): Map<string, ProgramLoad> => new Map(Object.entries(entries).map(([k, v]) => [`d>${k}`, { load: 0, served: 0, ...v }]));
const ids = (r: { picked: readonly Candidate[] }): string[] => r.picked.map((c) => c.id);

describe('steering the queue', () => {
  test('with nothing steered, the order is the order given: oldest first', () => {
    const r = steer([item('a', undefined), item('b', undefined), item('c', undefined)], new Map(), 5);
    expect(ids(r)).toEqual(['a', 'b', 'c']);
    expect(r.held).toBe(0);
  });

  test('programs take turns, the one served longest ago first, so the program that filed most never floods the list', () => {
    const r = steer([item('a1', 'a'), item('a2', 'a'), item('a3', 'a'), item('b1', 'b'), item('c1', 'c')], programs({ a: { served: 300 }, b: { served: 100 }, c: { served: 200 } }), 5);
    expect(ids(r)).toEqual(['b1', 'c1', 'a1', 'a2', 'a3']);
  });

  test('the lineup overrides the rotation, and items not in it fall in after it', () => {
    const r = steer([item('a1', 'a'), item('b1', 'b'), item('c1', 'c', { lineup: 2 }), item('a2', 'a', { lineup: 1 })], programs({ a: {}, b: {}, c: {} }), 4);
    expect(ids(r)).toEqual(['a2', 'c1', 'b1', 'a1']);
  });

  test('a program at its cap is skipped for new work, but its work already in progress is still offered', () => {
    const r = steer([item('a1', 'a'), item('a0', 'a', { started: true }), item('b1', 'b')], programs({ a: { cap: 2, load: 2 }, b: { cap: 2 } }), 5);
    expect(ids(r)).toEqual(['a0', 'b1']);
    expect(r.held).toBe(1);
  });

  test('each card counts as taken, so a list never offers more new work than a cap leaves room for', () => {
    const r = steer([item('a1', 'a', { lineup: 1 }), item('a2', 'a', { lineup: 2 }), item('a3', 'a', { lineup: 3 }), item('b1', 'b')], programs({ a: { cap: 2 }, b: {} }), 5);
    expect(ids(r)).toEqual(['a1', 'a2', 'b1']);
  });

  test('a program below its floor with ready work goes first, ahead of the lineup', () => {
    const r = steer([item('a1', 'a', { lineup: 1 }), item('b1', 'b')], programs({ a: {}, b: { floor: 1 } }), 2);
    expect(ids(r)).toEqual(['b1', 'a1']);
  });

  test('a cap at a steering scope further up holds too', () => {
    const deep: Candidate = { id: 'x', started: false, resume: false, seats: [{ dept: 'p', program: 't' }, { dept: 'd', program: 'p' }] };
    const r = steer([deep], new Map([['d>p', { cap: 1, load: 1, served: 0 }]]), 5);
    expect(ids(r)).toEqual([]);
    expect(r.held).toBe(1);
  });

  test('an item held for its agent to resume stays first', () => {
    const r = steer([item('a1', 'a', { lineup: 1 }), item('b1', 'b', { resume: true })], programs({ a: {}, b: {} }), 2);
    expect(ids(r)).toEqual(['b1', 'a1']);
  });
});
