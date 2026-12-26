/** What the map and the List read from one page of work (VAN-3180, VAN-5044): an ask is never lost to a hidden tile, and picks say only what a start would do. */
import { describe, expect, test } from 'bun:test';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import { fieldOf, groupsOf, pickOf, rowsIn, toHide } from './orchestrate-field.ts';

const row = (key: string, more: Partial<WorkRow> = {}): WorkRow => ({ key, title: key, href: `/w/shop/work/${key}`, lane: 'shop', epic: 'PLAN-1', state: 'ready', ...more });
const epic = (key: string) => ({ key, name: key, title: key, href: `/w/shop/work/${key}`, lane: 'shop' });
const rows = [
  row('SW-1', { state: 'you', ask: 'answer', rank: 0, plan: 'SPRINT-1' }),
  row('SW-2', { state: 'building', started: true, plan: 'SPRINT-1' }),
  row('SW-3', { freed: true, frees: 2 }),
  row('SW-4', { state: 'waiting', waits: ['SW-3', 'SW-6'] }),
  row('SW-5', { horizon: 'now' }),
  row('SW-6', { epic: 'PLAN-2' }),
  row('SHOP-2001', { state: 'you', ask: 'decide', rank: 1, off: true }),
];
const field = fieldOf({
  work: { rows, epics: [epic('PLAN-1'), epic('PLAN-2')], kinds: {}, asks: 2, days: 30 },
  lanes: [{ id: 'shop', name: 'Shop' }],
  sprints: [{ key: 'SPRINT-1', title: 'Sprint 1', state: 'running', href: '/w/shop/work/SPRINT-1', items: 3, shipped: 1 }],
  house: { at: 1, of: 2 },
} as unknown as Parameters<typeof fieldOf>[0]);
const ALL = { zoom: 'all' } as const;
const none = new Set<string>();
const keys = (l: readonly WorkRow[]): string[] => l.map((r) => r.key);

describe('hidden work', () => {
  test('a hidden tile leaves both looks, and the List keeps what it asks of the reader', () => {
    const n = { hidden: new Set(['PLAN-1']), picks: none, only: false };
    expect(keys(rowsIn(field, ALL, n, 'map'))).toEqual(['SW-6']);
    expect(keys(rowsIn(field, ALL, n, 'list'))).toEqual(['SW-1', 'SW-6', 'SHOP-2001']);
    // Zoomed to the hidden epic, its work is there again.
    expect(keys(rowsIn(field, { zoom: 'epic', at: 'PLAN-1', lane: 'shop' }, n, 'map'))).toContain('SW-5');
  });

  test('hiding the picks takes a tile only when it is picked whole', () => {
    expect(toHide(field, new Set(['SW-6', 'SW-3']))).toEqual(['PLAN-2', 'SW-3']);
  });
});

test('by when, each row falls in one group, an ask before its sprint and a freed item before its horizon', () => {
  const groups = groupsOf(field, ALL, rows, 'when', 'everything', false);
  expect(groups.map((g) => [g.id, keys(g.rows)])).toEqual([
    ['you', ['SW-1', 'SHOP-2001']],
    ['s:SPRINT-1', ['SW-2']],
    ['freed', ['SW-3']],
    ['week', ['SW-5']],
    ['waiting', ['SW-4']],
    ['later', ['SW-6']],
  ]);
});

test('picks start no more than the free builders take, and name the work outside them that holds the rest', () => {
  const p = pickOf(field, new Set(['SW-3', 'SW-4', 'SW-5', 'SHOP-2001']));
  expect({ rows: keys(p.rows), ready: keys(p.ready), begin: p.begin, waits: p.waits, on: p.waitsOn }).toEqual({ rows: ['SW-3', 'SW-4', 'SW-5'], ready: ['SW-3', 'SW-5'], begin: 1, waits: 1, on: 'PLAN-2' });
});
