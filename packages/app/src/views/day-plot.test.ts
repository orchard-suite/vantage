/** Where Your day's marks sit (VAN-5056): minutes in the hub's zone, overlapping talk in rows, points in bins and tiers. */
import { describe, expect, test } from 'bun:test';
import type { Activity } from '../../../hub/src/day/activity.ts';
import { axisOf, pinsOf, type AxisInput } from './day-axis.ts';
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

  const widths = { least: 100, most: 400, open: 100, fold: 20, cap: 60 };
  const shape = (i: Partial<AxisInput>) => {
    const a = axisOf({ points: [], spans: [], own: [], widths, room: 1500, ...i });
    return { width: Math.round(a.width), segs: a.segs.map((s) => `${s.kind} ${s.from / 60}-${s.to / 60}`), x: a.x };
  };

  test('the day fills its room at every hour, and empty hours ahead fold once the hours lived need the width', () => {
    const points = [8, 9, 10, 12, 13, 14].map((h) => h * 60 + 5);
    for (const now of [485, 545, 659, 660, 725, 899, 1020, 1200, 1439]) expect([now, shape({ now, points: points.filter((p) => p <= now) }).width]).toEqual([now, 1500]);
    // Early, the hours ahead are drawn; by the afternoon they are the cap, and the one after now opens as its hour nears.
    expect(shape({ now: 485, points: [485] }).segs.filter((s) => s.startsWith('open')).length).toBeGreaterThan(5);
    const late = shape({ now: 14 * 60 + 45, points });
    expect(late.segs).toEqual(['cap 0-8', 'full 8-9', 'full 9-10', 'full 10-11', 'fold 11-12', 'full 12-13', 'full 13-14', 'full 14-14.75', 'open 14.75-15', 'open 15-16', 'cap 16-24']);
    expect(late.x(15 * 60) - late.x(14 * 60 + 45)).toBe(25);
    expect(late.x(16 * 60) - late.x(15 * 60)).toBe(80);
    // A room too short for the empty hours at their own width still holds the day.
    expect(shape({ now: 14 * 60 + 45, points, widths: { ...widths, least: 50 }, room: 560 }).width).toBe(560);
  });

  test('spare room opens the hours that held something before any empty hour ahead, and the night folds again once the day needs it', () => {
    const night = { points: [30, 200], agents: [370] };
    expect(shape({ now: 7 * 60 + 30, ...night }).segs).toEqual(['full 0-1', 'fold 1-3', 'full 3-4', 'fold 4-6', 'full 6-7', 'full 7-7.5', 'open 7.5-8', 'open 8-9', 'cap 9-24']);
    const day = [8, 9, 10, 11].map((h) => h * 60 + 5);
    expect(shape({ now: 11 * 60 + 30, points: [...night.points, ...day], agents: night.agents }).segs[0]).toBe('cap 0-8');
  });

  test('a meeting or an entry still to come keeps its hour open, and only the hours around it fold', () => {
    const day = { now: 12 * 60 + 10, points: [485, 545, 605, 665, 725] };
    expect(shape({ ...day, spans: [[16 * 60, 16 * 60 + 30]] }).segs.slice(-4)).toEqual(['open 13-14', 'fold 14-16', 'full 16-17', 'cap 17-24']);
    expect(shape({ ...day, plans: [480, 16 * 60] }).segs.slice(-3)).toEqual(['fold 14-16', 'full 16-17', 'cap 17-24']);
  });

  test('pins that crowd fold by kind at their own time, so a busy hour never spreads over the hours before it', () => {
    const made = (id: string, kind: 'journal' | 'delivery', x: number) => ({ a: { id, kind: 'made', made: kind, at: at(9), title: id, who: [] } satisfies Activity, x });
    const crowd = Array.from({ length: 60 }, (_, i) => made(`m${i}`, i % 2 ? 'journal' : 'delivery', 900 + i));
    const pins = pinsOf([made('early', 'delivery', 100), ...crowd], (a) => a.made!, 40, 970);
    expect(pins.map((p) => [p.items.length, p.x])).toEqual([[1, 100], [30, 900], [30, 940]]);
  });
});

