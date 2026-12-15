/** The Schedule and Ranked looks (VAN-3166): what a drag will do, the rails, the lanes, the phone, your move, and the surface's switch and sheet. */
import { describe, expect, test } from 'bun:test';
import type { ScheduleData, ScheduleProgram } from '@vantage/layout/core';
import { ROADMAP_FIXTURE } from '../../../layout/src/roadmap/fixture.ts';
import { SCHEDULE_FIXTURE } from '../../../layout/src/roadmap/schedule-fixture.ts';
import { frame, withDom } from '../test-dom.ts';
import { dropCard, dropLine, edgeStep } from './drag.ts';
import { railsOf } from './ranked.ts';
import { SC_CSS } from './schedule-styles.ts';
import { RM_CSS } from './styles.ts';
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

  test('onto a free slot the limit holds, a card and a line from the tray are refused, and say why', () => {
    for (const d of [dropCard(shop, 'SW-13', free, 0), dropLine(shop, shop.tray[0]!, free)]) {
      expect(d).toMatchObject({ kind: 'refused' });
      expect(d.says).toContain('one chain until the audit lifts');
    }
  });

  test('a card under no initiative dropped on a free slot the limit leaves open opens an order for it, off the order it was on', () => {
    const { stream: _stream, ...alone } = unheld.cards['SW-13']!;
    const p: ScheduleProgram = { ...unheld, cards: { ...unheld.cards, 'SW-13': alone } };
    const d = dropCard(p, 'SW-13', p.lanes[1]!, 0);
    expect(d).toMatchObject({ kind: 'handout', orders: 'shop/orders', goals: ['SW-13'], from: 'SW-40', title: `Build ${shop.cards['SW-13']!.title}` });
    expect(d.says).toContain('Opening an order for SW-13');
  });

  test('the first part of an initiative starts alone, and a part in the middle opens the start from the top, never a one-item order (VAN-5063)', () => {
    expect(dropCard(unheld, 'SW-51', unheld.lanes[1]!, 0)).toMatchObject({ kind: 'handout', goals: ['SW-51'] });
    expect(dropCard(unheld, 'SW-52', unheld.lanes[1]!, 0)).toMatchObject({ kind: 'start', key: 'SW-52', stream: 'SW-50' });
    expect(dropCard(unheld, 'SW-13', unheld.lanes[1]!, 0)).toMatchObject({ kind: 'start', key: 'SW-13', stream: 'SW-40' });
  });

  test('every lane with an order takes a card: a walk-in as well as a planned order', () => {
    const walkIn: ScheduleProgram = { ...shop, lanes: [order, { ...order, id: 'run:w', kind: 'walk-in', key: 'SW-61', title: 'Walk-in: Fix the cart', cards: [] }] };
    expect(dropCard(walkIn, 'SW-13', walkIn.lanes[1]!, 0)).toMatchObject({ kind: 'goal', key: 'SW-13', from: 'SW-40', to: 'SW-61' });
    const { key: _key, ...unfiled } = order;
    const none: ScheduleProgram = { ...shop, lanes: [order, { ...unfiled, id: 'run:x', kind: 'walk-in', title: 'Fix the cart', cards: [] }] };
    expect(dropCard(none, 'SW-13', none.lanes[1]!, 0)).toMatchObject({ kind: 'refused' });
  });

  test('a line dropped on a free slot the limit leaves open hands it out as an order that waits on it', () => {
    const d = dropLine(unheld, shop.tray[0]!, unheld.lanes[1]!);
    expect(d).toMatchObject({ kind: 'handout', orders: 'shop/orders', goals: ['SW-50'], title: 'Build Search finds products' });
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

  // A phone hides the rails, and once still kept their width, so each row began a third of the way in.
  test('a phone hides them and gives their track back to the rows', () => {
    const phone = SC_CSS.slice(SC_CSS.indexOf('@media (max-width:760px)'));
    expect(phone).toContain('.rk-rails{display:none}');
    expect(phone).toContain('.rk-table{--rk-rails:0px!important}');
  });
});

