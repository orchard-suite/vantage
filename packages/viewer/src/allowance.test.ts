import { expect, test } from 'bun:test';
import { allowanceNote, spend } from './allowance.ts';
import type { Allowance } from './hub.ts';

const A: Allowance = { blocked: false, today: 1, daily: 10, month: 5, monthly: null, orgMonth: 20, orgMonthly: 1000, timeZone: 'UTC' };

test('spending counts on the day, the month, and the organization, and a spent limit or a block stops the model, the organization first', () => {
  // spending adds to the day, the month, and the organization
  {
    expect(spend(A, 0.5)).toMatchObject({ today: 1.5, month: 5.5, orgMonth: 20.5 });
  }
  // a spent limit or a block stops it, the organization first
  {
    expect(allowanceNote({ ...A, today: 10, timeZone: 'America/Chicago' }).stop).toBe("You have reached today's limit. It resets at midnight (America/Chicago).");
    expect(allowanceNote({ ...A, today: 10, orgMonth: 1000 }).stop).toContain('The organization has reached');
    expect(allowanceNote({ ...A, blocked: true }).stop).toBe('An admin turned the model off for you.');
  }
  // the reader is never told an amount, near a limit or far from one (VAN-5106)
  {
    expect(allowanceNote(A)).toEqual({});
    expect(allowanceNote({ ...A, today: 8.5 })).toEqual({ warn: "You have used 85% of today's limit." });
  }
});

