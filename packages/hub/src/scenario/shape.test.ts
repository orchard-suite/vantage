import { expect, test } from 'bun:test';
import { shapeOf, type Census } from './shape.ts';

// A shape is carried out of the estate it was counted in (DEV-3004), so a workspace's name must never ride along with its counts.
test("a census's workspace names never reach its shape", () => {
  const census = {
    day: '2026-12-01',
    tables: [{ name: 'users', rows: 40, bytes: 1 }],
    spaces: [
      { slug: 'secret-a', name: 'Secret A', id: 'id-a', items: 10, events: 100, eventBytes: 50_000, documents: 3 },
      { slug: 'secret-b', name: 'Secret B', id: 'id-b', items: 0, events: 0, eventBytes: 0, documents: 0 },
      { slug: 'secret-c', name: 'Secret C', id: 'id-c', items: 500, events: 9_000, eventBytes: 4_550_000, documents: 40 },
    ],
    eventTypes: [{ type: 'noted', count: 2_000, bytes: 1 }],
    spreads: { 'events-per-item': { p10: 2, p50: 8, p90: 40, p99: 300, max: 2_000, slug: 'secret-d' } },
  };
  const shape = shapeOf(census satisfies Census);
  expect(JSON.stringify(shape)).not.toMatch(/ecret|id-/);
  expect(shape.spaces).toEqual([{ items: 500, events: 9_000, documents: 40 }, { items: 10, events: 100, documents: 3 }]);
});
