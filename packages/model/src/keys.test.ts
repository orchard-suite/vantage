import { expect, test } from 'bun:test';
import { citesKey, keyPrefix, keysIn, splitKeys } from './keys.ts';

test('a key is read in running text only whole, each once, and cutting text at its keys keeps every character', () => {
  // an item key and a record citation are read in running text, each once, in order
  {
    expect(keysIn('See SW-12 and SHOP-2001, then SW-12 again.')).toEqual(['SW-12', 'SHOP-2001']);
    expect(keyPrefix('SHOP-2001')).toBe('SHOP');
  }
  // a key inside a word, a path, an address, a version, or a longer dashed run is not one
  {
    expect(keysIn('xSW-12 docs/SW-12 #SW-12 decision:SHOP-2001 SW-12-3 SW-1.2 SW-12a a.SW-12 SW-12x')).toEqual([]);
    expect(keysIn('lower-12 S-1')).toEqual([]);
  }
  // cutting text at its keys keeps every character
  {
    const text = 'Ship SW-12 (and SHOP-2001).';
    const pieces = splitKeys(text);
    expect(pieces).toEqual([{ text: 'Ship ' }, { key: 'SW-12' }, { text: ' (and ' }, { key: 'SHOP-2001' }, { text: ').' }]);
    expect(pieces.map((p) => ('key' in p ? p.key : p.text)).join('')).toBe(text);
  }
  // a text cites a key only whole: a longer dashed run or a longer number is another thing
  {
    expect(citesKey('Moved from SW-15 to SHOP-1.', 'SHOP-1')).toBe(true);
    expect(citesKey('(SW-1), SW-1. and SW-1: all cite it', 'SW-1')).toBe(true);
    expect(citesKey('Requirements BR-SW-001 to BR-SW-011.', 'SW-1')).toBe(false);
    expect(citesKey('Requirements BR-SW-1 to BR-SW-11.', 'SW-1')).toBe(false);
    expect(citesKey('SW-11 and SW-10', 'SW-1')).toBe(false);
    expect(citesKey('docs/SW-1 and SW-1.2', 'SW-1')).toBe(false);
  }
});

