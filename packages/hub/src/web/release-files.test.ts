/** A release never takes an open page's code away: every copy answers every kept release's files, and clearing an old release never takes a file a kept one names. */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bare, type TestApp } from '../testing.ts';
import { publishReleaseFiles, releaseFileRoutes } from './release-files.ts';

let t: TestApp;
const root = mkdtempSync(join(tmpdir(), 'release-files-'));

/** A release's build: a shared chunk, and an entry of its own. */
function build(version: string, entry: string): string {
  const dist = join(root, version);
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(join(dist, '.vite'), { recursive: true });
  writeFileSync(join(dist, 'assets', 'shared-AAAA.js'), 'shared');
  writeFileSync(join(dist, 'assets', entry), `entry ${version}`);
  writeFileSync(join(dist, '.vite', 'manifest.json'), '{}');
  return dist;
}

beforeAll(async () => {
  t = await bare();
});
afterAll(async () => {
  await t.ctx.db.close();
  rmSync(root, { recursive: true, force: true });
});

test('a page from the last release loads its code from the next, a newer page loads on a copy of the last, and an old release clears without taking a kept file', async () => {
  const own = (v: string) => ({ 'app.css': () => `css ${v}` });
  const one = { version: '1.0.0', dist: build('1.0.0', 'main-ONE.js'), own: own('1.0.0') };
  const two = { version: '1.1.0', dist: build('1.1.0', 'main-TWO.js'), own: own('1.1.0') };
  await publishReleaseFiles(t.ctx.db, t.ctx.blob, one);
  const oldCopy = releaseFileRoutes(t.ctx, one);
  await publishReleaseFiles(t.ctx.db, t.ctx.blob, two);
  const newCopy = releaseFileRoutes(t.ctx, two);

  expect(await (await newCopy.request('/app/assets/main-ONE.js')).text()).toBe('entry 1.0.0');
  expect(await (await oldCopy.request('/app/assets/main-TWO.js')).text()).toBe('entry 1.1.0');
  const css = await newCopy.request('/app.css?v=1.0.0');
  expect([await css.text(), css.headers.get('cache-control')]).toEqual(['css 1.0.0', 'public, max-age=31536000, immutable']);
  // A release the store never kept answers this copy's file, uncached, so no browser keeps the wrong one.
  expect((await newCopy.request('/app.css?v=0.1.0')).headers.get('cache-control')).toBe('no-store');

  await t.ctx.db.query("update release_files set retired_at = now() - interval '31 days' where version = '1.0.0'");
  const three = { version: '1.2.0', dist: build('1.2.0', 'main-THREE.js'), own: own('1.2.0') };
  expect((await publishReleaseFiles(t.ctx.db, t.ctx.blob, three)).cleared).toEqual(['1.0.0']);
  const newest = releaseFileRoutes(t.ctx, three);
  expect((await newest.request('/app/assets/main-ONE.js')).status).toBe(404);
  expect(await (await newest.request('/app/assets/main-TWO.js')).text()).toBe('entry 1.1.0');
  expect(await (await newest.request('/app/assets/shared-AAAA.js')).text()).toBe('shared');
});
