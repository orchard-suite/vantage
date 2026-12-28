/** The wires on the day of runs follow one line of waits, never work beside it. */
import { expect, test } from 'bun:test';
import { waitsThrough, wire, type Wait } from './floor-wires.tsx';

test('a line shows all it waits on and all it frees, not what else those wait on or free, and a loop ends', () => {
  const waits: readonly Wait[] = [['SW-1', 'SW-2'], ['SW-2', 'SW-3'], ['SW-3', 'SW-4'], ['SW-1', 'SW-5'], ['SW-6', 'SW-4']];
  expect(waitsThrough(waits, ['SW-3']).map(([a, b]) => `${a} ${b}`).sort()).toEqual(['SW-1 SW-2', 'SW-2 SW-3', 'SW-3 SW-4']);
  expect(waitsThrough(waits, ['SW-1'])).toHaveLength(4);
  expect(waitsThrough([['SW-1', 'SW-2'], ['SW-2', 'SW-1']], ['SW-1'])).toHaveLength(2);
});

test('a wire reaches a bar above it, and one that starts with no room to its left', () => {
  const a = { left: 0, right: 100, top: 100, bottom: 112 };
  expect(wire(a, { left: 104, right: 140, top: 20, bottom: 32 }).tip).toBe('M103 26l-6 -4v8z');
  expect(wire(a, { left: 60, right: 90, top: 140, bottom: 152 }, true)).toEqual({ line: 'M94 112V133H87V135', tip: 'M87 139l-4 -6h8z' });
});
