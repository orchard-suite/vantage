import { expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drawHtml } from './chrome.ts';
import { slideOf } from './server.ts';

test('a request is held to the largest slide, whatever size it asks for', () => {
  expect(slideOf({})).toBe('html is required');
  const s = slideOf({ html: '<p>x</p>', files: { 'a.css': Buffer.from('p{}').toString('base64') }, width: 99999 });
  if (typeof s !== 'object') throw new Error(s);
  expect([s.width, s.height, s.scale, new TextDecoder().decode(s.files['a.css'])]).toEqual([1920, 1080, 2, 'p{}']);
});

test('a browser that dies with a helper still holding its pipe fails the draw at once, never hangs it', async () => {
  const fake = join(mkdtempSync(join(tmpdir(), 'fake-chrome-')), 'chrome');
  writeFileSync(fake, '#!/bin/sh\necho no display >&2\nsleep 30 >&2 &\nexit 3\n');
  chmodSync(fake, 0o755);
  const draw = drawHtml({ html: '<p>x</p>', path: 'a.html', files: {}, width: 10, height: 10, scale: 1 }, fake);
  await expect(draw).rejects.toThrow(/^chromium exited 3: .*no display/);
});