describe('the schedule drawn', () => {
  const draw = async (phone: boolean) => {
    const { renderSchedule } = await import('./schedule.ts');
    return renderSchedule({ data: SCHEDULE_FIXTURE, phone, now: Date.parse(SCHEDULE_FIXTURE.now), open: () => undefined });
  };

  test('on a laptop each slot is a lane: cards in order from now, the done strip, the held slot, and the folded program; the tray is docked beside it', async () => {
    const el = await draw(false);
    const lanes = [...el.querySelectorAll<HTMLElement>('.sc-track')];
    expect(lanes.map((l) => l.dataset['lane'])).toEqual(['order:SW-40', 'free:1']);
    const cards = [...lanes[0]!.querySelectorAll<HTMLElement>('.sc-card')];
    expect(cards.map((c) => c.dataset['key'])).toEqual(['SW-12', 'SW-13', 'SW-14']);
    // Each card is as wide as its likely time, and never narrower than its words.
    expect(cards[1]!.style.width).toBe(`${120 * 4 - 8}px`);
    expect(cards[0]!.classList.contains('stuck')).toBe(true);
    expect(cards[1]!.textContent).toContain('waits on SW-12 · frees 1');
    expect(el.querySelector<HTMLElement>('.sc-done .sc-count')!.title).toContain('Shipped · v1.4.0');
    expect(el.querySelector('.sc-free.held')!.textContent).toContain('one chain until the audit lifts');
    expect(el.querySelector('.sc-line-card')).toBeNull();
    expect(el.querySelector('.sc-fold')!.textContent).toContain('3 open');
    const { renderDock } = await import('./schedule.ts');
    const dock = renderDock({ data: SCHEDULE_FIXTURE, phone: false, now: Date.parse(SCHEDULE_FIXTURE.now), open: () => undefined })!;
    expect(dock.querySelector<HTMLElement>('.sc-dsec')!.dataset['program']).toBe('shop');
    expect(dock.querySelector('.sc-line-card')!.textContent).toContain('First: #4 SW-51');
    // The limit holds the only slot: no line offers Hand out.
    expect(dock.querySelector('.sc-hand')).toBeNull();
  });

  test('a limit that names what ends it links it, in the header and on the held slot', async () => {
    const { renderSchedule } = await import('./schedule.ts');
    const until = { key: 'SW-70', title: 'The audit closes', url: 'https://hub.example/w/shop/work/SW-70' };
    const data: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [{ ...shop, until }, ...SCHEDULE_FIXTURE.programs.slice(1)] };
    const el = renderSchedule({ data, phone: false, now: Date.parse(SCHEDULE_FIXTURE.now), open: () => undefined });
    const slot = el.querySelector('.sc-free.held')!;
    expect(slot.textContent).toContain('It lifts when SW-70 (The audit closes) ends.');
    expect(slot.textContent).not.toContain('Nothing new starts here');
    expect(slot.querySelector('a')!.getAttribute('href')).toBe(until.url);
    expect(el.querySelector('.sc-limit')!.textContent).toContain('It lifts when SW-70 (The audit closes) ends.');
  });

  test('a walk-in limit shows beside the limit, counting the walk-ins at work', async () => {
    const { renderSchedule } = await import('./schedule.ts');
    const lanes = shop.lanes.map((l, n) => (n === 0 && l.builder ? { ...l, kind: 'walk-in' as const } : l));
    const data: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [{ ...shop, lanes, walkins: 2 }, ...SCHEDULE_FIXTURE.programs.slice(1)] };
    const el = renderSchedule({ data, phone: false, now: Date.parse(SCHEDULE_FIXTURE.now), open: () => undefined });
    const said = [...el.querySelectorAll('.sc-limit')].map((x) => x.textContent);
    expect(said).toContain(`Walk-ins: ${lanes[0]!.builder?.live ? 1 : 0} of 2, outside the limit`);
  });

  test('a click hands a line out: from the free slot it picks a line, and from the dock it goes to the next free slot', async () => {
    const { renderDock, renderSchedule } = await import('./schedule.ts');
    const handed: string[] = [];
    const opened: string[] = [];
    const data: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [unheld, ...SCHEDULE_FIXTURE.programs.slice(1)] };
    const host = { data, phone: false, now: Date.parse(data.now), open: (k: string) => void opened.push(k), hand: (d: { goals: readonly string[] }) => void handed.push(...d.goals) };
    const el = renderSchedule(host);
    const slot = el.querySelector<HTMLElement>('.sc-free.open')!;
    const list = slot.querySelector<HTMLElement>('.sc-pick')!;
    expect(list.hidden).toBe(true);
    slot.querySelector<HTMLButtonElement>('.sc-free-pick')!.click();
    expect(list.hidden).toBe(false);
    slot.querySelector<HTMLButtonElement>('.sc-pick-line')!.click();
    const dock = renderDock(host)!;
    const button = dock.querySelector<HTMLButtonElement>('.sc-hand')!;
    expect(button.title).toContain('SW-51 (Index the catalog)');
    button.click();
    expect(handed).toEqual(['SW-50', 'SW-50']);
    // The button hands out; it never opens the line's item.
    expect(opened).toEqual([]);
    expect(button.disabled).toBe(true);
  });

  test('the shipped column is a thin strip of counts until opened, then a chip for each item with its words on hover', async () => {
    const { renderSchedule } = await import('./schedule.ts');
    const shipped = [{ key: 'SW-9', title: 'Cart', url: '/w/shop/work/SW-9', release: 'v1.2.0' }, { key: 'SW-8', title: 'Other' }];
    const data: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [{ ...shop, shipped }, ...SCHEDULE_FIXTURE.programs.slice(1)] };
    let toggled = 0;
    const draw = (shippedOpen: boolean) => renderSchedule({ data, phone: false, now: Date.parse(data.now), open: () => undefined, shippedOpen, toggleShipped: () => void toggled++ });
    const thin = draw(false);
    expect(thin.querySelector('.sc-grid')!.classList.contains('ship-open')).toBe(false);
    // Two the program shipped and one its lane at work shipped.
    expect(thin.querySelector('.sc-shiphead')!.textContent).toBe('✓ 3');
    expect(thin.querySelector('.sc-pd .sc-count')!.textContent).toBe('✓ 2');
    expect(thin.querySelector<HTMLElement>('.sc-pd .sc-count')!.title).toContain('SW-9 Cart · Shipped · v1.2.0');
    expect(thin.querySelector('.sc-chip')).toBeNull();
    thin.querySelector<HTMLButtonElement>('.sc-shiphead')!.click();
    expect(toggled).toBe(1);
    const wide = draw(true);
    expect(wide.querySelector('.sc-grid')!.classList.contains('ship-open')).toBe(true);
    const chips = [...wide.querySelectorAll<HTMLElement>('.sc-pd .sc-chip')];
    expect(chips.map((c) => [c.textContent, c.title])).toEqual([['SW-9', 'SW-9 Cart · Shipped · v1.2.0'], ['SW-8', 'SW-8 Other · Shipped']]);
    expect((chips[0] as HTMLAnchorElement).getAttribute('href')).toBe('/w/shop/work/SW-9');
  });

  test('a drag scrolls the page only near its edge, faster the closer it gets', () => {
    expect(edgeStep(500, 0, 1000)).toBe(0);
    expect(edgeStep(990, 0, 1000)).toBeGreaterThan(edgeStep(960, 0, 1000));
    expect(edgeStep(960, 0, 1000)).toBeGreaterThan(0);
    expect(edgeStep(4, 0, 1000)).toBeLessThan(0);
  });

  // A card at work with a question and an overrun line once grew past its lane and lay over the slot below.
  test('a lane is as tall as its tallest card: cards sit in the flow of the track, never placed out of it', () => {
    const rule = (sel: string) => SC_CSS.split('}').filter((r) => r.split('{')[0]!.split(',').map((x) => x.trim()).includes(sel)).join('}');
    expect(rule('.sc-track')).toContain('display:grid');
    expect(rule('.sc-track>.sc-card')).toContain('grid-area:1/1');
    expect(rule('.sc-card')).not.toContain('position:absolute');
  });

  test('on a phone each lane stacks as its card at work and the next two, then the tray', async () => {
    const el = await draw(true);
    expect(el.classList.contains('sc-phone')).toBe(true);
    expect(el.querySelectorAll('.sc-card')).toHaveLength(3);
    expect(el.querySelector('.sc-line-card')).not.toBeNull();
  });

  test('what waits on the reader is two dots: a count opens its list, each with its act, and a stuck builder with a nudge', async () => {
    const { MovesStatus } = await import('./moves.ts');
    const sent: string[] = [];
    const st = new MovesStatus({ nudge: async (run, key) => (sent.push(`${run} ${key}`), undefined) });
    st.show(SCHEDULE_FIXTURE.moves);
    const [yours, stuck] = [...st.el.querySelectorAll<HTMLButtonElement>('.sc-dot')];
    expect(yours!.className).toBe('sc-dot warn');
    expect(stuck!.className).toBe('sc-dot bad');
    yours!.click();
    expect(st.el.querySelector('a.sc-act')!.textContent).toBe('Answer');
    stuck!.click();
    st.el.querySelector<HTMLButtonElement>('button.sc-act')!.click();
    await frame();
    expect(sent).toEqual(['run-1 SW-12']);
    // Nothing waiting is a quiet green dot, never a warning.
    st.show([]);
    expect([...st.el.querySelectorAll<HTMLButtonElement>('.sc-dot')].map((b) => [b.className, b.textContent, b.disabled])).toEqual([
      ['sc-dot ok', 'Waiting on you0', true],
      ['sc-dot ok', 'Stuck0', true],
    ]);
    expect(st.el.querySelector<HTMLElement>('.sc-status-list')!.hidden).toBe(true);
    st.close();
  });

  // An ad blocker hid one header cell, and every row after it slid one column over.
  test('each cell of the grid names its column, so a hidden cell never slides the rest', async () => {
    const el = await draw(false);
    const cells = [...el.querySelector('.sc-grid')!.children].map((c) => [...c.classList].find((k) => k !== 'sc-c'));
    const placed = (k: string): boolean => SC_CSS.split('}').some((rule) => rule.includes('grid-column') && rule.split('{')[0]!.split(',').some((sel) => sel.trim() === `.${k}`));
    expect(cells.filter((k) => k !== 'sc-tray' && !placed(k!))).toEqual([]);
  });
});

