import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminHealth } from './admin-load.tsx';

withDom();
withWire();

const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (root: ParentNode, label: string): HTMLInputElement => root.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;

const load = (o: Partial<ViewOf<'admin-health'>> = {}): ViewOf<'admin-health'> => ({
  kind: 'admin-health',
  hours: 24,
  windows: [{ hours: 24, label: '24 hours' }, { hours: 168, label: '7 days' }],
  at: 'Dec 10, 2:05 PM',
  counted: 'Holdings as counted 2026-12-10',
  stats: [['3 s', 'of hub time']],
  verdict: { ok: 1, total: 2, over: 1, off: 0, few: 0 },
  sea: [{ id: 'routes', title: 'Routes', n: 2, over: 1, off: 0, few: 0, boxes: [{ tone: 'bad', title: 'GET /w/harbor: p99 1.8 s' }, { tone: 'ok', title: 'GET /today: p99 0.4 s' }] }],
  looks: [{ tone: 'bad', name: 'GET /w/harbor', family: 'Route', number: '1.8 s', against: 'p99, budget 1 s', spark: [1.1, 1.4, 1.8], change: '+64% in 7 days', seen: 'Slow answers.', why: 'It reads every version.', fixes: ['Cache it.'], href: '#routes' }],
  time: { by: [{ id: 'db', label: 'Database time', href: '?hours=24&by=db#time', pressed: true }], note: 'Dec 10, 2 PM: 3 s of database time.', bars: [], aria: 'Hub time by hour', flame: { by: 'db', hour: '2026-12-10T20:00:00.000Z', span: 1, total: '3 s', areas: [] } },
  folds: [{ id: 'budgets', title: 'Budgets', about: 'Each budget an admin set.', n: '1 check', tone: 'ok', says: 'all normal, set them here', open: false, blocks: [] }],
  budgets: {
    count: 1,
    kinds: [
      { kind: 'calls', title: 'Calls', what: 'per hour', warnOnly: false, placeholder: 'A route', names: ['GET /w/:ws'], rows: [{ name: 'GET /w/:ws', label: 'GET /w/:ws', used: '40 this hour', state: 'Past its warning', warn: 30, limit: null }] },
      { kind: 'changes', title: 'Changes', what: 'per hour', warnOnly: false, placeholder: 'A workspace', names: [], rows: [] },
      { kind: 'items', title: 'Items', what: 'per hour', warnOnly: false, placeholder: 'A kind', names: [], rows: [] },
    ],
  },
  health: { parts: [], lanes: [], workers: [], lost: [], failed: [], retrying: 0 },
  ...o,
});

describe('the load in the Health room', () => {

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

});
