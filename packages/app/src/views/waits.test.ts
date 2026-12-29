/** Every picture of waits follows one line of work, never work beside it. */
import { expect, test } from 'bun:test';
import type { WorkRow } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { Tile } from './orchestrate-tiles.ts';
import { holdsUp, linesOf, mapWaits } from './orchestrate-waits.tsx';
import { waitsThrough, type Wait } from './waits.ts';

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
  const tile = (key: string, ...rows: readonly WorkRow[]): Tile => ({ key, title: key, sub: '', tone: 'none', value: 1, rows, sum: { open: rows.length, you: 0, building: 0, rest: 0, waiting: 0, snags: 0, planned: 0, plans: {} } });
  const m = mapWaits(undefined, [tile('A', row('a1'), row('a2', ['c1'])), tile('B', row('b1', ['a1', 'gone'])), tile('C', row('c1')), tile('loose:x', row('d1', ['B']))]);
  const lines = (at: string): string[] => linesOf(m, [at]).map((l) => `${l.kind} ${l.from} ${l.to}`).sort();
  expect(lines('B')).toEqual(['by B loose:x', 'on A B']);
  expect(lines('C')).toEqual(['by C A']);
  expect(lines('loose:x')).toEqual(['on A B', 'on B loose:x']);
  expect([...holdsUp(m)].sort()).toEqual([['A', 1], ['B', 1], ['C', 1]]);
});
