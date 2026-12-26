/** A page another hub release answered is never drawn with this app's code, and a page already drawn is never reloaded under its reader. */
import { afterEach, expect, test } from 'bun:test';
import { readPage, send, type Fetched } from './api.ts';
import { builtFor, forgetRelease, releaseReady } from './release.ts';
import { PAGE_HEADER, RELEASE_HEADER } from '../../../hub/src/web/app-paths.ts';

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
  forgetRelease();
});

const answering = (release: string): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ title: 'A record', view: { kind: 'record' } }), {
      headers: { 'content-type': 'application/json', [PAGE_HEADER]: '1', [RELEASE_HEADER]: release },
    })) as unknown as typeof fetch;
};

test('a release while a reader types keeps their page drawn, and only the next page they open loads it', async () => {
  if (typeof location === 'undefined') Object.assign(globalThis, { location: new URL('https://hub.example') });
  const href = '/w/shop/decisions/SHOP-1';
  forgetRelease();
  builtFor('1.0.0');
  answering('1.0.0');
  const drawn: Fetched = await readPage(href, undefined);
  expect(drawn.kind).toBe('page');
  // An older copy answering mid roll out is no news; a newer one is.
  answering('0.9.0');
  expect(await readPage(href, drawn)).toBe(drawn);
  expect(releaseReady()).toBe(false);
  answering('1.1.0');
  expect(await readPage(href, drawn)).toBe(drawn);
  expect(releaseReady()).toBe(true);
  expect(await readPage('/w/shop/decisions/SHOP-2', undefined)).toEqual({ kind: 'release', href: '/w/shop/decisions/SHOP-2' });
});

test('a write names itself once, so the hub takes an item write from a control that keeps no key of its own', async () => {
  const keys: (string | null)[] = [];
  globalThis.fetch = (async (_: string, init: RequestInit) => {
    keys.push(new Headers(init.headers).get('idempotency-key'));
    return new Response('{}');
  }) as unknown as typeof fetch;
  await send('PUT', '/api/v1/items', { item: 'SW-1' });
  await send('PUT', '/api/v1/items', { item: 'SW-1' });
  await send('PUT', '/api/v1/items', { item: 'SW-1' }, { 'idempotency-key': 'held' });
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).not.toBe(keys[0]!);
  expect(keys[2]).toBe('held');
});
