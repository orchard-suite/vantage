// upstream: t3code apps/web/src/components/Sidebar.logic.test.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import { generateSpreadPinOrderKeys, pinOrderKeyBetween, topOfPinnedRunOrderKey } from './order-key.ts';

describe('pinOrderKeyBetween', () => {
  it('stays strictly ordered under repeated top insertion', () => {
    let head: string | null = null;
    const keys: string[] = [];
    for (let i = 0; i < 100; i += 1) {
      const key: string = pinOrderKeyBetween(null, head)!;
      expect(key).not.toBeNull();
      if (head !== null) expect(key < head).toBe(true);
      keys.push(key);
      head = key;
    }
    expect(new Set(keys).size).toBe(100);
  });

  it('stays strictly ordered under repeated middle insertion', () => {
    let low = pinOrderKeyBetween(null, null)!;
    let high = pinOrderKeyBetween(low, null)!;
    for (let i = 0; i < 100; i += 1) {
      const key: string = pinOrderKeyBetween(low, high)!;
      expect(low < key && key < high).toBe(true);
      if (i % 2 === 0) low = key;
      else high = key;
    }
  });

  it('answers none for keys that are corrupt or out of order, so the caller rewrites the section', () => {
    expect(pinOrderKeyBetween('ba', null)).toBeNull();
    expect(pinOrderKeyBetween('t', 'g')).toBeNull();
    expect(pinOrderKeyBetween('T', null)).toBeNull();
  });

  it('places a new pin above the smallest key held', () => {
    const top = topOfPinnedRunOrderKey(['t', undefined, 'g', null])!;
    expect(top < 'g').toBe(true);
    expect(topOfPinnedRunOrderKey([])).not.toBeNull();
  });
});

describe('generateSpreadPinOrderKeys', () => {
  it.each([1, 676])('leaves unique, insertable keys for %i conversations', (count) => {
    const keys = generateSpreadPinOrderKeys(count);
    expect(keys).toHaveLength(count);
    expect(new Set(keys).size).toBe(count);
    expect([...keys].sort()).toEqual(keys);
    for (let index = 0; index < keys.length; index += 1) {
      const before = keys[index - 1] ?? null;
      const after = keys[index]!;
      expect(after).toMatch(/^[a-z]*[b-z]$/);
      const between = pinOrderKeyBetween(before, after);
      expect(between).not.toBeNull();
      expect(between! < after).toBe(true);
      if (before !== null) expect(between! > before).toBe(true);
    }
  });
});
