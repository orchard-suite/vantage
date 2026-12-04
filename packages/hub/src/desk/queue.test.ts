/** The Desk's queue groups what waits on the reader by what they must do, once each, newest first in each lane (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import type { Mine, MineList } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { MentionItem } from '../mentions.ts';
import { ageOf, asksSomething, deskQueue } from './queue.ts';
import type { Load } from '../people/load.ts';

const none: MineList = { rows: [], total: 0 };
const load: Load = { userId: 'u', name: 'ada', email: null, open: 0, mirrored: 0, finished: 0, perWeek: 0, weeks: null, over: false, window: 1 };

const row = (key: string, updated: string, extra: Partial<Row> = {}): Row => ({ key, title: `Title of ${key}`, state: 'doing', class: 'in-progress', workspace: 'shop', holders: [], labels: {}, updated, ...extra });

function mine(over: Partial<Mine> & { readonly waitRows?: readonly Row[]; readonly why?: Record<string, string[]> } = {}): Mine {
  const { waitRows = [], why = {}, ...rest } = over;
  return {
    owned: none,
    running: none,
    stopped: none,
    watched: none,
    due: none,
    load,
    waiting: { rows: waitRows, total: waitRows.length, why, records: { rows: [], total: 0 }, conflicts: { rows: [], total: 0 }, stale: [] },
    ...rest,
  };
}

const mention = (id: string, text: string, at: string): MentionItem => ({ commentId: id, text, author: 'u2', authorLabel: 'Bob', workspace: 'shop', document: 'map', documentName: 'Shop map', record: null, view: null, targets: [], resolved: false, link: `/w/shop/map?c=${id}`, createdAt: new Date(at) });

describe('the Desk queue', () => {
  test('sorts each thing into the lane of what the reader must do, lanes in order, newest first in each', () => {
    const m = mine({
      waitRows: [row('SW-1', '2026-11-30T10:00:00Z'), row('SW-2', '2026-11-30T12:00:00Z'), row('PROP-1', '2026-11-30T09:00:00Z', { state: 'proposed', class: 'not-started' }), row('SW-3', '2026-11-30T11:00:00Z')],
      why: { 'SW-1': ['answer its question'], 'SW-2': ['approve'], 'PROP-1': ['accept'], 'SW-3': ['answer its question'] },
      stopped: { rows: [row('SW-9', '2026-11-29T08:00:00Z', { agent: 'vantage on laptop-1', resume: 'held for vantage on laptop-1 to resume until 9:00' })], total: 1 },
      due: { rows: [row('SW-7', '2026-11-28T08:00:00Z', { due: { date: '2026-12-02', overdue: false, soon: true } }), row('SW-2', '2026-11-30T12:00:00Z')], total: 2 },
    });
    const withRecords: Mine = { ...m, waiting: { ...m.waiting, records: { rows: [{ ref: 'SHOP-2001', title: 'Cache prices', workspace: 'shop', url: '/w/shop/decisions/SHOP-2001', updated: '2026-11-29', amends: [], supersedes: null, promotion: null, revision: null, lead: 'Prices are cached for a day.', by: 'bob@example.com' }], total: 1 }, conflicts: { rows: [{ number: 3, records: ['SHOP-2001', 'SHOP-2002'], way: 'amend', confidence: 'sure', declined: false, filed: '2026-11-30', url: '/conflicts/3' }], total: 1 } } };
    const d = deskQueue({ mine: withRecords, proposals: new Set(['PROP-1']), insights: new Set(), mentions: [mention('c1', 'Should the cache live a week?', '2026-11-30T13:00:00Z'), mention('c2', 'Nice picture, <@ada>.', '2026-11-30T14:00:00Z')], unreported: [row('SW-5', '2026-11-27T08:00:00Z')], unproven: [], freed: [], names: (s) => (s === 'shop' ? 'Shop' : s) });
    expect(d.rows.map((r) => [r.lane, r.form, r.id])).toEqual([
      ['decide', 'conflict', 'conflict:3'],
      ['decide', 'record', 'record:SHOP-2001'],
      ['approve', 'move', 'item:SW-2'],
      ['approve', 'proposal', 'item:PROP-1'],
      ['answer', 'mention', 'mention:c1'],
      ['answer', 'question', 'item:SW-3'],
      ['answer', 'question', 'item:SW-1'],
      ['check', 'stopped', 'check:SW-9'],
      ['check', 'due', 'check:SW-7'],
      ['check', 'unreported', 'check:SW-5'],
    ]);
    // A thing that waits twice shows once: SW-2 waits for approval and is due.
    expect(d.rows.filter((r) => r.key === 'SW-2')).toHaveLength(1);
    expect(d.counts).toEqual({ all: 10, decide: 2, approve: 2, answer: 3, check: 3 });
    // A mention that asks nothing waits under the Mentioned filter, not in the queue.
    expect(d.mentioned.map((r) => r.id)).toEqual(['mention:c2']);
    const rec = d.rows.find((r) => r.form === 'record')!;
    expect(rec).toMatchObject({ title: 'Prices are cached for a day.', who: { kind: 'person', name: 'bob@example.com' }, where: 'Shop', what: 'proposed record' });
    expect(d.rows.find((r) => r.form === 'conflict')).toMatchObject({ key: 'SHOP-2001', also: { key: 'SHOP-2002' } });
    expect(d.rows.find((r) => r.id === 'check:SW-9')).toMatchObject({ who: { kind: 'agent', name: 'vantage on laptop-1', live: false }, where: 'Shop, held for vantage on laptop-1 to resume until 9:00' });
    expect(d.rows.find((r) => r.id === 'item:SW-2')!.where).toBe('Shop, your turn: approve');
  });

  test('counts what it did not read past each page, and approvals from other systems wait under Approve', () => {
    const m = mine({ stopped: { rows: [], total: 4 } });
    const away: Mine = { ...m, elsewhere: { blueprint: 'it_approval', total: 3, rows: [{ key: 'orrery/run/r1', title: 'Apply: shop network', source: 'orrery', kind: 'action run', reason: undefined, url: undefined, round: undefined, needed: 2, approvedBy: ['bo@example.com'], requester: 'cy@example.com', requestedAt: '2026-11-30T17:48:00Z', actions: [] }] } };
    const d = deskQueue({ mine: away, proposals: new Set(), insights: new Set(), mentions: [], unreported: [], unproven: [], freed: [], names: (s) => s });
    expect(d.rows.map((r) => [r.lane, r.form, r.key, r.where])).toEqual([['approve', 'approval', 'orrery', '1 of 2 approvals']]);
    expect(d.more).toBe(2 + 4);
  });

  test('reads an ask and an age as a person says them', () => {
    expect(asksSomething('Is a week right?')).toBe(true);
    expect(asksSomething('See the new box.')).toBe(false);
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect([ageOf('2026-12-01T11:48:00Z', now), ageOf('2026-12-01T09:00:00Z', now), ageOf('2026-11-27T12:00:00Z', now), ageOf('2026-12-01T12:00:00Z', now)]).toEqual(['12m', '3h', '4d', '1m']);
  });
});
