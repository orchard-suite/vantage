import { describe, expect, test } from 'bun:test';
import { allowanceNote, money, spend } from './allowance.ts';
import type { Allowance } from './hub.ts';

const A: Allowance = { blocked: false, today: 1, daily: 10, month: 5, monthly: null, orgMonth: 20, orgMonthly: 1000, timeZone: 'UTC' };

describe('allowanceNote', () => {
  test('says what was spent, in money, with the limits that apply', () => {
    expect(allowanceNote(A)).toEqual({ line: '$1.00 of $10.00 spent today, $5.00 this month.' });
    expect(allowanceNote({ ...A, today: 0.004, month: 1234.5 }).line).toBe('$0.004 of $10.00 spent today, $1,234.50 this month.');
  });

  test('warns at 80% of the limit nearest its end', () => {
    expect(allowanceNote({ ...A, today: 8.1 }).warn).toBe("You have spent 81% of today's limit.");
    expect(allowanceNote({ ...A, today: 8.1, orgMonth: 950 }).warn).toBe("The organization has spent 95% of this month's limit for the model.");
  });

  test('a spent limit or a block stops it, the organization first', () => {
    expect(allowanceNote({ ...A, today: 10, timeZone: 'America/Chicago' }).stop).toBe("You have reached today's limit. It resets at midnight (America/Chicago).");
    expect(allowanceNote({ ...A, today: 10, orgMonth: 1000 }).stop).toContain('The organization has reached');
    expect(allowanceNote({ ...A, blocked: true }).stop).toBe('An admin turned the model off for you.');
  });

  test('spending adds to the day, the month, and the organization', () => {
    expect(spend(A, 0.5)).toMatchObject({ today: 1.5, month: 5.5, orgMonth: 20.5 });
  });

  test('money reads as dollars and cents, and keeps a fraction of a cent', () => {
    expect(money(0)).toBe('$0.00');
    expect(money(4.2)).toBe('$4.20');
    expect(money(0.0042)).toBe('$0.004');
  });
});
