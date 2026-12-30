/** Every picture of waits follows one line of work, never work beside it. */
import { expect, test } from 'bun:test';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { Tile } from './orchestrate-tiles.ts';
import { linesOf, mapWaits } from './orchestrate-waits.tsx';
import { epicsIn, heldBehind } from './orchestrate-starts.ts';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import { startOrder } from '../../../hub/src/tracking/start-order.ts';
import { behindOf, waitsThrough, type Wait } from './waits.ts';

const said = (l: readonly Wait[]): string[] => l.map((w) => w.join(' ')).sort();

test('a line shows all it waits on and all it frees, not what else those wait on or free, and a loop ends', () => {
  const waits: readonly Wait[] = [['SW-1', 'SW-2'], ['SW-2', 'SW-3'], ['SW-3', 'SW-4'], ['SW-1', 'SW-5'], ['SW-6', 'SW-4']];
  const through = waitsThrough(waits, ['SW-3']);
  expect([said(through.on), said(through.by)]).toEqual([['SW-1 SW-2', 'SW-2 SW-3'], ['SW-3 SW-4']]);
  expect(waitsThrough(waits, ['SW-1']).by).toHaveLength(4);
  expect(waitsThrough([['SW-1', 'SW-2'], ['SW-2', 'SW-1']], ['SW-1']).by).toHaveLength(2);
});

test('the map follows items through epics: no line from work that only shares a tile, and a wait on an epic is one on all in it', () => {
  const row = (key: string, waits?: readonly string[]): WorkRow => ({ key, title: key, href: '', state: 'ready', ...(waits ? { waits } : {}) });
  const tile = (key: string, ...rows: readonly WorkRow[]): Tile => ({ key, title: key, sub: '', tone: 'none', value: 1, rows, sum: { open: rows.length, you: 0, building: 0, rest: 0, stopped: 0, waiting: 0, snags: 0, planned: 0, plans: {} } });
  const m = mapWaits(undefined, [tile('A', row('a1'), row('a2', ['c1'])), tile('B', row('b1', ['a1', 'gone'])), tile('C', row('c1')), tile('loose:x', row('d1', ['B']))]);
  const lines = (at: string): string[] => linesOf(m, [at]).map((l) => `${l.kind} ${l.from} ${l.to}`).sort();
  expect(lines('B')).toEqual(['by B loose:x', 'on A B']);
  expect(lines('C')).toEqual(['by C A']);
  expect(lines('loose:x')).toEqual(['on A B', 'on B loose:x']);
});

test('what waits behind an item is counted to the end of the line, through an epic, once each', () => {
  const behind = behindOf({ rows: [{ key: 'a1', epic: 'A' }, { key: 'a2', epic: 'A' }, { key: 'b1', epic: 'B', waits: ['A'] }, { key: 'b2', epic: 'B', waits: ['b1', 'a1'] }, { key: 'c1', waits: ['b2'] }] });
  expect(['a1', 'a2', 'b1', 'b2', 'c1'].map(behind)).toEqual([3, 3, 2, 1, 0]);
});

test('an epic put first never holds back what it needs itself, work somebody started, or a part that waits on one it holds', () => {
  const row = (key: string, epic: string, waits: readonly string[] = [], more: Partial<WorkRow> = {}): WorkRow => ({ key, title: key, href: '', epic, state: waits.length ? 'waiting' : 'ready', ...(waits.length ? { waits } : {}), ...more });
  const rows = [row('p1', 'P'), row('p2', 'P', ['s1']), row('s1', 'S'), row('o1', 'O'), row('o2', 'O', ['o1']), row('t1', 'T', [], { started: 'ada' as never, state: 'building' }), row('t2', 'T', ['p2'])];
  const epics = ['P', 'S', 'O', 'T'].map((key) => ({ key, title: key, href: '', lane: 'shop' }));
  const starts = startOrder(rows.map((r) => ({ key: r.key, epic: r.epic!, waits: r.waits ?? [], moving: r.state === 'building', free: r.state === 'ready' })), epics);
  const p = { lanes: [], plans: [], work: { rows, epics, starts } } as unknown as OrchestratePage;
  expect(heldBehind(p, epicsIn(p, 'shop').find((e) => e.epic === 'P')!)).toEqual({ keys: ['o1', 't2'], epics: 2 });
});
