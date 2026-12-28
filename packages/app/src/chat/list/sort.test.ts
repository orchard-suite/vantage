// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import { activeSortKey, generateSpreadPinOrderKeys, pinOrderKeyBetween, planPinnedReorder, resolveSettledTimestamp, sortActive, sortPinned, sortSettled } from './sort.ts';

describe('resolveSettledTimestamp', () => {
  it('prefers the settled stamp over later activity', () => {
    expect(resolveSettledTimestamp({ settledAt: '2026-03-09T10:00:00.000Z', sentAt: '2026-03-09T11:00:00.000Z', updatedAt: '2026-03-09T12:00:00.000Z' })).toBe('2026-03-09T10:00:00.000Z');
  });
});

describe('sortSettled', () => {
  it("counts the end of Sprout's turn as activity", () => {
    const sorted = sortSettled([
      { id: 'message-only', sentAt: '2026-03-09T10:04:00.000Z', updatedAt: '2026-03-09T09:00:00.000Z' },
      { id: 'answered-later', sentAt: '2026-03-09T10:00:00.000Z', endedAt: '2026-03-09T10:30:00.000Z', updatedAt: '2026-03-09T09:00:00.000Z' },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['answered-later', 'message-only']);
  });
});

describe('planPinnedReorder with hidden rows', () => {
  it('gives keyless rows keys without taking a hidden row\'s', () => {
    const reserved = generateSpreadPinOrderKeys(6);
    const keysById = new Map<string, string | null>([['a', null], ['b', null], ['c', null], ...reserved.map((key, i) => [`hidden-${i}`, key] as const)]);
    const assignments = planPinnedReorder({ orderedIds: ['c', 'a', 'b'], keysById, movedId: 'c' });
    expect(assignments.map(({ id }) => id)).toEqual(['c', 'a', 'b']);
    const keys = assignments.map(({ orderKey }) => orderKey);
    expect(keys).toEqual([...keys].sort());
    expect(new Set(keys).size).toBe(3);
    expect(keys.every((key) => !reserved.includes(key))).toBe(true);
  });

  it('writes only the moved row when a key fits between its neighbors', () => {
    const keysById = new Map([['a', 'g'], ['b', 'n'], ['c', 't']]);
    const [only, ...rest] = planPinnedReorder({ orderedIds: ['a', 'c', 'b'], keysById, movedId: 'c' });
    expect(rest).toEqual([]);
    expect(only!.id).toBe('c');
    expect(only!.orderKey > 'g' && only!.orderKey < 'n').toBe(true);
  });
});

describe('sortPinned', () => {
  it('sorts keyed pins by key ahead of keyless pins, the newest pinned first', () => {
    const sorted = sortPinned([
      { id: 'keyless-old', createdAt: '2026-03-09T08:00:00.000Z' },
      { id: 'second', createdAt: '2026-03-09T09:00:00.000Z', pinKey: 't' },
      { id: 'keyless-new', createdAt: '2026-03-09T12:00:00.000Z' },
      { id: 'first', createdAt: '2026-03-09T07:00:00.000Z', pinKey: 'g' },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['first', 'second', 'keyless-new', 'keyless-old']);
  });
});

describe('sortActive', () => {
  it('puts the ones written to, begun, or brought back last on top, and lets a key from before the list had days place nothing', () => {
    const sorted = sortActive([
      { id: 'arranged-first', createdAt: '2026-03-09T09:00:00.000Z', activeKey: 'f' },
      { id: 'written', createdAt: '2026-03-01T09:00:00.000Z', sentAt: '2026-03-09T11:30:00.000Z' },
      { id: 'new', createdAt: '2026-03-09T11:00:00.000Z' },
      { id: 'arranged-last', createdAt: '2026-03-09T12:00:00.000Z', unsettledAt: '2026-03-09T13:00:00.000Z', activeKey: 't' },
      { id: 'returned', createdAt: '2026-03-01T09:00:00.000Z', unsettledAt: '2026-03-09T12:00:00.000Z' },
    ]);
    expect(sorted.map((c) => c.id)).toEqual(['arranged-last', 'returned', 'written', 'new', 'arranged-first']);
  });

  it('places a moved conversation between ones nobody moved without moving them', () => {
    const newer = { id: 'newer', createdAt: '2026-03-09T12:00:00.000Z' };
    const older = { id: 'older', createdAt: '2026-03-09T10:00:00.000Z' };
    const arranged = { id: 'arranged', createdAt: '2026-03-01T09:00:00.000Z', activeKey: pinOrderKeyBetween(activeSortKey(newer), activeSortKey(older))! };
    const brandNew = { id: 'brand-new', createdAt: '2026-03-10T09:00:00.000Z' };
    expect(sortActive([older, arranged, newer, brandNew]).map((c) => c.id)).toEqual(['brand-new', 'newer', 'arranged', 'older']);
  });
});
