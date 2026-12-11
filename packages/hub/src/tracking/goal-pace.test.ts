import { describe, expect, test } from 'bun:test';
import { isBehind, paceIn, paceText } from './goal-pace.ts';

describe('a goal\'s pace', () => {
  const quarter = { start: '2026-01-01', end: '2026-03-31' };

  test('is the share of its own period that has passed', () => {
    expect(paceIn(quarter, '2026-02-15')).toBeCloseTo(0.51, 2);
    expect(paceIn(quarter, '2026-01-01')).toBeCloseTo(1 / 90);
    expect(paceIn(quarter, '2026-03-31')).toBe(1);
    expect(paceIn({ start: '2024-01-01', end: '2024-12-31' }, '2024-07-01')).toBeCloseTo(183 / 366);
  });

  test('is nothing before the period and all of it after', () => {
    expect(paceIn(quarter, '2025-12-31')).toBe(0);
    expect(paceIn(quarter, '2025-06-01')).toBe(0);
    expect(paceIn(quarter, '2026-04-01')).toBe(1);
    expect(paceIn(quarter, '2027-01-01')).toBe(1);
  });

  test('a goal with no period has no pace and is never behind', () => {
    expect(paceIn(undefined, '2026-02-15')).toBeUndefined();
    expect(paceIn({ start: 'soon', end: 'later' }, '2026-02-15')).toBeUndefined();
    expect(paceIn({ start: '2026-03-31', end: '2026-01-01' }, '2026-02-15')).toBeUndefined();
    expect(isBehind(0, undefined)).toBe(false);
  });

  test('behind is more than 12 points under the pace', () => {
    expect(isBehind(0.5, 0.6)).toBe(false);
    expect(isBehind(0.48, 0.6)).toBe(false);
    expect(isBehind(0.47, 0.6)).toBe(true);
    expect(isBehind(0, 0)).toBe(false);
  });

  test('reads in words', () => {
    expect(paceText(0.511, false)).toBe('pace 51% of its period');
    expect(paceText(0.511, true)).toBe('pace 51% of its period, behind');
  });
});
