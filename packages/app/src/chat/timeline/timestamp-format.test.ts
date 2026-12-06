import { describe, expect, test } from 'bun:test';
import { formatChatTimestampTooltip, formatDayAwareTimestamp, formatDuration, formatWorkingTimer } from './timestamp-format.ts';

describe('timestamps in an explicit time zone', () => {
  // 23:00 UTC on July 1 is 7 PM on July 1 in New York, whatever the host zone.
  const now = Date.parse('2026-07-01T23:00:00.000Z');
  const zone = 'America/New_York';

  test('picks relative days from the calendar in that zone', () => {
    expect(formatDayAwareTimestamp('2026-07-01T03:30:00.000Z', now, zone)).toMatch(/^yesterday at /);
    // 4:30 UTC on July 1 is half past midnight in New York: still today there.
    expect(formatDayAwareTimestamp('2026-07-01T04:30:00.000Z', now, zone)).not.toMatch(/yesterday/);
  });

  test('a time today is only a time, and an older one leads with its date', () => {
    expect(formatDayAwareTimestamp('2026-07-01T18:05:00.000Z', now, zone)).toMatch(/^\d{1,2}:05/);
    expect(formatDayAwareTimestamp('2026-06-20T18:05:00.000Z', now, zone)).toMatch(/^\D*\d{1,2}\D\d{1,2}\D* \d{1,2}:05/);
    expect(formatDayAwareTimestamp('2025-06-20T18:05:00.000Z', now, zone)).toContain('2025');
  });

  test('a time that is not one writes nothing', () => {
    expect(formatDayAwareTimestamp('soon', now, zone)).toBe('');
    expect(formatChatTimestampTooltip('soon')).toBe('');
  });
});

test('the tooltip gives the day in full', () => {
  // Noon in the reader's own zone, so the day is the same in every zone a test runs in.
  const noon = new Date(2026, 11, 3, 12, 5).toISOString();
  expect(formatChatTimestampTooltip(noon)).toMatch(/12:05.*, 3rd December 2026$/);
  expect(formatChatTimestampTooltip(new Date(2026, 11, 11, 12, 5).toISOString())).toContain('11th December');
  expect(formatChatTimestampTooltip(new Date(2026, 11, 22, 12, 5).toISOString())).toContain('22nd December');
});

describe('a length of time', () => {
  test('reads in the largest unit that fits', () => {
    expect(formatDuration(300)).toBe('300ms');
    expect(formatDuration(4_240)).toBe('4.2s');
    expect(formatDuration(22_000)).toBe('22s');
    expect(formatDuration(59_500)).toBe('1m 0s');
    expect(formatDuration(65_000)).toBe('1m 5s');
    expect(formatDuration(7_380_000)).toBe('2h 3m 0s');
    expect(formatDuration(3_600_000)).toBe('1h');
    expect(formatDuration(-1)).toBe('0ms');
  });

  test('a running timer counts whole seconds from its start', () => {
    const start = '2026-01-05T09:00:00.000Z';
    expect(formatWorkingTimer(start, Date.parse(start) + 4_900)).toBe('4s');
    expect(formatWorkingTimer(start, Date.parse(start) + 75_000)).toBe('1m 15s');
    expect(formatWorkingTimer(start, Date.parse(start) - 5_000)).toBe('0s');
    expect(formatWorkingTimer('never', 0)).toBe('0s');
  });
});
