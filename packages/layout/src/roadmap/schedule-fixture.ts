/**
 * A schedule from the fixture world, for tests and the export's goldens:
 * the shop's program with one order at work, a free slot its limit holds,
 * and a line in its tray, one of its items a bug; two initiatives, one an
 * order carries; payments folded with no builder.
 */
import type { ScheduleCard, ScheduleData, ScheduleTime } from './schedule.ts';

const NOW = '2026-03-02T15:00:00.000Z';
const S: ScheduleTime = { likely: 45, late: 90, from: 'agent' };
const M: ScheduleTime = { likely: 120, late: 200, from: 'clock' };

const card = (key: string, title: string, rank: number, start: number, time: ScheduleTime, extra: Partial<ScheduleCard> = {}): ScheduleCard => ({
  key,
  title,
  url: `/w/shop/work/${key}`,
  kind: 'shop/work',
  rank,
  size: time === S ? 'S' : 'M',
  time,
  state: 'ready',
  stateText: 'Ready',
  class: 'not-started',
  horizon: 'now',
  stream: 'SW-40',
  waitsOn: [],
  frees: 0,
  critical: false,
  start,
  end: start + time.likely,
  lateEnd: start + time.late,
  ...extra,
});

export const SCHEDULE_FIXTURE: ScheduleData = {
  now: NOW,
  times: 'Times are agent time where five or more runs were timed, else clock time, marked *.',
  moves: [
    { act: 'answer', key: 'SW-21', title: 'Pick the card processor', url: '/w/shop/work/SW-21', says: 'Asks which processor the shop uses' },
    { act: 'nudge', key: 'SW-12', title: 'Cart keeps its items', url: '/w/shop/work/SW-12', says: 'Quiet 41 m, past its size', run: 'run-1' },
  ],
  programs: [
    {
      id: 'shop',
      name: 'Shop',
      url: '/w/shop',
      open: 6,
      cap: 2,
      why: 'one chain until the audit lifts',
      steer: true,
      orders: 'shop/orders',
      folded: false,
      more: 0,
      order: ['SW-12', 'SW-13', 'SW-14', 'SW-51', 'SW-52'],
      lanes: [
        {
          id: 'order:SW-40',
          kind: 'order',
          key: 'SW-40',
          title: 'Checkout before the sale',
          url: '/w/shop/work/SW-40',
          builder: { run: 'run-1', name: 'Checkout builder', heard: '2026-03-02T14:19:00.000Z', live: true },
          cards: ['SW-12', 'SW-13', 'SW-14'],
          done: [{ key: 'SW-11', title: 'Cart page loads', url: '/w/shop/work/SW-11', release: 'v1.4.0' }],
          likely: 185,
          late: 300,
          order: 'SW-40',
        },
        { id: 'free:1', kind: 'free', title: 'Free slot', cards: [], done: [], likely: 0, late: 0, held: 'The limit runs 2 builders at once: one chain until the audit lifts.' },
      ],
      streams: [
        { key: 'SW-40', title: 'Checkout before the sale', url: '/w/shop/work/SW-40', horizon: 'now', open: 3, shipped: 2, recent: [{ key: 'SW-11', title: 'Cart page loads', url: '/w/shop/work/SW-11', at: '2026-03-02T11:00:00.000Z' }, { key: 'SW-10', title: 'Cart holds one item', url: '/w/shop/work/SW-10', at: '2026-02-27T16:00:00.000Z' }], order: { key: 'SW-40', title: 'Checkout before the sale', url: '/w/shop/work/SW-40' } },
        { key: 'SW-50', title: 'Search finds products', url: '/w/shop/work/SW-50', horizon: 'next', open: 2, shipped: 0, recent: [] },
      ],
      tray: [{ key: 'SW-50', title: 'Search finds products', url: '/w/shop/work/SW-50', horizon: 'next', open: 2, likely: 90, atRest: 0, first: { key: 'SW-51', title: 'Index the catalog', rank: 4, url: '/w/shop/work/SW-51' }, frees: 1 }],
      shipped: [],
      cards: {
        'SW-12': card('SW-12', 'Cart keeps its items', 1, 0, S, { state: 'building', stateText: 'Building', class: 'in-progress', end: 20, lateEnd: 65, lane: 'order:SW-40', frees: 1, critical: true, live: { since: '2026-03-02T13:50:00.000Z', heard: '2026-03-02T14:19:00.000Z', quiet: 41, stuck: true } }),
        'SW-13': card('SW-13', 'Pay with a saved card', 2, 20, M, { lane: 'order:SW-40', waitsOn: ['SW-12'], frees: 1, critical: true }),
        'SW-14': card('SW-14', 'Receipt by email', 3, 140, S, { lane: 'order:SW-40', waitsOn: ['SW-13'] }),
        'SW-51': card('SW-51', 'Index the catalog', 4, 0, S, { stream: 'SW-50', horizon: 'next', frees: 1 }),
        'SW-52': card('SW-52', 'Search box on every page', 5, 45, S, { stream: 'SW-50', horizon: 'next', waitsOn: ['SW-51'], kind: 'shop/bugs' }),
      },
    },
    { id: 'payments', name: 'Payments', open: 3, steer: true, folded: true, more: 0, order: [], lanes: [], tray: [], streams: [], shipped: [{ key: 'PAY-7', title: 'Refunds settle nightly' }], cards: {} },
  ],
};
