/**
 * The Agents lane's pulse (VANW-1378): a bar a minute where the hour is
 * open, minutes sharing a bar where it is folded, each bar as tall as its
 * events, and each a mark that names what worked in it.
 */
import { describe, expect, test } from 'bun:test';
import type { DayPulse } from '../../../hub/src/day/pulse-model.ts';
import { withDom } from '../testing/dom.ts';
import { drawIn } from '../testing/frame.tsx';
import type { LaneIn } from './day-lane.ts';
import { pulseBars, pulseMark, pulseStrip } from './day-pulse.tsx';
import { callsSlim } from './day-slim.tsx';
import type { Activity } from '../../../hub/src/day/activity.ts';

withDom();

/** Midnight of the drawn day, in minutes since the epoch. */
const DAY = Date.parse('2026-12-17T00:00:00Z') / 60_000;
const SOURCES = [
  { id: 'run:a', title: 'Cache the prices', href: '/runs/a' },
  { id: 'conversation:b', title: 'Plan the week', href: '/sprout/b' },
];

/** An axis with 9 AM open, 3 pixels a minute, and every other hour folded to 6 pixels. */
function lane(marked: [string, unknown[], string][] = []): LaneIn {
  const x = (m: number): number => (m < 540 ? (m / 540) * 6 : m < 600 ? 6 + (m - 540) * 3 : 186 + ((m - 600) / 840) * 6);
  return { x, min: (at) => (Date.parse(at) / 60_000) - DAY, nowAt: undefined, now: undefined, width: 192, clock: (at) => at.slice(11, 16), date: (at) => at.slice(5, 10), weekday: () => 'Thu', early: () => false, photos: new Map(), mark: (id, items, label) => (marked.push([id, [...items], label]), { 'data-mark': id, 'aria-label': label }) };
}

describe("the agents' pulse", () => {
  test('an open hour draws a bar a minute; a folded one shares bars, each as tall as its busiest minute', () => {
    const pulse: DayPulse = { bins: [[DAY + 545, 4, [0], [4]], [DAY + 546, 2, [0, 1], [1, 1]], [DAY + 100, 1, [1], [1]], [DAY + 101, 7, [1], [7]]], sources: SOURCES };
    const bars = pulseBars({ ...pulse, bins: [...pulse.bins].sort((a, b) => a[0] - b[0]) }, lane());
    expect(bars.map((b) => [b.from - DAY, b.to - DAY, b.events, b.sources.map((s) => s.id)])).toEqual([
      [100, 102, 7, ['conversation:b']],
      [545, 546, 4, ['run:a']],
      [546, 547, 2, ['run:a', 'conversation:b']],
    ]);
    expect(bars[1]!.x).toBe(21);
  });

  test('each bar is a mark that names its time, its events, and what worked in it, and its height follows its events', () => {
    const marked: [string, unknown[], string][] = [];
    const l = lane(marked);
    const bars = pulseBars({ bins: [[DAY + 545, 4, [0], [4]], [DAY + 546, 2, [0, 1], [1, 1]]], sources: SOURCES }, l);
    const { container } = drawIn(<>{pulseStrip({ bars, l, top: 0 })}</>);
    const rects = [...container.querySelectorAll('rect')];
    expect(rects.map((r) => [r.getAttribute('height'), r.getAttribute('tabindex'), r.getAttribute('aria-label')])).toEqual([
      ['12', '-1', '09:05: 4 agent events, 1 run or conversation'],
      ['6', '0', '09:06: 2 agent events, 2 runs and conversations'],
    ]);
    expect(marked.map(([id, items]) => [pulseMark(id), (items as { title: string; href: string }[]).map((a) => [a.title, a.href])])).toEqual([
      [{ from: DAY + 545, to: DAY + 546 }, [['Cache the prices', '/runs/a']]],
      [{ from: DAY + 546, to: DAY + 547 }, [['Cache the prices', '/runs/a'], ['Plan the week', '/sprout/b']]],
    ]);
    expect(pulseMark('run:a')).toBeUndefined();
  });
});

test('a Calls lane on one line folds the calls that crowd each other, and never folds one still owed a call into them', () => {
  const call = (id: string, at: string, how: 'took' | 'missed', owed?: true): Activity => ({ id, kind: 'phone', at: `2026-12-17T${at}:00Z`, title: id, who: [], phone: { line: 'q', how, ...(owed ? { owed } : {}) } }) as unknown as Activity;
  const marked: [string, unknown[], string][] = [];
  drawIn(<>{callsSlim({ calls: [call('a', '09:01', 'took'), call('b', '09:02', 'missed', true), call('c', '09:03', 'took'), call('d', '09:04', 'took')], l: lane(marked) })}</>);
  expect(marked.map(([, items, label]) => [(items as Activity[]).map((a) => a.id), label])).toEqual([
    [['a', 'c', 'd'], '3 you took, 09:01 to 09:04'],
    [['b'], 'b, still owed a call, 09:02'],
  ]);
});
