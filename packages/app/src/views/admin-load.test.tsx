import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminLoad } from './admin-load.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (root: ParentNode, label: string): HTMLInputElement => root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;

const load = (o: Partial<ViewOf<'admin-load'>> = {}): ViewOf<'admin-load'> => ({
  kind: 'admin-load',
  hours: 24,
  windows: [{ hours: 24, label: '1 day' }, { hours: 168, label: '7 days' }],
  counted: 'Counted 2 minutes ago',
  stats: [['3 s', 'of hub time']],
  bars: { byDay: false, cols: [{ title: '14:00: 3 s', segs: [{ area: 'routes', pct: 70 }, { area: 'jobs', pct: 30 }] }], aria: 'Hub time each hour', ends: ['14:00', '15:00'], key: [{ area: 'routes', title: 'Routes', took: '2 s', share: '70%' }], peak: '14:00, 3 s' },
  signals: [{ tone: 'warn', level: 'Warn', title: 'A route runs long', subject: 'GET /w/harbor', value: '900 ms', budget: 'of 1 s', seen: 'Slow answers.', why: 'It reads every version.', fixes: ['Cache the outline.'] }],
  budgets: {
    open: false,
    count: 1,
    kinds: [
      { kind: 'calls', title: 'Calls', what: 'per hour', placeholder: 'A route', names: ['GET /w/:ws'], rows: [{ name: 'GET /w/:ws', label: 'GET /w/:ws', used: '40 this hour', state: 'Past its warning', warn: 30, limit: null }] },
      { kind: 'changes', title: 'Changes', what: 'per hour', placeholder: 'A workspace', names: [], rows: [] },
      { kind: 'items', title: 'Items', what: 'per hour', placeholder: 'A kind', names: [], rows: [] },
    ],
  },
  lists: [{ id: 'routes', title: 'Routes', about: 'Every route by time.', n: '2', open: true, blocks: [{ h3: 'Slowest' }, { table: { cols: '1fr 80px', head: ['Route', 'Time'], rows: [[{ name: 'GET /w/:ws', sub: '40 calls' }, { over: '900 ms' }]], none: 'No routes.' } }, { note: 'Counted each minute.' }] }],
  ...o,
});

describe('the admin Load page', () => {
  test('draws the hours by area, what needs a look, and every list as a fold', () => {
    const c = drawIn(<AdminLoad view={load()} />).container;
    expect([...c.querySelectorAll('.ld-bars i')].map((i) => (i as HTMLElement).style.height)).toEqual(['70%', '30%']);
    expect(c.querySelector('.st-panel .st-note')?.textContent).toBe('Fullest hour: 14:00, 3 s');
    expect(c.querySelector('.ld-sig.warn b')?.textContent).toBe('A route runs long');
    expect(texts(c, '.ld-sig li')).toEqual(['Cache the outline.']);
    const fold = c.querySelector('details#routes') as HTMLDetailsElement;
    expect(fold.open).toBe(true);
    expect(fold.querySelector('.ld-h3')?.textContent).toBe('Slowest');
    expect(fold.querySelector('.ld-mono')?.textContent).toBe('GET /w/:ws');
    expect(c.querySelector('.phead [aria-pressed=true], .phead [aria-current]')?.textContent).toBe('1 day');
  });

  test('a quiet window says nothing needs a look', () => {
    const c = drawIn(<AdminLoad view={load({ signals: [] })} />).container;
    expect(c.querySelector('.ld-sigs .st-note')?.textContent).toBe('Nothing in this window needs a look.');
  });

  test('saves every budget together: a changed one, a new one, and none for an emptied one', async () => {
    const sent = wire();
    const c = drawIn(<AdminLoad view={load()} />).container;
    fireEvent.change(field(c, 'Refuse at for GET /w/:ws'), { target: { value: '60' } });
    const fresh = c.querySelectorAll('.ld-new');
    fireEvent.change(fresh[1]!.querySelector('input[aria-label="New budget\'s name"]')!, { target: { value: 'harbor' } });
    fireEvent.change(fresh[1]!.querySelector('input[aria-label="Warn at"]')!, { target: { value: '5' } });
    fireEvent.change(fresh[2]!.querySelector('input[aria-label="New budget\'s name"]')!, { target: { value: 'HAR' } });
    fireEvent.click(button(c, 'Save the budgets'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/load/budgets', method: 'PUT', body: { calls: { 'GET /w/:ws': { warn: 30, limit: 60 } }, changes: { harbor: { warn: 5 } }, items: {} } }]);
  });

  test('Count now asks the hub to count', async () => {
    const sent = wire();
    const c = drawIn(<AdminLoad view={load()} />).container;
    fireEvent.click(button(c, 'Count now'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/load/census', method: 'POST', body: undefined }]);
  });
});
