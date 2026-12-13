/** A card at work against its size: on time, past its likely time, and past its late time. */
import { describe, expect, test } from 'bun:test';
import type { ScheduleCard } from '@vantage/layout/core';
import { SCHEDULE_FIXTURE } from '../../../layout/src/roadmap/schedule-fixture.ts';
import { withDom } from '../test-dom.ts';
import { liveWords, scheduleCard } from './schedule-card.ts';

withDom();

const since = Date.parse('2026-03-02T13:00:00.000Z');
const base = SCHEDULE_FIXTURE.programs[0]!.cards['SW-12']!;
const card: ScheduleCard = { ...base, time: { likely: 20, late: 40, from: 'agent' }, live: { since: new Date(since).toISOString(), heard: new Date(since).toISOString(), quiet: 0, stuck: false } };
const at = (minutes: number): number => since + minutes * 60_000;

describe('a card at work', () => {
  test('under its likely time the bar is on pace, with the tick at likely', () => {
    const w = liveWords(card, at(10))!;
    expect(w).toMatchObject({ pace: 'on', fill: 0.25, tick: 0.5, worked: 'At work 10 m of a likely 20 m' });
  });

  test('past its likely time it is over, and says by how much', () => {
    const w = liveWords(card, at(29))!;
    expect(w.pace).toBe('over');
    expect(w.worked).toBe('At work 29 m, 9 m past its likely 20 m');
  });

  test('past its late time the bar is full and late', () => {
    const w = liveWords(card, at(48))!;
    expect(w).toMatchObject({ pace: 'late', fill: 1, worked: 'At work 48 m, 8 m past its late 40 m' });
  });

  test('the card draws its pace on the bar and its words', () => {
    const el = scheduleCard(card, { open: () => {}, now: at(29) });
    expect(el.querySelector('.sc-bar')!.className).toBe('sc-bar over');
    expect((el.querySelector('.sc-likely') as HTMLElement).style.left).toBe('50%');
    expect(el.querySelector('.sc-line.over')!.textContent).toContain('past its likely');
  });
});
