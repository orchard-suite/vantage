import { expect, test } from 'bun:test';
import type { EventData } from '../tracking/state.ts';
import { turnsOf, type TurnEvent } from './item-turns.ts';

const at = (m: number): string => new Date(Date.UTC(2026, 2, 2, 9, m)).toISOString();
const claim = (m: number, run: string, more: object = {}): TurnEvent => ({ at: at(m), agentId: 'g', run, data: { type: 'claimed', userId: 'u', until: at(60), ...more } as EventData });
const stop = (m: number): TurnEvent => ({ at: at(m), agentId: 'g', data: { type: 'released', userId: 'u' } });

test("a turn runs from a claim to its end, holds its run's spend, and is one when the run took its claim back", () => {
  const spent = (usd: number) => ({ usd, tokens: 0, peak: 0 });
  const t = turnsOf([claim(0, 'a'), stop(5), claim(6, 'a', { back: true }), stop(10), claim(20, 'b'), claim(30, 'c')], true, new Map([['a', [{ at: at(3), spent: spent(1) }, { at: at(12), spent: spent(0.5) }]], ['c', [{ at: at(29), spent: spent(2) }]]]))!;
  expect(t.turns).toEqual([
    { from: at(30), run: 'c', usd: 2 },
    { from: at(20), to: at(30), run: 'b' },
    { from: at(0), to: at(10), run: 'a', usd: 1.5 },
  ]);
  expect(t.minutes).toBe(20);
  // A person's own claim is no agent's turn; one the hub made for a run is, and the run's own claim on it begins no second.
  expect(turnsOf([{ ...claim(0, 'a'), agentId: null }], false)).toBeUndefined();
  const forRun = (m: number, run: string): TurnEvent => ({ ...claim(m, run, { agentId: 'g', run }), agentId: null, run: null });
  expect(turnsOf([forRun(0, 'a'), claim(1, 'a'), stop(5), forRun(9, 'a'), stop(12)], false)!.turns).toEqual([
    { from: at(9), to: at(12), run: 'a' },
    { from: at(0), to: at(5), run: 'a' },
  ]);
});
