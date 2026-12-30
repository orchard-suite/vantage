/** A page another hub release answered is drawn only in a shape this app's code knows, and a page already drawn is never reloaded under its reader. */
import { afterEach, expect, test } from 'bun:test';
import { readPage, send, type Fetched } from './api.ts';
import { builtFor, forgetRelease, hasStopped, releaseReady } from './release.ts';
import { PAGE_HEADER, RELEASE_HEADER, SEEN_HEADER } from '../../../hub/src/web/app-paths.ts';

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
  forgetRelease();
});

const answering = (release: string, title = 'A record', shape?: string, seen?: number): void => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ title, view: { kind: 'record' }, ...(shape ? { shape } : {}) }), {
      headers: { 'content-type': 'application/json', [PAGE_HEADER]: '1', [RELEASE_HEADER]: release, ...(seen ? { [SEEN_HEADER]: String(seen) } : {}) },
    })) as unknown as typeof fetch;
};

test('a page open across a release goes on updating, and one whose shape changed keeps its words and says it stopped', async () => {
  if (typeof location === 'undefined') Object.assign(globalThis, { location: new URL('https://hub.example') });
  const href = '/w/shop/decisions/SHOP-1';
  forgetRelease();
  builtFor('1.0.0', { pages: { record: 'r1' }, frame: 'f1' });
  answering('1.0.0', 'Asked', 'r1');
  const asked: Fetched = await readPage(href, undefined);
  // The reader answers after a release that left this page's shape alone: they see it answered.
  answering('1.1.0', 'Answered', 'r1', 7);
  const drawn = await readPage(href, asked);
  expect(drawn).toMatchObject({ kind: 'page', model: { title: 'Answered' }, seen: 7 });
  expect(releaseReady()).toBe(true);
  expect(hasStopped()).toBe(false);
  // A release that changed the shape, or names none, is never drawn with this code.
  for (const shape of ['r2', undefined]) {
    // The page that stays says the place it was read at, never where the hub is now.
    answering('1.2.0', 'New', shape, 9);
    expect(await readPage(href, drawn)).toBe(drawn);
    expect(hasStopped()).toBe(true);
  }
  expect(await readPage('/w/shop/decisions/SHOP-2', undefined)).toEqual({ kind: 'release', href: '/w/shop/decisions/SHOP-2' });
});

test('an older copy answering mid roll out is no news', async () => {
  forgetRelease();
  builtFor('1.0.0', { pages: { record: 'r1' }, frame: 'f1' });
  answering('1.0.0', 'A record', 'r1');
  const drawn = await readPage('/w/shop/decisions/SHOP-1', undefined);
  answering('0.9.0', 'Old', 'r0');
  expect(await readPage('/w/shop/decisions/SHOP-1', drawn)).toBe(drawn);
  expect([releaseReady(), hasStopped()]).toEqual([false, false]);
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
