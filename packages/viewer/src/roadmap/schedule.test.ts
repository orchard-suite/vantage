/** The Schedule and Ranked looks (VAN-3166): what a drag or a click will write, and the rails of Ranked. */
import { expect, test } from 'bun:test';
import { builderCount, type ScheduleData, type ScheduleProgram } from '@vantage/layout/core';
import { SCHEDULE_FIXTURE } from '../../../layout/src/roadmap/schedule-fixture.ts';
import { withDom } from '../test-dom.ts';
import { dropCard, dropLine } from './drag.ts';
import { railsOf } from './ranked.ts';

withDom();

const shop = SCHEDULE_FIXTURE.programs[0]!;
const order = shop.lanes[0]!;
const free = shop.lanes[1]!;
const { held: _held, ...open } = free;
const unheld: ScheduleProgram = { ...shop, lanes: [order, open] };

test('a drag along a lane writes the place and says when the card starts and which cards move later; a card at work stays on its lane', () => {
  const d = dropCard(shop, 'SW-14', order, 0);
  expect(d).toMatchObject({ kind: 'place', key: 'SW-14', place: { before: 'SW-13' } });
  // Nothing goes ahead of the card at work: it lands next.
  expect(d.says).toContain('starts in 20 m, not 2 h 20 m');
  expect(d.says).toContain('SW-13 moves 45 m later');
  const other: ScheduleProgram = { ...shop, lanes: [order, { ...order, id: 'order:SW-60', key: 'SW-60', title: 'Gift cards', cards: [] }] };
  expect(dropCard(other, 'SW-12', other.lanes[1]!, 0).kind).toBe('refused');
  expect(dropCard(other, 'SW-13', other.lanes[1]!, 0)).toMatchObject({ kind: 'goal', key: 'SW-13', from: 'SW-40', to: 'SW-60' });
});

test('a drop on a free slot opens an order only where the limit leaves room, and any lane with an order takes a card', () => {
  for (const d of [dropCard(shop, 'SW-13', free, 0), dropLine(shop, shop.tray[0]!, free)]) {
    expect(d).toMatchObject({ kind: 'refused' });
    expect(d.says).toContain('one chain until the audit lifts');
  }
  const { stream: _stream, ...alone } = unheld.cards['SW-13']!;
  const loose: ScheduleProgram = { ...unheld, cards: { ...unheld.cards, 'SW-13': alone } };
  expect(dropCard(loose, 'SW-13', loose.lanes[1]!, 0)).toMatchObject({ kind: 'handout', orders: 'shop/orders', goals: ['SW-13'], from: 'SW-40', title: `Build ${shop.cards['SW-13']!.title}` });
  // A part in the middle of an initiative never orders alone: it opens the start from the top (VAN-5063).
  expect(dropCard(unheld, 'SW-51', unheld.lanes[1]!, 0)).toMatchObject({ kind: 'handout', goals: ['SW-51'] });
  expect(dropCard(unheld, 'SW-52', unheld.lanes[1]!, 0)).toMatchObject({ kind: 'start', key: 'SW-52', stream: 'SW-50' });
  expect(dropCard(unheld, 'SW-13', unheld.lanes[1]!, 0)).toMatchObject({ kind: 'start', key: 'SW-13', stream: 'SW-40' });
  const line = dropLine(unheld, shop.tray[0]!, unheld.lanes[1]!);
  expect(line).toMatchObject({ kind: 'handout', orders: 'shop/orders', goals: ['SW-50'], title: 'Build Search finds products' });
  expect(line.says).toContain('SW-51 (Index the catalog)');
  // A walk-in lane takes a card as a planned order does; a lane with no order to write to refuses it.
  const walkIn: ScheduleProgram = { ...shop, lanes: [order, { ...order, id: 'run:w', kind: 'walk-in', key: 'SW-61', title: 'Walk-in: Fix the cart', cards: [] }] };
  expect(dropCard(walkIn, 'SW-13', walkIn.lanes[1]!, 0)).toMatchObject({ kind: 'goal', key: 'SW-13', from: 'SW-40', to: 'SW-61' });
  const { key: _key, ...unfiled } = order;
  const none: ScheduleProgram = { ...shop, lanes: [order, { ...unfiled, id: 'run:x', kind: 'walk-in', title: 'Fix the cart', cards: [] }] };
  expect(dropCard(none, 'SW-13', none.lanes[1]!, 0)).toMatchObject({ kind: 'refused' });
});

test('a click hands a line out once and never opens its item, and a drop on a Ranked row writes the place', async () => {
  const { renderDock, renderSchedule } = await import('./schedule.ts');
  const handed: string[] = [];
  const opened: string[] = [];
  const data: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [unheld, ...SCHEDULE_FIXTURE.programs.slice(1)] };
  const host = { data, phone: false, now: Date.parse(data.now), open: (k: string) => void opened.push(k), hand: (d: { goals: readonly string[] }) => void handed.push(...d.goals) };
  const slot = renderSchedule(host).querySelector<HTMLElement>('.sc-free.open')!;
  slot.querySelector<HTMLButtonElement>('.sc-free-pick')!.click();
  slot.querySelector<HTMLButtonElement>('.sc-pick-line')!.click();
  const button = renderDock(host)!.querySelector<HTMLButtonElement>('.sc-hand')!;
  button.click();
  expect([handed, opened, button.disabled]).toEqual([['SW-50', 'SW-50'], [], true]);

  const { renderRanked } = await import('./ranked.ts');
  const placed: unknown[] = [];
  const picks = { has: () => false, set: () => undefined, watch: () => () => undefined };
  const rows = [...renderRanked({ data: SCHEDULE_FIXTURE, kind: 'shop/work', picks, open: () => undefined, place: (k, horizon, place) => placed.push([k, horizon, place]) }).querySelectorAll<HTMLElement>('.rk-row:not(.rk-cols)')];
  expect(rows.map((r) => r.dataset['key'])).toEqual(['SW-12', 'SW-13', 'SW-14', 'SW-51']);
  const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown; offsetY: number };
  Object.assign(drop, { dataTransfer: { getData: () => 'SW-51', types: ['application/x-vantage-key'] }, offsetY: 0 });
  // The test page lays nothing out, so the row is given its height.
  Object.defineProperty(rows[1]!, 'offsetHeight', { value: 44 });
  rows[1]!.dispatchEvent(drop);
  expect(placed).toEqual([['SW-51', 'now', { before: 'SW-13' }]]);
});

test('the rails of Ranked join an item to what it waits on, red where it is ranked ahead of it, and the bar counts each builder once', () => {
  const c = shop.cards;
  expect(railsOf([c['SW-12']!, c['SW-13']!, c['SW-14']!])).toEqual([{ from: 1, to: 0, ahead: false }, { from: 2, to: 1, ahead: false }]);
  expect(railsOf([c['SW-13']!, c['SW-12']!])).toEqual([{ from: 0, to: 1, ahead: true }]);
  const twice: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [shop, { ...shop, id: 'copy', name: 'Copy' }] };
  expect([builderCount(twice).working, builderCount(twice, 'shop').working, builderCount(SCHEDULE_FIXTURE, 'nowhere').working]).toEqual([1, 1, 0]);
});
