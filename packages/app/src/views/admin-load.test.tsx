import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminHealth } from './admin-load.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (root: ParentNode, label: string): HTMLInputElement => root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;

const load = (o: Partial<ViewOf<'admin-health'>> = {}): ViewOf<'admin-health'> => ({
  kind: 'admin-health',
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
  health: {
    lanes: [{ name: 'all', kinds: 'every kind', slots: 4, due: 2, wait: 'the oldest waited 3.0 s', tone: 'ok' }],
    workers: [{ id: 'worker-1', running: 2, since: 'Dec 10, 2:00 PM' }],
    lost: [{ worker: 'worker-0', n: 1, at: 'Dec 10, 1:00 PM' }],
    failed: [{ kind: 'publication-run', n: 3, at: 'Dec 10, 1:30 PM', error: 'the target refused: 403' }],
    retrying: 1,
    index: { target: 'search', tone: 'warn', rows: [{ collection: 'work', vantage: 100, ledger: 100, held: 99, says: '1 missing', tone: 'warn' }], feed: 'No change waits to be pushed', last: 'The last pass ended Dec 10, 3:00 AM.' },
    stores: { database: { size: '1.2 GB', growth: '+12.0 MB since a week ago (+1%)' }, files: { used: '40.0 GB', size: '50.0 GB', share: 80, tone: 'warn' }, named: '38.0 GB named by the hub', day: '2026-12-10' },
  },
  lists: [{ id: 'routes', title: 'Routes', about: 'Every route by time.', n: '2', open: true, blocks: [{ h3: 'Slowest' }, { table: { cols: '1fr 80px', head: ['Route', 'Time'], rows: [[{ name: 'GET /w/:ws', sub: '40 calls' }, { over: '900 ms' }]], none: 'No routes.' } }, { note: 'Counted each minute.' }] }],
  ...o,
});

describe('the Health room', () => {
  test('its parts lead: workers and lost leases, failed jobs with their error, the index with Reindex, and the stores with growth', async () => {
    const sent = wire();
    const c = drawIn(<AdminHealth view={load()} />).container;
    expect(texts(c, '.hl-tile b')).toEqual(['Workers', 'Failed jobs', 'Search index', 'Stores']);
    expect([...c.querySelectorAll('.hl-tile')].map((t) => t.className)).toEqual(['hl-tile warn', 'hl-tile warn', 'hl-tile warn', 'hl-tile warn']);
    expect(texts(c, '#hl-workers .hl-rows li > b')).toEqual(['all', 'worker-1', 'worker-0']);
    expect(c.querySelector('#hl-failed .hl-err')?.textContent).toBe('the target refused: 403');
    expect(texts(c, '#hl-index .hl-num')).toEqual(['1 missing']);
    expect(texts(c, '#hl-stores .hl-num')[0]).toBe('+12.0 MB since a week ago (+1%)');
    const confirm = window.confirm;
    window.confirm = () => true;
    fireEvent.click(button(c, 'Reindex'));
    await settle();
    window.confirm = confirm;
    expect(sent[0]).toMatchObject({ url: '/api/v1/admin/index/reconcile', method: 'POST' });
  });

  test('looks are ranked worst first, each opening on what to do; past the first five they fold', () => {
    const sig = load().signals[0]!;
    const c = drawIn(<AdminHealth view={load({ signals: Array.from({ length: 7 }, (_, i) => ({ ...sig, title: `Look ${i + 1}` })) })} />).container;
    expect(texts(c, '.ld-sigs > .ld-sig .ld-rank')).toEqual(['1', '2', '3', '4', '5']);
    expect(c.querySelector('.ld-more summary')?.textContent).toBe('2 more, each costing less');
    expect(texts(c, '.ld-more .ld-rank')).toEqual(['6', '7']);
    expect(c.querySelector('.ld-sig dt')?.textContent).toBe('What you can do');
  });
});

describe('the load in the Health room', () => {
  test('draws the hours by area, what needs a look, and every list as a fold', () => {
    const c = drawIn(<AdminHealth view={load()} />).container;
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
    const c = drawIn(<AdminHealth view={load({ signals: [] })} />).container;
    expect(c.querySelector('.ld-sigs .st-note')?.textContent).toBe('Nothing in this window needs a look.');
  });

  test('saves every budget together: a changed one, a new one, and none for an emptied one', async () => {
    const sent = wire();
    const c = drawIn(<AdminHealth view={load()} />).container;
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
    const c = drawIn(<AdminHealth view={load()} />).container;
    fireEvent.click(button(c, 'Count now'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/load/census', method: 'POST', body: undefined }]);
  });
});
