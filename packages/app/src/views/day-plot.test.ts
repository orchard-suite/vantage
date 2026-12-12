/** Where Your day's marks sit (VAN-5056): minutes in the hub's zone, overlapping talk in rows, points in bins and tiers. */
import { describe, expect, test } from 'bun:test';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { DAY_MIN, hourWord, lineOf, minutesIn, overlaps, ribbonOf } from './day-plot.ts';
import { spanOf } from './day-bits.tsx';

const ZONE = 'America/Chicago';
const DAY = '2026-12-11';
/** A Central time on the day, as an instant: 9:30 is 15:30 UTC in December. */
const at = (h: number, m = 0): string => new Date(Date.UTC(2026, 11, 11, h + 6, m)).toISOString();
const talk = (id: string, h: number, m: number, mins: number): Activity => ({ id, kind: 'meeting', at: at(h, m), end: at(h, m + mins), title: id, who: [] });
const point = (id: string, kind: Activity['kind'], h: number, m: number): Activity => ({ id, kind, at: at(h, m), title: id, who: [] });
const min = minutesIn(DAY, ZONE);

describe('Your day on the ribbon', () => {
  test('an instant is minutes into the day in the zone, and the days beside it pin to its ends', () => {
    expect(min(at(9, 30))).toBe(570);
    expect(min(new Date(Date.UTC(2026, 11, 11, 3)).toISOString())).toBe(0);
    expect(min(new Date(Date.UTC(2026, 11, 12, 7)).toISOString())).toBe(DAY_MIN);
    expect([0, 9, 12, 15].map(hourWord)).toEqual(['12 AM', '9 AM', 'Noon', '3 PM']);
  });

  test('a stretch says its half of the day once, or at both ends when it crosses noon', () => {
    // The clock keeps AM and PM on its number's line with a no-break space.
    const span = (from: string, to: string) => spanOf(ZONE)(from, to).replace(/\u00a0/g, ' ');
    expect(span(at(9), at(9, 30))).toBe('9:00 to 9:30 AM');
    expect(span(at(11, 30), at(12, 10))).toBe('11:30 AM to 12:10 PM');
    expect(span(at(15), at(15))).toBe('3:00 PM');
  });

  test('back to back stays on one row, an overlap takes a second, and points fall in their bins', () => {
    const r = ribbonOf([talk('a', 10, 0, 30), talk('b', 10, 30, 30), talk('c', 10, 45, 30), point('m1', 'mail-in', 10, 2), point('m2', 'mail-in', 10, 14), point('m3', 'mail-in', 10, 16), point('s1', 'mail-out', 10, 5), point('k1', 'closed', 10, 29), point('k2', 'closed', 10, 1)], min);
    expect(r.bars.map((b) => [b.a.id, b.row])).toEqual([['a', 0], ['b', 0], ['c', 1]]);
    expect(r.rows).toBe(2);
    expect(r.bins.map((b) => [b.id, b.items.length])).toEqual([['mail-in@600', 2], ['mail-out@600', 1], ['closed@600', 2], ['mail-in@615', 1]]);
    expect(r.busiest).toBe(2);
  });
});

describe('Your day on the full line', () => {
  test('points near each other fold into one node, never across now, and crowded nodes climb tiers', () => {
    const acts = [talk('a', 10, 0, 60), point('m1', 'mail-in', 10, 0), point('m2', 'mail-in', 10, 5), point('m3', 'mail-in', 10, 20), point('k1', 'closed', 10, 1)];
    const l = lineOf(acts, min, 2, 604);
    expect(l.nodes.map((n) => [n.kind, n.items.length, n.tier])).toEqual([['meeting', 1, 0], ['mail-in', 1, 0], ['closed', 1, 1], ['mail-in', 2, 2]]);
    expect(lineOf(acts, min, 2).nodes.filter((n) => n.kind === 'mail-in').map((n) => n.items.length)).toEqual([2, 1]);
  });

  test('labels take three rows at most, and a conversation past them keeps its node without one', () => {
    const syncs = [0, 15, 30, 45].map((m, i) => talk(`s${i}`, 10, m, 15));
    expect(lineOf(syncs, min, 3).nodes.map((n) => n.tier)).toEqual([0, 1, 2, -1]);
    expect(lineOf(syncs, min, 3).rows).toBe(3);
  });

  test('a long stretch of the working hours with nothing in it is quiet', () => {
    expect(lineOf([talk('a', 9, 0, 60), talk('b', 13, 0, 30)], min, 2).quiet).toEqual([{ from: 420, to: 540 }, { from: 600, to: 780 }, { from: 810, to: 1140 }]);
    expect(overlaps([talk('a', 9, 0, 60), talk('b', 9, 30, 30)])).toBe(true);
    expect(overlaps([talk('a', 9, 0, 60), talk('b', 10, 0, 30)])).toBe(false);
  });
});
