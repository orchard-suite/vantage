import { describe, expect, it } from 'bun:test';
import { effectiveSnoozed, INDEFINITE_SNOOZE_UNTIL, isWokeUnseen, pickSnoozePreset, resolveCustomSnooze, resolveSnoozePresets, snoozeWakeLabel, wokeAt } from './snooze.ts';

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

  it('a question snoozed already means ask me later', () => {
    const asked = { state: 'waiting' as const, stateAt: '2026-03-09T10:00:00.000Z', snoozedUntil: LATER, snoozedAt: SNOOZED };
    expect(effectiveSnoozed(asked, { now: NOW })).toBe(true);
    expect(wokeAt(asked, { now: NOW })).toBeNull();
    expect(wokeAt(asked, { now: '2026-03-09T16:00:00.000Z' })).toBe(LATER);
  });

  it('marks a wake unread until the person looks', () => {
    expect(isWokeUnseen({ wokeAt: LATER, settled: false, visitedAt: NOW, endedAt: undefined })).toBe(true);
    expect(isWokeUnseen({ wokeAt: LATER, settled: false, visitedAt: '2026-03-09T16:00:00.000Z', endedAt: undefined })).toBe(false);
    expect(isWokeUnseen({ wokeAt: LATER, settled: true, visitedAt: undefined, endedAt: undefined })).toBe(false);
  });
});

describe('the snooze menu', () => {
  const at = (iso: string) => new Date(iso);
  const time = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  it('offers the presets soonest first, drops a time today that has passed, and ends with Indefinitely', () => {
    const now = new Date(2026, 2, 9, 19, 0); // A Monday evening.
    const menu = resolveSnoozePresets(now, { formatTime: time });
    expect(menu.map((p) => p.label)).toEqual(['In 1 hour', 'In 3 hours', 'Tomorrow', 'Next week', 'Indefinitely']);
    expect(menu.at(-1)?.snoozedUntil).toBe(INDEFINITE_SNOOZE_UNTIL);
    expect(new Date(menu[2]!.snoozedUntil).getHours()).toBe(9);
  });

  it('names the time of day for a wake later today, and keeps one row per minute', () => {
    const now = new Date(2026, 2, 9, 15, 0);
    const menu = resolveSnoozePresets(now, { formatTime: time, presets: [{ kind: 'after', minutes: 180 }, { kind: 'at', day: 'today', time: '18:00' }] });
    expect(menu.map((p) => p.label)).toEqual(['In 3 hours', 'Indefinitely']);
    const morning = resolveSnoozePresets(new Date(2026, 2, 9, 7, 0), { formatTime: time, presets: [{ kind: 'at', day: 'today', time: '10:00' }] });
    expect(morning[0]!.label).toBe('This morning');
  });

  it('starts a duration again from the moment it is picked', () => {
    const shown = resolveSnoozePresets(new Date(2026, 2, 9, 10, 0), { formatTime: time });
    const picked = pickSnoozePreset({ shown, id: 'after:60', now: new Date(2026, 2, 9, 10, 30) });
    expect(new Date(picked!.snoozedUntil).getHours()).toBe(11);
    expect(new Date(picked!.snoozedUntil).getMinutes()).toBe(30);
    expect(pickSnoozePreset({ shown, id: 'at:today:18:00', now: new Date(2026, 2, 9, 19, 0) })).toBeUndefined();
  });

  it('says how long until a wake in the fewest characters', () => {
    expect(snoozeWakeLabel('2026-03-09T12:45:00.000Z', { now: NOW })).toBe('45m');
    expect(snoozeWakeLabel(LATER, { now: NOW })).toBe('3h');
    expect(snoozeWakeLabel('2026-03-11T12:00:00.000Z', { now: NOW })).toBe('2d');
    expect(snoozeWakeLabel(INDEFINITE_SNOOZE_UNTIL, { now: NOW })).toBe('∞');
    expect(snoozeWakeLabel(SNOOZED, { now: NOW })).toBe('now');
    expect(at(NOW).getTime()).toBeGreaterThan(0);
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
