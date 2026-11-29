import { describe, expect, test } from 'bun:test';
import { toAsk } from './keys.ts';

describe('the keys a reader sees', () => {
  test('a key is asked about once, however often the page names it', () => {
    expect(toAsk(['VAN-12', 'SHOP-2001', 'VAN-12'], new Set(['SHOP-2001']))).toEqual(['VAN-12']);
  });
});
