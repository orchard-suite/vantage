import { describe, expect, test } from 'bun:test';
import type { Conversation } from '../state/conversation.ts';
import { usageLimitsItem } from './usage-limits.tsx';

const NOW = Date.parse('2027-01-15T06:00:00.000Z');
const c = (limits: Conversation['limits']): Conversation => ({ seq: 9, title: '', state: 'done', model: 'm', mode: 'default', entries: [], turns: [], queue: [], todos: [], tasks: [], ...(limits ? { limits } : {}) });

describe('the usage limits notice', () => {
  test('says nothing while the limits are clear, or once the reset has passed', () => {
    expect(usageLimitsItem(c(undefined), NOW, () => undefined)).toBeNull();
    expect(usageLimitsItem(c({ status: 'allowed', seq: 1 }), NOW, () => undefined)).toBeNull();
    expect(usageLimitsItem(c({ status: 'rejected', resetsAt: '2027-01-15T05:00:00.000Z', seq: 1 }), NOW, () => undefined)).toBeNull();
  });

  test('near a limit, says how much of which window is used, and may be dismissed', () => {
    const dismissed: string[] = [];
    const item = usageLimitsItem(c({ status: 'allowed_warning', window: 'five_hour', used: 0.85, resetsAt: '2027-01-15T08:00:00.000Z', seq: 4 }), NOW, (id) => void dismissed.push(id))!;
    expect(item).toMatchObject({ id: 'usage-limits:4', variant: 'warning', title: 'Near the usage limit' });
    expect(String(item.description)).toStartWith('85% of the 5-hour limit used · resets ');
    item.onDismiss?.();
    expect(dismissed).toEqual(['usage-limits:4']);
  });

  test('out of usage, says when it resets, or that no time is known', () => {
    expect(usageLimitsItem(c({ status: 'rejected', resetsAt: '2027-01-15T08:00:00.000Z', seq: 2 }), NOW, () => undefined)).toMatchObject({ variant: 'error', title: 'Usage limit reached', description: expect.stringMatching(/^Resets /) });
    expect(usageLimitsItem(c({ status: 'rejected', seq: 2 }), NOW, () => undefined)?.description).toBe('Reset time unavailable; retry manually');
  });
});
