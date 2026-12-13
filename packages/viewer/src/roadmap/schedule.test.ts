/** The Schedule and Ranked looks (VAN-3166): what a drag will do, the rails, the lanes, the phone, your move, and the surface's switch and sheet. */
import { describe, expect, test } from 'bun:test';
import type { ScheduleData, ScheduleProgram } from '@vantage/layout/core';
import { ROADMAP_FIXTURE } from '../../../layout/src/roadmap/fixture.ts';
import { SCHEDULE_FIXTURE } from '../../../layout/src/roadmap/schedule-fixture.ts';
import { frame, withDom } from '../test-dom.ts';
import { dropCard, dropLine } from './drag.ts';
import { railsOf } from './ranked.ts';
import type { RoadmapSource } from './source.ts';

withDom();

const shop = SCHEDULE_FIXTURE.programs[0]!;
const order = shop.lanes[0]!;
const free = shop.lanes[1]!;
const { held: _held, ...open } = free;
const unheld: ScheduleProgram = { ...shop, lanes: [order, open] };

describe('a drag on the schedule', () => {
  test('along its lane it writes the place, says when the card starts, and which cards move later', () => {
    const d = dropCard(shop, 'SW-14', order, 0);
    expect(d).toMatchObject({ kind: 'place', key: 'SW-14', place: { before: 'SW-13' } });
    // Nothing goes ahead of the card at work: it lands next.
    expect(d.says).toContain('starts in 20 m, not 2 h 20 m');
    expect(d.says).toContain('SW-13 moves 45 m later');
  });

  test('onto a free slot a card is refused, and a line from the tray is refused while the limit holds the slot', () => {
    expect(dropCard(shop, 'SW-13', free, 0).kind).toBe('refused');
    const held = dropLine(shop, shop.tray[0]!, free);
    expect(held).toMatchObject({ kind: 'refused' });
    expect(held.says).toContain('one chain until the audit lifts');
  });

  test('a line dropped on a free slot the limit leaves open hands it out as an order that waits on it', () => {
    const d = dropLine(unheld, shop.tray[0]!, unheld.lanes[1]!);
    expect(d).toMatchObject({ kind: 'handout', orders: 'shop/orders', goal: 'SW-50', title: 'Build Search finds products' });
    expect(d.says).toContain('SW-51 (Index the catalog)');
  });

  test('a card at work stays on its lane', () => {
    const other: ScheduleProgram = { ...shop, lanes: [order, { ...order, id: 'order:SW-60', key: 'SW-60', title: 'Gift cards', cards: [] }] };
    expect(dropCard(other, 'SW-12', other.lanes[1]!, 0).kind).toBe('refused');
    expect(dropCard(other, 'SW-13', other.lanes[1]!, 0)).toMatchObject({ kind: 'goal', key: 'SW-13', from: 'SW-40', to: 'SW-60' });
  });
});

describe('the rails of Ranked', () => {
  test('join an item to what it waits on, red where it is ranked ahead of it', () => {
    const c = shop.cards;
    expect(railsOf([c['SW-12']!, c['SW-13']!, c['SW-14']!])).toEqual([
      { from: 1, to: 0, ahead: false },
      { from: 2, to: 1, ahead: false },
    ]);
    expect(railsOf([c['SW-13']!, c['SW-12']!])).toEqual([{ from: 0, to: 1, ahead: true }]);
  });
});

