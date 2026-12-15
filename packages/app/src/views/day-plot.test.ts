/** Where Your day's marks sit (VAN-5056): minutes in the hub's zone, overlapping talk in rows, points in bins and tiers. */
import { describe, expect, test } from 'bun:test';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { DAY_MIN, hourWord, minutesIn } from './day-plot.ts';

const ZONE = 'America/Chicago';
const DAY = '2026-12-11';
/** A Central time on the day, as an instant: 9:30 is 15:30 UTC in December. */
const at = (h: number, m = 0): string => new Date(Date.UTC(2026, 11, 11, h + 6, m)).toISOString();
const talk = (id: string, h: number, m: number, mins: number): Activity => ({ id, kind: 'meeting', at: at(h, m), end: at(h, m + mins), title: id, who: [] });
const min = minutesIn(DAY, ZONE);

describe('Your day on the ribbon', () => {
  test('an instant is minutes into the day in the zone, and the days beside it pin to its ends', () => {
    expect(min(at(9, 30))).toBe(570);
    expect(min(new Date(Date.UTC(2026, 11, 11, 3)).toISOString())).toBe(0);
    expect(min(new Date(Date.UTC(2026, 11, 12, 7)).toISOString())).toBe(DAY_MIN);
    expect([0, 9, 12, 15].map(hourWord)).toEqual(['12 AM', '9 AM', 'Noon', '3 PM']);
  });

});

