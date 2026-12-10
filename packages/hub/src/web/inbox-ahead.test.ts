import { describe, expect, test } from 'bun:test';
import type { Desk } from '../desk/queue.ts';
import type { Load } from '../people/load.ts';
import { aheadOf } from './inbox-ahead.ts';

const list = (total: number) => ({ rows: [], total });
const load = (o: Partial<Load> = {}): Load => ({ userId: 'u', name: 'A User', email: null, open: 0, mirrored: 0, finished: 0, perWeek: 0, weeks: null, over: false, window: 13, ...o });
const desk = (freed: number): Desk => ({ rows: Array.from({ length: freed }, (_, i) => ({ id: `freed:SW-${i}`, form: 'freed', lane: 'check' })) as unknown as Desk['rows'], mentioned: [], counts: { all: 0, approve: 0, answer: 0, do: 0, decide: 0, check: freed }, more: 0 });

describe('what is ahead', () => {
  test('counts what is coming, most pressing first, each opening where it lives', () => {
    const facts = aheadOf(desk(2), { running: list(1), stopped: list(0), due: list(3), owned: list(18), load: load({ open: 18, weeks: 1.83, over: false }) });
    expect(facts.map((f) => `${f.n} ${f.text} ${f.href}`)).toEqual(['1 with an agent now /floor', '2 free to start /inbox?tab=upkeep', '3 due soon or late /mine', '18 open that you own /mine', '1.8 wk of open work at your pace /mine']);
  });

  test('leaves off what counts nothing, and marks a load that is too much', () => {
    expect(aheadOf(desk(0), { running: list(0), stopped: list(0), due: list(0), owned: list(0), load: load() })).toEqual([]);
    expect(aheadOf(desk(0), { running: list(0), stopped: list(0), due: list(0), owned: list(30), load: load({ open: 30, weeks: 12.4, over: true }) }).at(-1)).toEqual({ n: '12 wk', text: 'of open work at your pace', href: '/mine', over: true });
  });
});
