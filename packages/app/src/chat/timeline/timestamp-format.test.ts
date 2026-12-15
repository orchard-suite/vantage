import { describe, expect, test } from 'bun:test';
import { formatDayAwareTimestamp } from './timestamp-format.ts';

describe('timestamps in an explicit time zone', () => {
  // 23:00 UTC on July 1 is 7 PM on July 1 in New York, whatever the host zone.
  const now = Date.parse('2026-07-01T23:00:00.000Z');
  const zone = 'America/New_York';

  test('picks relative days from the calendar in that zone', () => {
    expect(formatDayAwareTimestamp('2026-07-01T03:30:00.000Z', now, zone)).toMatch(/^yesterday at /);
    // 4:30 UTC on July 1 is half past midnight in New York: still today there.
    expect(formatDayAwareTimestamp('2026-07-01T04:30:00.000Z', now, zone)).not.toMatch(/yesterday/);
  });

});

