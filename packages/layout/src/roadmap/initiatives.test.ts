import { describe, expect, test } from 'bun:test';
import { chainTo, inMiddle, orderPlan, partsOf, runOf, standingOf, waitedBy, waitsOutside, workLeft } from './initiatives.ts';
import { SCHEDULE_FIXTURE } from './schedule-fixture.ts';
import type { ScheduleProgram } from './schedule.ts';

const shop = SCHEDULE_FIXTURE.programs[0]!;

describe('an initiative on Orchestrate (VAN-3180, VAN-5063)', () => {
  test('its parts run with the one at work first, then each after what it waits on', () => {
    expect(runOf(shop, 'SW-40').map((c) => c.key)).toEqual(['SW-12', 'SW-13', 'SW-14']);
    expect(runOf(shop, 'SW-50').map((c) => c.key)).toEqual(['SW-51', 'SW-52']);
  });

  test('a wait inside the initiative outranks the plan, so a part never runs before what it waits on', () => {
    const swapped: ScheduleProgram = { ...shop, cards: { ...shop.cards, 'SW-52': { ...shop.cards['SW-52']!, start: 0, rank: 1 }, 'SW-51': { ...shop.cards['SW-51']!, start: 30, rank: 2 } } };
    expect(runOf(swapped, 'SW-50').map((c) => c.key)).toEqual(['SW-51', 'SW-52']);
  });

  test('a part in the middle starts from the top, with every open part before it that no builder holds', () => {
    expect(inMiddle(shop, 'SW-51')).toBe(false);
    expect(inMiddle(shop, 'SW-52')).toBe(true);
    expect(chainTo(shop, 'SW-52').map((c) => c.key)).toEqual(['SW-51', 'SW-52']);
    expect(chainTo(shop, 'SW-14').map((c) => c.key)).toEqual(['SW-13', 'SW-14']);
  });

  test('it says how it stands, what is left, and its parts done of the total', () => {
    expect(standingOf(runOf(shop, 'SW-40')).word).toBe('Moving');
    expect(standingOf(runOf(shop, 'SW-50')).word).toBe('Not started');
    // A person on the initiative itself moves it, though no part has started.
    expect(standingOf(runOf(shop, 'SW-50'), { held: true, started: true }).word).toBe('Moving');
    expect(workLeft(runOf(shop, 'SW-50'))).toEqual({ likely: 90, late: 180 });
    expect(partsOf(shop.streams[0]!, runOf(shop, 'SW-40'))).toEqual({ done: 2, total: 5 });
  });

  test('a first part that waits on another initiative blocks it, and both sides name the wait', () => {
    const p: ScheduleProgram = { ...shop, cards: { ...shop.cards, 'SW-51': { ...shop.cards['SW-51']!, waitsOn: ['SW-14'] } } };
    const d = { ...SCHEDULE_FIXTURE, programs: [p] };
    expect(standingOf(runOf(p, 'SW-50')).word).toBe('Blocked');
    expect(waitsOutside(d, p, 'SW-50')).toEqual([{ part: 'SW-51', key: 'SW-14', title: 'Receipt by email', url: '/w/shop/work/SW-14', stream: 'SW-40' }]);
    expect(waitedBy(d, 'SW-40')).toEqual([{ part: 'SW-14', key: 'SW-51', title: 'Index the catalog', url: '/w/shop/work/SW-51', stream: 'SW-50' }]);
  });

  test('ordering an initiative whole opens one order whose goal is the initiative', () => {
    const plan = orderPlan(SCHEDULE_FIXTURE, shop, 'SW-50')!;
    expect(plan.parts.map((c) => c.key)).toEqual(['SW-51', 'SW-52']);
    expect(plan.likely).toBe(90);
    expect(plan.ask).toEqual({ orders: 'shop/orders', title: 'Build Search finds products', goals: ['SW-50'] });
  });

  test('a start from the top orders every part up to the one asked, in order', () => {
    expect(orderPlan(SCHEDULE_FIXTURE, shop, 'SW-50', 'SW-52')!.ask).toEqual({ orders: 'shop/orders', title: 'Build Search finds products up to SW-52', goals: ['SW-51', 'SW-52'] });
  });

  test('an initiative an order carries opens no second order, and says which one carries it', () => {
    const plan = orderPlan(SCHEDULE_FIXTURE, shop, 'SW-40')!;
    expect(plan.ask).toBeUndefined();
    expect(plan.why).toContain('SW-40 (Checkout before the sale) carries work of this epic');
  });
});
