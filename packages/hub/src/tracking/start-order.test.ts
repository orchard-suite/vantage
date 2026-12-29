/** The order epics start in (VAN-3164 point 3): the epic named first is one a person can start whole. */
import { expect, test } from 'bun:test';
import { startOrder, type OrderPart } from './start-order.ts';

const part = (key: string, epic: string | undefined, waits: string[] = [], moving = false): OrderPart => ({ key, ...(epic ? { epic } : {}), waits, moving, free: !waits.length });
const say = (parts: readonly OrderPart[], epics: string[], under?: Map<string, string[]>): string[] =>
  startOrder(parts, epics.map((key) => ({ key })), under).map((e) => `${e.step} ${e.epic}${e.clean ? ` starts at ${e.first}` : ''} behind ${e.behind}/${e.holds}${e.needs.length ? ` needs ${e.needs.map((n) => `${n.epic ?? '?'}:${n.parts.join('+')}`).join(' ')}` : ''}`);

// The lineup puts Orders first, and one job of it is free: the trap a person fell into.
const PRICES = [part('P-1', 'P'), part('P-2', 'P', ['P-1']), part('P-3', 'P', ['P-2'])];
const ORDERS = [part('O-1', 'O'), part('O-2', 'O', ['O-1', 'S-1'])];
const SHOP = [part('S-1', 'S', ['P-2'])];

test('an epic with a free part that also needs unstarted work elsewhere is never the one to start, and what it needs is followed to the end', () => {
  expect(say([...ORDERS, ...SHOP, ...PRICES], ['O', 'S', 'P'])).toEqual(['1 P starts at P-1 behind 2/2', '2 S behind 1/1 needs P:P-1+P-2', '3 O behind 0/0 needs S:S-1 P:P-1+P-2']);
});

test('once what it needs is started, the next epic may start, though nothing shipped yet; a wait on a whole epic is a wait on its parts', () => {
  const started = PRICES.map((p) => ({ ...p, moving: true }));
  expect(say([...ORDERS, part('S-1', 'S', ['P'], true), ...started], ['O', 'S', 'P'], new Map([['P', ['P-1', 'P-2', 'P-3']]]))).toEqual(['1 P behind 2/2', '2 S behind 1/1', '3 O starts at O-1 behind 0/0']);
});

test('two epics that wait on parts of each other still get a place, and neither is called ready', () => {
  expect(say([part('A-1', 'A'), part('A-2', 'A', ['B-1']), part('B-1', 'B', ['A-1'])], ['A', 'B'])).toEqual(['2 A behind 1/1 needs B:B-1', '2 B behind 1/1 needs A:A-1']);
});
