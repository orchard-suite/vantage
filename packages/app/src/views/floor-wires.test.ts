/** The wires on the day of runs reach their bars. */
import { expect, test } from 'bun:test';
import { wire } from './floor-wires.tsx';

test('a wire reaches a bar above it, and one that starts with no room to its left', () => {
  const a = { left: 0, right: 100, top: 100, bottom: 112 };
  expect(wire(a, { left: 104, right: 140, top: 20, bottom: 32 }).tip).toBe('M103 26l-6 -4v8z');
  expect(wire(a, { left: 60, right: 90, top: 140, bottom: 152 }, true)).toEqual({ line: 'M94 112V133H87V135', tip: 'M87 139l-4 -6h8z' });
});
