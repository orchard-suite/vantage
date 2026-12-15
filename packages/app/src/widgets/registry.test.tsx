/** The registry's draws (VAN-5058): every kind draws through `Widget`, and each shows more at its largest size than at its smallest. */
import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGET_KINDS, WIDGETS, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { drawIn } from '../testing/frame.tsx';
import { DRAWS, Widget } from './registry.tsx';

withDom();

const AT = new Date(Date.now() - 3_600_000).toISOString();

/** One slot of each instrument kind, with enough in it to list. */
const INSTRUMENTS: readonly WidgetSlot[] = [
  { kind: 'agents', size: 's', place: 'side', data: { runs: [{ id: 'r1', kind: 'agent', who: 'Comet', state: 'working', at: AT, text: 'working on SW-1', href: '/runs/r1' }], total: 1, working: 1, waiting: 0, stopped: 0, failed: 0 } },
  { kind: 'goals', size: 's', place: 'side', data: { year: 2026, daysLeft: 22, rows: [{ key: 'SG-1', title: 'Open the shop', href: '/w/shop/work/SG-1', progress: 0.5, pace: 0.94, behind: true }] } },
  { kind: 'upkeep', size: 's', place: 'side', data: { batches: [{ form: 'freed', n: 2, title: 'are free to start', line: 'SW-1, SW-2', act: 'Start all 2', result: 'each moves to its first step', keys: ['SW-1', 'SW-2'] }] } },
  { kind: 'shipped', size: 's', place: 'side', data: { rows: [{ key: 'SW-9', title: 'Cache the prices', href: '/w/shop/work/SW-9' }], hours: Array.from({ length: 24 }, () => 0) } },
  { kind: 'programs', size: 's', place: 'side', data: { rows: [{ scope: 'shop', name: 'Shop', href: '/program/shop', grade: 'on track', why: '', split: { 'not-started': 1, 'in-progress': 1, done: 1, parked: 0 } }] } },
];

const at = (slot: WidgetSlot, size: WidgetSize): HTMLElement => drawIn(<Widget slot={{ ...slot, size } as WidgetSlot} />).container;

describe('the widget registry', () => {
  test('has a draw for every kind in the catalog', () => {
    expect(Object.keys(DRAWS).sort()).toEqual([...WIDGET_KINDS].sort());
  });

  test('an instrument shows its number at its smallest size and its list at its largest', () => {
    for (const slot of INSTRUMENTS) {
      const sizes = WIDGETS[slot.kind].sizes;
      const small = at(slot, sizes[0]!);
      const large = at(slot, sizes.at(-1)!);
      expect(small.querySelector(`#${slot.kind} .wg-n`)).not.toBeNull();
      expect(small.querySelector('.wg-body')).toBeNull();
      expect(large.querySelector('.wg-body')).not.toBeNull();
      expect(large.textContent!.length).toBeGreaterThan(small.textContent!.length);
    }
  });

  test('an item, a program, and an Orrery query each show their own name, and say in place when they cannot be read', () => {
    const item: WidgetSlot = { kind: 'item', size: 'm', ref: 'SW-4', data: { key: 'SW-4', title: 'Cache the prices', href: '/w/shop/work/SW-4', kindName: 'Shop work', state: 'Building', cls: 'in-progress', turn: 'Your move', criteria: [{ text: 'The cache warms on deploy.', met: true }, { text: 'Pages load fast.', met: false }] } };
    const drawn = at(item, 'm');
    expect(drawn.querySelector('.wg-name')!.textContent).toBe('Shop work SW-4');
    expect(drawn.querySelector('.wg-pt')!.getAttribute('href')).toBe('/w/shop/work/SW-4');
    expect(drawn.querySelector('.wg-crh')!.textContent).toBe('Done when: 1 of 2 met');
    expect(at(item, 's').querySelector('.wg-crit')).toBeNull();
    const query: WidgetSlot = { kind: 'orrery', size: 'm', ref: 'q1', data: { title: 'Open tickets', href: 'https://orrery.example.com/query/q1', columns: [{ id: 'title', title: 'Title' }], rows: [{ key: 'a', values: ['Printer jam'] }], kept: 9 } };
    const table = at(query, 'm');
    expect(table.querySelector('.wg-name')!.textContent).toBe('Open tickets9');
    expect([...table.querySelectorAll('th')].map((c) => c.textContent)).toEqual(['Title']);
    expect(table.querySelector('a.wg-all')!.textContent).toBe('8 more in Orrery');
    const gone: WidgetSlot = { kind: 'program', size: 's', ref: 'beacon', data: { missing: 'program beacon is not one this hub knows' } };
    expect(at(gone, 's').querySelector('.wg-miss')!.textContent).toBe('program beacon is not one this hub knows');
  });

  test('the asks and Ask Sprout draw at every size they offer', () => {
    const asks: WidgetSlot = { kind: 'asks', size: 'm', place: 'main', data: { rows: [], shown: 5, total: 0, lanes: { approve: 0, answer: 0, decide: 0, do: 0 } } };
    const sprout: WidgetSlot = { kind: 'sprout', size: 'm', place: 'main', data: { questions: ['What stopped?'] } };
    for (const slot of [asks, sprout])
      for (const s of WIDGETS[slot.kind].sizes) expect(at(slot, s).querySelector(`.wg-${slot.kind}.wg-${s}`)).not.toBeNull();
  });
});
