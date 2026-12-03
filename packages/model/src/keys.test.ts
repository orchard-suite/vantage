import { describe, expect, test } from 'bun:test';
import { asideOf, citesKey, keyPrefix, keysIn, splitKeys } from './keys.ts';

describe('text shaped like a key', () => {
  test('an item key and a record citation are read in running text, each once, in order', () => {
    expect(keysIn('See SW-12 and SHOP-2001, then SW-12 again.')).toEqual(['SW-12', 'SHOP-2001']);
    expect(keyPrefix('SHOP-2001')).toBe('SHOP');
  });

  test('a key inside a word, a path, an address, a version, or a longer dashed run is not one', () => {
    expect(keysIn('xSW-12 docs/SW-12 #SW-12 decision:SHOP-2001 SW-12-3 SW-1.2 SW-12a a.SW-12 SW-12x')).toEqual([]);
    expect(keysIn('lower-12 S-1')).toEqual([]);
  });

  test('cutting text at its keys keeps every character', () => {
    const text = 'Ship SW-12 (and SHOP-2001).';
    const pieces = splitKeys(text);
    expect(pieces).toEqual([{ text: 'Ship ' }, { key: 'SW-12' }, { text: ' (and ' }, { key: 'SHOP-2001' }, { text: ').' }]);
    expect(pieces.map((p) => ('key' in p ? p.key : p.text)).join('')).toBe(text);
  });

  test('a text cites a key only whole: a longer dashed run or a longer number is another thing', () => {
    expect(citesKey('Moved from SW-15 to SHOP-1.', 'SHOP-1')).toBe(true);
    expect(citesKey('(SW-1), SW-1. and SW-1: all cite it', 'SW-1')).toBe(true);
    expect(citesKey('Requirements BR-SW-001 to BR-SW-011.', 'SW-1')).toBe(false);
    expect(citesKey('Requirements BR-SW-1 to BR-SW-11.', 'SW-1')).toBe(false);
    expect(citesKey('SW-11 and SW-10', 'SW-1')).toBe(false);
    expect(citesKey('docs/SW-1 and SW-1.2', 'SW-1')).toBe(false);
  });

  test("a link's aside follows its key, unless the words after it already say it", () => {
    const link = { url: 'https://hub.example.com/w/shop/work/SW-9', aside: 'discarded, see SW-9' };
    expect(asideOf(link, ' moved on.')).toBe(' (discarded, see SW-9)');
    expect(asideOf(link, ' (discarded, see SW-9)')).toBe('');
    expect(asideOf(link, ' is discarded: a person discarded it')).toBe('');
    expect(asideOf({ url: link.url }, ' moved on.')).toBe('');
  });
});
