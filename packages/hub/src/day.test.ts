import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { addMonths, clockOf, dayOf, dayStart, dayText, formText, shortDay, calendarDay, monthKey, monthStart, parseMonth, setTimeZone, whenText, zoneProblem } from './day.ts';

afterEach(() => {
  setSystemTime();
  setTimeZone('UTC');
});

describe('the hub day', () => {
  test('an evening west of UTC is still that day in the estate zone', () => {
    setSystemTime(new Date('2026-11-28T01:00:00Z'));
    expect(dayOf()).toBe('2026-11-28');
    setTimeZone('America/Chicago');
    expect(dayOf()).toBe('2026-11-27');
    expect(dayOf('2026-11-28T06:00:00Z')).toBe('2026-11-28');
    expect(dayOf(new Date('2026-07-04T04:30:00Z'))).toBe('2026-07-03');
  });

  test('a zone east of UTC moves to the next day first', () => {
    setTimeZone('Asia/Tokyo');
    expect(dayOf(Date.parse('2026-11-27T16:00:00Z'))).toBe('2026-11-28');
    expect([dayOf('2026-11-27T14:59:59.999Z'), dayOf('2026-11-27T15:00:00Z')]).toEqual(['2026-11-27', '2026-11-28']);
  });

  test('a name that is not a zone is refused', () => {
    expect(zoneProblem('America/Chicago')).toBeUndefined();
    expect(zoneProblem('Central')).toContain('not an IANA time zone');
    expect(() => setTimeZone('Mars/Olympus')).toThrow(/IANA/);
  });
});

describe('the hub clock and calendar', () => {
  test('an instant reads as the minute in the estate zone, with its short name', () => {
    setTimeZone('America/Chicago');
    expect(clockOf('2026-11-28T01:05:00Z')).toBe('2026-11-27 19:05 CST');
    expect(clockOf(new Date('2026-07-04T04:30:00Z'))).toBe('2026-07-03 23:30 CDT');
    setTimeZone('UTC');
    expect(clockOf('2026-11-28T01:05:00Z')).toBe('2026-11-28 01:05 UTC');
  });

  test('a day and a month start at midnight in the estate zone', () => {
    setTimeZone('America/Chicago');
    const evening = new Date('2026-11-28T01:00:00Z');
    expect(dayStart(evening).toISOString()).toBe('2026-11-27T06:00:00.000Z');
    expect(monthStart(new Date('2026-12-01T03:00:00Z')).toISOString()).toBe('2026-11-01T05:00:00.000Z');
    expect(monthKey(new Date('2026-12-01T03:00:00Z'))).toBe('2026-11');
    expect(parseMonth('2026-12')!.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(addMonths(parseMonth('2026-11')!, 1).toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(addMonths(parseMonth('2026-11')!, -8).toISOString()).toBe('2026-03-01T06:00:00.000Z');
    // The day the clocks go back is 25 hours long.
    expect(dayStart(new Date('2026-11-02T05:59:00Z')).toISOString()).toBe('2026-11-01T05:00:00.000Z');
  });

  test('a zone whose day starts at one, because midnight is skipped, starts the day at its first instant', () => {
    setTimeZone('America/Santiago');
    // Santiago springs from 00:00 to 01:00 on 2026-09-06.
    const start = dayStart(new Date('2026-09-06T12:00:00Z'));
    expect(start.toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(clockOf(start)).toBe('2026-09-06 01:00 GMT-3');
  });
});

describe('days and times in words', () => {
  test('a day near today is named, any other by its weekday and date', () => {
    expect(dayText('2026-11-29', '2026-11-29')).toBe('today');
    expect(dayText('2026-11-28', '2026-11-29')).toBe('yesterday');
    expect(dayText('2026-11-30', '2026-11-29')).toBe('tomorrow');
    expect(dayText('2026-12-02', '2026-11-29')).toBe('Wed, Dec 2');
    expect(dayText('2027-01-04', '2026-11-29')).toBe('Mon, Jan 4, 2027');
  });

  test('a list row says a day short', () => {
    expect(shortDay('2026-11-29', '2026-11-29')).toBe('Today');
    expect(shortDay('2026-11-28', '2026-11-29')).toBe('Yesterday');
    expect(shortDay('2026-11-21', '2026-11-29')).toBe('Nov 21');
    expect(shortDay('2025-02-01', '2026-11-29')).toBe('Feb 1, 2025');
    expect(calendarDay('2026-11-28', '2026-11-29')).toBe('Nov 28');
    expect(calendarDay('2025-02-01', '2026-11-29')).toBe('Feb 1, 2025');
  });

  test('an instant reads on the estate clock, in twelve hours, with its zone', () => {
    setTimeZone('America/Chicago');
    expect(whenText('2026-11-30T01:39:00Z', '2026-11-29')).toBe('today, 7:39 PM CST');
    expect(whenText('2026-11-23T06:05:00Z', '2026-11-29')).toBe('Mon, Nov 23, 12:05 AM CST');
  });
});

describe('the date form a reader picks', () => {
  afterEach(() => setTimeZone('UTC'));

  test('each form reads the wall clock of the zone, in 12 or 24 hours', () => {
    setTimeZone('America/Chicago');
    const at = '2026-11-28T20:05:00Z';
    expect(formText(at, 'month', false, '2026-12-05')).toBe('Nov 28, 2:05 PM');
    expect(formText(at, 'year', true, '2026-12-05')).toBe('2026-11-28 14:05');
    expect(formText(at, 'day', false, '2026-12-05')).toBe('28 Nov 2026, 2:05 PM');
    expect(formText(at, 'month', true, '2027-01-02')).toBe('Nov 28, 2026, 14:05');
  });

  test('a calendar day keeps the day it names, in any zone', () => {
    setTimeZone('Pacific/Auckland');
    expect(formText('2026-11-28', 'day', false, '2026-12-05')).toBe('28 Nov 2026');
    expect(formText('2026-11-28', 'year', false, '2026-12-05')).toBe('2026-11-28');
  });
});
