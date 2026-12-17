import { describe, expect, test } from 'bun:test';
import type { Desk } from '../desk/queue.ts';
import type { Load } from '../people/load.ts';
import { aheadOf } from './inbox-ahead.ts';

const list = (total: number) => ({ rows: [], total });
const load = (o: Partial<Load> = {}): Load => ({ userId: 'u', name: 'A User', email: null, open: 0, mirrored: 0, finished: 0, perWeek: 0, weeks: null, over: false, window: 13, ...o });
const desk = (freed: number, waits = 0): Desk => ({ rows: Array.from({ length: freed }, (_, i) => ({ id: `freed:SW-${i}`, form: 'freed', lane: 'start' })) as unknown as Desk['rows'], mentioned: [], counts: { all: 0, approve: 0, answer: 0, do: 0, decide: 0, start: freed, check: 0 }, more: 0, waits: { rows: [], total: waits } });

describe('what is ahead', () => {
  test('counts what is coming, most pressing first, each opening where it lives', () => {
    const facts = aheadOf(desk(2), { running: list(1), stopped: list(0), due: list(3), owned: list(18), load: load({ open: 18, weeks: 1.83, over: false }) });
    expect(facts.map((f) => `${f.n} ${f.text} ${f.href}`)).toEqual(['1 with an agent now /orchestrate?roadmap=schedule', '2 free to start /inbox?lane=start', '3 due soon or late /mine', '18 open items you own /mine', '1.8 wk of open work at your pace /mine']);
  });

  test('counts what the reader waits on, an order its machine holds among them, opening that list', () => {
    expect(aheadOf(desk(0, 4), { running: list(0), stopped: list(0), due: list(0), owned: list(0), load: load() })).toEqual([{ n: '4', text: 'you wait on others for', href: '/inbox?tab=waits' }]);
  });

  test('leaves off what counts nothing, and marks a load that is too much', () => {
    expect(aheadOf(desk(0), { running: list(0), stopped: list(0), due: list(0), owned: list(0), load: load() })).toEqual([]);
    expect(aheadOf(desk(0), { running: list(0), stopped: list(0), due: list(0), owned: list(30), load: load({ open: 30, weeks: 12.4, over: true }) }).at(-1)).toEqual({ n: '12 wk', text: 'of open work at your pace', href: '/mine', over: true });
  });
});