describe('the schedule drawn', () => {
  const draw = async (phone: boolean) => {
    const { renderSchedule } = await import('./schedule.ts');
    return renderSchedule({ data: SCHEDULE_FIXTURE, phone, now: Date.parse(SCHEDULE_FIXTURE.now), open: () => undefined });
  };

  test('on a laptop each slot is a lane: cards in order from now, the done strip, the held slot, the tray, and the folded program', async () => {
    const el = await draw(false);
    const lanes = [...el.querySelectorAll<HTMLElement>('.sc-track')];
    expect(lanes.map((l) => l.dataset['lane'])).toEqual(['order:SW-40', 'free:1']);
    const cards = [...lanes[0]!.querySelectorAll<HTMLElement>('.sc-card')];
    expect(cards.map((c) => c.dataset['key'])).toEqual(['SW-12', 'SW-13', 'SW-14']);
    // Each card is as wide as its likely time, and never narrower than its words.
    expect(cards[1]!.style.width).toBe(`${120 * 4 - 8}px`);
    expect(cards[0]!.classList.contains('stuck')).toBe(true);
    expect(cards[1]!.textContent).toContain('waits on SW-12 · frees 1');
    expect(el.querySelector('.sc-done')!.textContent).toContain('Shipped · v1.4.0');
    expect(el.querySelector('.sc-free.held')!.textContent).toContain('one chain until the audit lifts');
    expect(el.querySelector('.sc-line-card')!.textContent).toContain('First: #4 SW-51');
    expect(el.querySelector('.sc-fold')!.textContent).toContain('3 open');
  });

  test('on a phone each lane stacks as its card at work and the next two, then the tray', async () => {
    const el = await draw(true);
    expect(el.classList.contains('sc-phone')).toBe(true);
    expect(el.querySelectorAll('.sc-card')).toHaveLength(3);
    expect(el.querySelector('.sc-line-card')).not.toBeNull();
  });

  test('your move lists each gate with its act, and a stuck builder with a nudge', async () => {
    const { renderMoves } = await import('./moves.ts');
    const sent: string[] = [];
    const el = renderMoves(SCHEDULE_FIXTURE.moves, { nudge: async (run, key) => (sent.push(`${run} ${key}`), undefined) });
    expect(el.querySelector('a.sc-act')!.textContent).toBe('Answer');
    el.querySelector<HTMLButtonElement>('button.sc-act')!.click();
    await frame();
    expect(sent).toEqual(['run-1 SW-12']);
  });
});

describe('the surface on its schedule', () => {
  const source = (): RoadmapSource & { asked: string[] } => {
    const asked: string[] = [];
    return {
      asked,
      read: async () => ROADMAP_FIXTURE,
      one: async (key) => (asked.push(key), ROADMAP_FIXTURE),
      schedule: async (): Promise<ScheduleData> => SCHEDULE_FIXTURE,
      place: async () => undefined,
      date: async () => undefined,
    };
  };

  test('opens on the Schedule under the pinned bar, switches to Ranked, and a card opens its sheet', async () => {
    const { RoadmapSurface } = await import('./surface.ts');
    const src = source();
    const looks: string[] = [];
    const s = new RoadmapSurface(src, { look: 'schedule', onLook: (l) => looks.push(l) });
    document.body.append(s.el);
    await s.load();
    expect(s.el.firstElementChild!.classList.contains('rm-bar')).toBe(true);
    expect(s.el.querySelector('.rm-seg [aria-pressed="true"]')!.textContent).toBe('Schedule');
    expect(s.el.querySelector('.rm-error')!.textContent).toBe('');
    expect(s.el.querySelector('.rm-fresh')!.textContent).toContain('1 builder at work · 1 looks stuck');
    expect(s.el.querySelector('.sc-yours')).not.toBeNull();
    s.el.querySelector<HTMLElement>('.sc-card[data-key="SW-13"]')!.click();
    expect(s.el.querySelector('.rm-sheet')!.textContent).toContain('#2 in its program');
    await frame();
    expect(src.asked).toEqual(['SW-13']);
    s.el.querySelector<HTMLButtonElement>('.rm-seg button:nth-child(2)')!.click();
    await frame();
    expect(looks).toEqual(['ranked']);
    expect(s.el.querySelectorAll('.rk-row:not(.rk-cols)')).toHaveLength(5);
    s.el.remove();
  });
});
