import { describe, expect, it } from 'bun:test';
import { effectiveSnoozed, pickSnoozePreset, resolveCustomSnooze, resolveSnoozePresets, wokeAt } from './snooze.ts';

const NOW = '2026-03-09T12:00:00.000Z';
const LATER = '2026-03-09T15:00:00.000Z';
const SNOOZED = '2026-03-09T11:00:00.000Z';

describe('what a snooze hides', () => {
  it('hides a conversation until its time, then shows it', () => {
    expect(effectiveSnoozed({ state: 'done', snoozedUntil: LATER, snoozedAt: SNOOZED }, { now: NOW })).toBe(true);
    expect(effectiveSnoozed({ state: 'done', snoozedUntil: LATER, snoozedAt: SNOOZED }, { now: '2026-03-09T16:00:00.000Z' })).toBe(false);
    expect(effectiveSnoozed({ state: 'done' }, { now: NOW })).toBe(false);
  });

  it('keeps work that ends hidden, and wakes early for a new question or a failure', () => {
    expect(effectiveSnoozed({ state: 'working', stateAt: '2026-03-09T11:30:00.000Z', snoozedUntil: LATER, snoozedAt: SNOOZED }, { now: NOW })).toBe(true);
    const asked = { state: 'waiting' as const, stateAt: '2026-03-09T11:30:00.000Z', snoozedUntil: LATER, snoozedAt: SNOOZED };
    expect(effectiveSnoozed(asked, { now: NOW })).toBe(false);
    expect(wokeAt(asked, { now: NOW })).toBe('2026-03-09T11:30:00.000Z');
    expect(effectiveSnoozed({ ...asked, state: 'failed' }, { now: NOW })).toBe(false);
  });

});

describe('the snooze menu', () => {
  const at = (iso: string) => new Date(iso);
  const time = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  it('starts a duration again from the moment it is picked', () => {
    const shown = resolveSnoozePresets(new Date(2026, 2, 9, 10, 0), { formatTime: time });
    const picked = pickSnoozePreset({ shown, id: 'after:60', now: new Date(2026, 2, 9, 10, 30) });
    expect(new Date(picked!.snoozedUntil).getHours()).toBe(11);
    expect(new Date(picked!.snoozedUntil).getMinutes()).toBe(30);
    expect(pickSnoozePreset({ shown, id: 'at:today:18:00', now: new Date(2026, 2, 9, 19, 0) })).toBeUndefined();
  });

  it('takes a picked time only when it is ahead and real', () => {
    const now = new Date(2026, 2, 9, 12, 0);
    expect(resolveCustomSnooze({ mode: 'duration', amount: '2', unit: 'hours' }, now)).toBe(new Date(2026, 2, 9, 14, 0).toISOString());
    expect(resolveCustomSnooze({ mode: 'duration', amount: '0', unit: 'hours' }, now)).toBeNull();
    expect(resolveCustomSnooze({ mode: 'date', date: '2026-03-10', time: '08:30' }, now)).toBe(new Date(2026, 2, 10, 8, 30).toISOString());
    expect(resolveCustomSnooze({ mode: 'date', date: '2026-02-30', time: '08:30' }, now)).toBeNull();
    expect(resolveCustomSnooze({ mode: 'date', date: '2026-03-08', time: '08:30' }, now)).toBeNull();
  });
});
