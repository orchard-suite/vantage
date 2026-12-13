/** Where the Agents day opens (VANW-1377): on now today, and on the work of a day that is over. */
import { describe, expect, test } from 'bun:test';
import { opening } from './floor-day.tsx';

const H = 1 / 24;
const W = 2400;
const lane = (from: number, to: number) => ({ life: { from, to }, spans: [] });
const day = (now: number | null, rows: ReturnType<typeof lane>[] = []) => ({ work: { from: 8 * H, to: 17 * H }, now, rows });
const sees = (at: number, x: number, shown: number) => x >= at && x <= at + shown / W;

describe('where the day opens', () => {
  test('a phone in the evening opens on now, not on 8 AM', () => {
    const at = opening(day(19.75 * H), W, 210, true);
    expect(sees(at, 19.75 * H, 210)).toBe(true);
    expect(at).toBeGreaterThan(17 * H);
  });

  test('a wide screen at noon shows the working hours with now among them', () => {
    expect(opening(day(12 * H), W, 1000, false)).toBeCloseTo(7.25 * H);
  });

  test('a wide screen before work shows now, not the hours to come', () => {
    expect(sees(opening(day(5 * H), W, 1000, false), 5 * H, 1000)).toBe(true);
  });

  test('a day that is over opens on its working hours, or on its first run when none ran in them', () => {
    expect(opening(day(null, [lane(10 * H, 11 * H)]), W, 1000, false)).toBeCloseTo(7.25 * H);
    expect(opening(day(null, [lane(20 * H, 22 * H), lane(19 * H, 19.5 * H)]), W, 1000, false)).toBeCloseTo(18 * H);
  });
});