describe('the builders the bar counts', () => {
  test('each builder once, in the programs the filter shows', async () => {
    const { builderCount } = await import('@vantage/layout/core');
    const shop = SCHEDULE_FIXTURE.programs[0]!;
    const twice: ScheduleData = { ...SCHEDULE_FIXTURE, programs: [shop, { ...shop, id: 'copy', name: 'Copy' }] };
    expect(builderCount(twice).working).toBe(1);
    expect(builderCount(twice, 'shop').working).toBe(1);
    expect(builderCount(SCHEDULE_FIXTURE, 'nowhere').working).toBe(0);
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

  test('opens on Builders under the pinned bar, switches to Initiatives, and a card opens its sheet', async () => {
    const { RoadmapSurface } = await import('./surface.ts');
    const src = source();
    const looks: string[] = [];
    const s = new RoadmapSurface(src, { look: 'schedule', onLook: (l) => looks.push(l) });
    document.body.append(s.el);
    await s.load();
    expect(s.el.firstElementChild!.classList.contains('rm-bar')).toBe(true);
    expect([...s.el.querySelectorAll('.rm-seg button')].map((b) => b.textContent)).toEqual(['Builders', 'Initiatives', 'Timeline']);
    expect(s.el.querySelector('.rm-seg [aria-pressed="true"]')!.textContent).toBe('Builders');
    expect(s.el.querySelector('.rm-error')!.textContent).toBe('');
    expect(s.el.querySelector('.rm-fresh')!.textContent).toContain('1 at work');
    expect(s.el.querySelector('.rm-bar .sc-status')).not.toBeNull();
    // How to read it sits behind the help button, not under the work.
    expect(s.el.querySelector('.rm-body .sc-legend')).toBeNull();
    s.el.querySelector<HTMLButtonElement>('.rm-help')!.click();
    expect(s.el.querySelector<HTMLElement>('.rm-legend')!.hidden).toBe(false);
    expect(s.el.querySelector('.rm-legend')!.textContent).toContain('A lane is a builder slot');
    s.el.querySelector<HTMLElement>('.sc-card[data-key="SW-13"]')!.click();
    expect(s.el.querySelector('.rm-sheet')!.textContent).toContain('#2 in its program');
    await frame();
    expect(src.asked).toEqual(['SW-13']);
    s.el.querySelector<HTMLButtonElement>('.rm-seg button:nth-child(2)')!.click();
    await frame();
    expect(looks).toEqual(['initiatives']);
    expect(s.el.querySelectorAll('.in-row')).toHaveLength(2);
    s.el.remove();
  });

  test("on a page with a bar of its own, the controls join that bar and leave with the surface", async () => {
    const { RoadmapSurface } = await import('./surface.ts');
    const bar = document.createElement('header');
    const s = new RoadmapSurface(source(), { look: 'schedule', barAt: bar });
    await s.load();
    expect(s.el.querySelector('.rm-bar')).toBeNull();
    expect(bar.querySelector('.rm-bar.joined .rm-seg')).not.toBeNull();
    s.close();
    expect(bar.querySelector('.rm-bar')).toBeNull();
  });
});

describe('picking for the acts on many (VAN-3168)', () => {
  const picksOf = (start: readonly string[] = []) => {
    const on = new Set(start);
    let told: (() => void) | undefined;
    return {
      on,
      has: (k: string) => on.has(k),
      set: (k: string, yes: boolean) => void (yes ? on.add(k) : on.delete(k)),
      watch: (changed: () => void) => ((told = changed), () => (told = undefined)),
      tell: () => told?.(),
    };
  };
  const source = (): RoadmapSource => ({ read: async () => ROADMAP_FIXTURE, one: async () => ROADMAP_FIXTURE, schedule: async () => SCHEDULE_FIXTURE, place: async () => undefined, date: async () => undefined });

  test('a box on a schedule card picks it and opens no sheet; a change from the page shows on every box', async () => {
    const { RoadmapSurface } = await import('./surface.ts');
    const picks = picksOf();
    const s = new RoadmapSurface(source(), { look: 'schedule', picks });
    document.body.append(s.el);
    await s.load();
    const box = s.el.querySelector<HTMLInputElement>('.sc-card[data-key="SW-13"] input.wb-pick')!;
    box.click();
    expect([...picks.on]).toEqual(['SW-13']);
    expect(s.el.querySelector<HTMLElement>('.rm-sheet')!.hidden).toBe(true);
    picks.on.clear();
    picks.tell();
    expect(box.checked).toBe(false);
    s.close();
    s.el.remove();
  });

  test('Ranked as a kind’s view shows only that kind, picks its rows, and a drop on a row writes the place', async () => {
    const { renderRanked } = await import('./ranked.ts');
    const picks = picksOf(['SW-14']);
    const placed: unknown[] = [];
    const el = renderRanked({ data: SCHEDULE_FIXTURE, kind: 'shop/work', picks, open: () => undefined, place: (k, horizon, place) => placed.push([k, horizon, place]) });
    const rows = [...el.querySelectorAll<HTMLElement>('.rk-row:not(.rk-cols)')];
    expect(rows.map((r) => r.dataset['key'])).toEqual(['SW-12', 'SW-13', 'SW-14', 'SW-51']);
    expect(el.querySelector('.rk-head')!.textContent).toContain('4 open here');
    expect(rows[2]!.querySelector<HTMLInputElement>('input.wb-pick')!.checked).toBe(true);
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown; offsetY: number };
    Object.assign(drop, { dataTransfer: { getData: () => 'SW-51', types: ['application/x-vantage-key'] }, offsetY: 0 });
    // The test page lays nothing out, so the row is given its height.
    Object.defineProperty(rows[1]!, 'offsetHeight', { value: 44 });
    rows[1]!.dispatchEvent(drop);
    expect(placed).toEqual([['SW-51', 'now', { before: 'SW-13' }]]);
  });

  test('as a view of a list the bar keeps no look switch, and the timeline gives each open bar a box', async () => {
    const { RoadmapSurface } = await import('./surface.ts');
    const s = new RoadmapSurface(source(), { look: 'timeline', picks: picksOf(), view: { kind: 'shop/work' } });
    document.body.append(s.el);
    await s.load();
    expect(s.el.querySelector<HTMLElement>('.rm-seg')!.hidden).toBe(true);
    expect(s.el.querySelectorAll('.rm-tl-pick').length).toBeGreaterThan(0);
    expect(s.el.querySelectorAll('.rm-span.done.picks')).toHaveLength(0);
    s.close();
    s.el.remove();
  });

  // The timeline scrolls to today, and once took the in-flight words with it, cut off at the left on a phone.
  test('the in-flight words stay in view while the timeline scrolls across', () => {
    expect(RM_CSS).toMatch(/\.rm-flight\{position:sticky;left:0;/);
  });

  // A box once sat above the lane names, so a bar scrolled under them left its box on top of the name.
  test("a bar's box scrolls under the lane names, as its bar does", () => {
    const z = (rule: string) => Number(new RegExp(`\\.${rule}\\{[^}]*z-index:(\\d+)`).exec(RM_CSS)?.[1]);
    expect(z('rm-tl-pick')).toBe(z('rm-span'));
    expect(z('rm-tl-pick')).toBeLessThan(z('rm-tl-head'));
  });
});
