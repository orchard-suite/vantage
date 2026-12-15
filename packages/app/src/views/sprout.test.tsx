import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { LIST_OPEN_STORAGE_KEY } from '../chat/keys/use-page-shell.ts';
import { page } from '../chat/testing/page.ts';
import { viewKey } from './index.tsx';

withDom();
afterEach(() => localStorage.removeItem(LIST_OPEN_STORAGE_KEY));

describe("Sprout's page", () => {

  test('its view stays mounted between its addresses, where every other page starts fresh', () => {
    expect(viewKey('sprout', '/sprout')).toBe(viewKey('sprout', '/sprout/c1'));
    expect(viewKey('desk', '/')).not.toBe(viewKey('desk', '/w/shop'));
  });

});
