/** One lane of runs (VAN-5059 point 8): Today's day, Builders, an item, and the Runs widget draw the same runs as the same marks. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { LaneRun, ScheduleData } from '@vantage/layout/core';
import { laneScale, runLane, wordsWide } from '@vantage/layout/run-lane';
import { RULES } from '@vantage/layout/style';
import { SCHEDULE_FIXTURE } from '../../../layout/src/roadmap/schedule-fixture.ts';
import type { Activity } from '../../../hub/src/day/activity.ts';
import type { RunsShown } from '../../../hub/src/web/item-model.ts';
import { renderSchedule } from '../../../viewer/src/roadmap/schedule.ts';
import { withDom } from '../testing/dom.ts';
import { drawIn } from '../testing/frame.tsx';
import { agentsLane } from '../views/day-agents.tsx';
import type { LaneIn } from '../views/day-lane.ts';
import { Runs } from '../views/item-runs.tsx';
import { RunsWidget } from '../widgets/instruments.tsx';

withDom();

const FROM = '2026-01-02T08:00:00.000Z';
const TO = '2026-01-02T12:00:00.000Z';
const RUNS: readonly LaneRun[] = [
  { id: 'run:a', title: 'shop on laptop-1', key: 'SW-1', href: '/runs/a', state: 'finished', start: FROM, end: '2026-01-02T09:00:00.000Z' },
  { id: 'run:b', title: 'shop on laptop-2', key: 'SW-2', href: '/runs/b', state: 'stopped', start: '2026-01-02T09:00:00.000Z', end: '2026-01-02T11:00:00.000Z' },
  { id: 'run:c', title: 'yard on build-box', key: 'SW-3', href: '/runs/c', state: 'working', start: '2026-01-02T10:00:00.000Z', end: TO },
];

/** The test browser lays nothing out: a lane that fits its room reads this width. */
const ROOM = 400;

/** Each bar of each lane in `root`: its run, state, row, words, and where it starts and how long it is as shares of its lane. */
function marks(root: ParentNode): unknown[] {
  const share = (n: string, of: string): number => Math.round((parseFloat(n) / parseFloat(of)) * 100) / 100;
  return [...root.querySelectorAll<HTMLElement>('.rl')].map((lane) => [...lane.querySelectorAll<HTMLElement>('[data-run]')].map((b) => [b.dataset['run'], b.dataset['state'], b.style.top, b.getAttribute('aria-label'), share(b.style.left, lane.style.width), share(b.style.width, lane.style.width)]));
}

describe('one lane of runs', () => {
  let clientWidth: PropertyDescriptor | undefined;
  beforeAll(() => {
    clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => ROOM });
  });
  afterAll(() => clientWidth && Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth));

  test('Today, Builders, an item, and the Runs widget draw the same runs as the same marks', () => {
    const span = Date.parse(TO) - Date.parse(FROM);
    const width = ROOM;
    const l: LaneIn = { x: (m) => (m / (span / 60_000)) * width, min: (at) => (Date.parse(at) - Date.parse(FROM)) / 60_000, nowAt: undefined, now: undefined, width, mark: () => ({}), clock: (at) => at, date: (at) => at, weekday: (at) => at, early: () => false, photos: new Map() };
    const acts: Activity[] = RUNS.map((r) => ({ id: r.id, kind: 'run', at: r.start, end: r.end, title: r.title, who: [], key: r.key!, href: r.href!, run: r.state }));
    const today = marks(drawIn(<>{agentsLane({ runs: acts, made: [], pulse: undefined, l })}</>).container);

    const shop = SCHEDULE_FIXTURE.programs[0]!;
    const data: ScheduleData = { ...SCHEDULE_FIXTURE, now: TO, programs: [{ ...shop, lanes: shop.lanes.map((x, i) => (i ? x : { ...x, today: RUNS })) }] };
    const builders = marks(renderSchedule({ data, phone: false, shippedOpen: true, now: Date.parse(TO), open: () => undefined }));

    const p: RunsShown = { api: '/api/v1/items/SW-1', rounds: [], total: 0, live: null, author: false, lane: { runs: RUNS, from: FROM, to: TO } };
    const item = marks(drawIn(<Runs p={p} />).container);
    const widget = marks(drawIn(<RunsWidget data={{ runs: RUNS, from: FROM, to: TO }} size="m" />).container);

    expect(today).toEqual([
      [
        ['run:c', 'working', '4px', 'yard on build-box on SW-3, working', 0.5, 0.5],
        ['run:b', 'stopped', '28px', 'shop on laptop-2 on SW-2, stopped before it finished', 0.25, 0.5],
        ['run:a', 'finished', '4px', 'shop on laptop-1 on SW-1, done', 0, 0.25],
      ],
    ]);
    for (const other of [item, widget]) expect(other).toEqual(today);
    // The Builders card is narrower, so words that share a row on a wide lane take one more there; all else is the same.
    const unrowed = (lanes: unknown[]) => (lanes as unknown[][][]).map((lane) => lane.map((m) => m.toSpliced(2, 1)));
    expect(unrowed(builders)).toEqual(unrowed(today));
  });

  test('no mark covers a line\u2019s words, and a line too short for them says them past its mark', () => {
    const at = (m: number): string => new Date(Date.parse(FROM) + m * 60_000).toISOString();
    const shipped = (m: number) => ({ at: at(m), kind: 'shipped', words: 'Shipped' }) as const;
    const run = (id: string, a: number, b: number, moments: LaneRun['moments']): LaneRun => ({ id, title: 'The till takes a card at the door', key: 'SW-9', state: 'finished', ended: 'shipped', start: at(a), end: at(b), moments: moments! });
    const k = RULES.roadmap.runLane;
    for (const r of [run('short', 0, 10, [shipped(8), shipped(10)]), run('middle', 0, 200, [shipped(110)]), run('long', 0, 240, [shipped(238)])]) {
      const [m] = runLane([r], laneScale(FROM, TO, ROOM), undefined, ROOM).marks;
      const l = m!.left + m!.words.left;
      expect(m!.words.width).toBeGreaterThan(k.title);
      expect(l + m!.words.width).toBeLessThanOrEqual(ROOM);
      expect(m!.moments).toHaveLength(1);
      for (const o of m!.moments) expect(o.x + k.mark / 2 <= l || o.x - k.mark / 2 >= l + Math.min(m!.words.width, wordsWide(r))).toBe(true);
    }
  });
});
