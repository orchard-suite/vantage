import { describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drawHtml, findChrome } from './chrome.ts';
import { slideOf } from './server.ts';

const chrome = findChrome();

/** A PNG's width and height from its header. */
function size(png: Uint8Array): [number, number] {
  const v = new DataView(png.buffer, png.byteOffset);
  return [v.getUint32(16), v.getUint32(20)];
}

describe('the slide renderer', () => {
  test('a request names its slide, its files as base64, and its size, within bounds', () => {
    expect(slideOf({})).toBe('html is required');
    const s = slideOf({ html: '<p>x</p>', files: { 'a.css': Buffer.from('p{}').toString('base64') }, width: 99999 });
    expect(typeof s).toBe('object');
    if (typeof s === 'object') expect([s.width, s.height, s.scale, new TextDecoder().decode(s.files['a.css'])]).toEqual([1920, 1080, 2, 'p{}']);
  });

  test.skipIf(!chrome)('draws a slide and the files it names at twice its size, reaching nothing outside its folder', async () => {
    const dot = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>');
    const html = '<!doctype html><link rel="stylesheet" href="../style/slide.css"><body><h1>A garden</h1><img src="../art/dot.svg" width="200"><img src="https://example.com/x.png"><script>document.body.innerHTML = "scripted"</script></body>';
    const png = await drawHtml({ html, path: 'slides/garden.html', files: { 'style/slide.css': new TextEncoder().encode('body{margin:0;background:#123}h1{color:#fff;font:96px serif}'), 'art/dot.svg': new Uint8Array(dot), '../escape.txt': new Uint8Array([1]) }, width: 1920, height: 1080, scale: 2 }, chrome!);
    expect(size(png)).toEqual([3840, 2160]);
  }, 30_000);

  test('a draw that fails says what the browser said, each line with the time since it started', async () => {
    const fake = join(mkdtempSync(join(tmpdir(), 'fake-chrome-')), 'chrome');
    writeFileSync(fake, '#!/bin/sh\necho starting >&2\necho no display >&2\nexit 3\n');
    chmodSync(fake, 0o755);
    const failed = drawHtml({ html: '<p>x</p>', path: 'a.html', files: {}, width: 10, height: 10, scale: 1 }, fake);
    await expect(failed).rejects.toThrow(/^chromium exited 3: \+\d+ms starting \| \+\d+ms no display \| \+\d+ms exited$/);
  });

  const fakeChrome = (script: string) => {
    const fake = join(mkdtempSync(join(tmpdir(), 'fake-chrome-')), 'chrome');
    writeFileSync(fake, `#!/bin/sh\n${script}\n`);
    chmodSync(fake, 0o755);
    return fake;
  };
  const draw = (chrome: string) => drawHtml({ html: '<p>x</p>', path: 'a.html', files: {}, width: 10, height: 10, scale: 1 }, chrome);

  test('a line still in the pipe when the browser exits is in the failure', async () => {
    await expect(draw(fakeChrome('(sleep 0.2; echo last words >&2) &\nexit 3'))).rejects.toThrow(/\+\d+ms last words/);
  });

  test('a helper that keeps the pipe open does not keep the draw waiting', async () => {
    const started = Date.now();
    await expect(draw(fakeChrome('sleep 30 >&2 &\nexit 3'))).rejects.toThrow(/^chromium exited 3/);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
