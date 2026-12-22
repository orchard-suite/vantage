/** A page the hub answers from a newer release than the app's opens in full, so an open tab never draws a model its code does not know. */
import { afterEach, expect, test } from 'bun:test';
import { builtFor, fetchPage } from './api.ts';
import { PAGE_HEADER, RELEASE_HEADER } from '../../../hub/src/web/app-paths.ts';

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const answering = (release: string): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ title: 'A record', view: { kind: 'record' } }), {
      headers: { 'content-type': 'application/json', [PAGE_HEADER]: '1', [RELEASE_HEADER]: release },
    })) as unknown as typeof fetch;
};

test('a live refresh after the hub released a new model shape opens the page in full instead of crashing the old code', async () => {
  if (typeof location === 'undefined') Object.assign(globalThis, { location: new URL('https://hub.example') });
  const mine = builtFor('1.0.0');
  answering(mine);
  expect((await fetchPage('/w/shop/decisions/SHOP-1')).kind).toBe('page');
  answering(`${mine}-next`);
  expect(await fetchPage('/w/shop/decisions/SHOP-1')).toEqual({ kind: 'elsewhere', href: '/w/shop/decisions/SHOP-1' });
});
