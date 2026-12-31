import { expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { messages, SlideBrowser, type Message } from './browser.ts';
import { findChrome } from './chrome.ts';
import { pool, sharedDraws, slideOf } from './server.ts';

const slide = (html: string, files: Record<string, Uint8Array> = {}) => ({ html, path: 'a.html', files, width: 40, height: 20, scale: 1 });

test('a request is held to the largest slide, whatever size it asks for', () => {
  expect(slideOf({})).toBe('html is required');
  const s = slideOf({ html: '<p>x</p>', files: { 'a.css': Buffer.from('p{}').toString('base64') }, width: 99999 });
  if (typeof s !== 'object') throw new Error(s);
  expect([s.width, s.height, s.scale, new TextDecoder().decode(s.files['a.css'])]).toEqual([1920, 1080, 2, 'p{}']);
});

test("Chromium's pipe gives each message whole and in order, wherever its pieces break", () => {
  const sent: Message[] = [{ id: 1, result: { data: 'x'.repeat(300) } }, { method: 'Page.loadEventFired', sessionId: 's' }, { id: 2, result: {} }];
  const bytes = Buffer.from(sent.map((m) => `${JSON.stringify(m)}\0`).join(''));
  for (const size of [1, 7, 64, 333, bytes.length]) {
    const heard: Message[] = [];
    const read = messages((m) => heard.push(m));
    for (let i = 0; i < bytes.length; i += size) read(bytes.subarray(i, i + size));
    expect(heard).toEqual(sent);
  }
});

test('a browser that dies with a helper still holding its pipe fails the draw at once, never hangs it', async () => {
  const fake = join(mkdtempSync(join(tmpdir(), 'fake-chrome-')), 'chrome');
  writeFileSync(fake, '#!/bin/sh\necho no display >&2\nsleep 30 >&2 &\nexit 3\n');
  chmodSync(fake, 0o755);
  const b = new SlideBrowser(fake);
  await expect(b.draw(slide('<p>x</p>'))).rejects.toThrow(/^chromium exited 3: .*no display/);
  b.close();
});

test('a browser that dies starts again on its own, waiting longer each time, and stops once closed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-chrome-'));
  const fake = join(dir, 'chrome');
  const starts = join(dir, 'starts');
  writeFileSync(fake, `#!/bin/sh\necho x >> ${starts}\nexit 3\n`);
  chmodSync(fake, 0o755);
  const b = new SlideBrowser(fake, () => undefined, { restartMs: 20 });
  await b.warm();
  const count = (): number => (existsSync(starts) ? readFileSync(starts, 'utf8').split('\n').length - 1 : 0);
  // Started at 0, again near 20 ms, 60 ms, and 140 ms: three or four starts by 200 ms, never one each 20 ms.
  await Bun.sleep(200);
  const seen = count();
  expect(seen).toBeGreaterThanOrEqual(3);
  expect(seen).toBeLessThanOrEqual(5);
  b.close();
  await Bun.sleep(400);
  expect(count()).toBeLessThanOrEqual(seen + 1);
});

test('a browser ends with the process that opened it, even one killed outright, and leaves no folder', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-chrome-'));
  const fake = join(dir, 'chrome');
  const at = join(dir, 'at');
  // It never answers and never heeds its closed pipe, as Chromium does with a browser context open.
  writeFileSync(fake, `#!/bin/sh\necho "$$ $HOME" > ${at}.new\nmv ${at}.new ${at}\nexec sleep 60\n`);
  chmodSync(fake, 0o755);
  const opener = Bun.spawn([process.execPath, '-e', `import { SlideBrowser } from ${JSON.stringify(join(import.meta.dir, 'browser.ts'))}; await new SlideBrowser(${JSON.stringify(fake)}).warm();`], { stdio: ['ignore', 'ignore', 'inherit'] });
  while (!existsSync(at)) await Bun.sleep(10);
  const [pid, home] = readFileSync(at, 'utf8').trim().split(' ') as [string, string];
  opener.kill('SIGKILL');
  const alive = (): boolean => {
    try {
      return process.kill(Number(pid), 0);
    } catch {
      return false;
    }
  };
  while (alive() || existsSync(home)) await Bun.sleep(10);
});

test('callers that ask for one slide at once share one draw, and a draw every caller left is stopped', async () => {
  let draws = 0;
  let stopped = false;
  const draw = sharedDraws((_s, signal) => {
    draws++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve(new Uint8Array([draws])), 20);
      signal.addEventListener('abort', () => (clearTimeout(t), (stopped = true), reject(signal.reason)));
    });
  });
  const s = slide('<p>x</p>');
  const [a, b] = await Promise.all([draw('k', s, new AbortController().signal), draw('k', s, new AbortController().signal)]);
  expect([draws, a.shared, b.shared, b.png[0]]).toEqual([1, false, true, 1]);
  const one = new AbortController();
  const two = new AbortController();
  const left = [draw('j', s, one.signal), draw('j', s, two.signal)].map((p) => p.catch((e: Error) => e.message));
  one.abort();
  expect(stopped).toBe(false);
  two.abort();
  expect(await Promise.all(left)).toEqual(['every caller left', 'every caller left']);
  expect(stopped).toBe(true);
});

test('a draw a caller waits on goes before the draws queued in the background, never waits behind them for a browser, and a shared draw moves up when one joins it', async () => {
  const run = pool(['one']);
  const order: string[] = [];
  let open = (): void => undefined;
  const busy = run({ first: false }, () => new Promise<void>((r) => (open = r)));
  const later = run({ first: false }, async () => void order.push('later'));
  const moved = { first: false };
  const joined = run(moved, async () => void order.push('joined'));
  const waiting = run({ first: true }, async () => void order.push('waiting'));
  moved.first = true;
  open();
  await Promise.all([busy, later, joined, waiting]);
  expect(order).toEqual(['joined', 'waiting', 'later']);

  // With two browsers, the background leaves the first free: a waiting caller takes it at once, never behind a second background draw, and takes it even when the other is free, since it runs above the background.
  const two = pool(['a', 'b']);
  const held: string[] = [];
  await two({ first: true }, async (b) => void held.push(`alone:${b}`));
  expect(held.splice(0)).toEqual(['alone:a']);
  let free = (): void => undefined;
  const back = two({ first: false }, (b) => new Promise<void>((r) => (held.push(`back:${b}`), (free = r))));
  const queued = two({ first: false }, async (b) => void held.push(`queued:${b}`));
  await two({ first: true }, async (b) => void held.push(`waiting:${b}`));
  expect(held).toEqual(['back:b', 'waiting:a']);
  free();
  await Promise.all([back, queued]);
  expect(held).toEqual(['back:b', 'waiting:a', 'queued:b']);
});

test.skipIf(process.platform !== 'darwin')('on a Mac the newest Chrome for Testing is picked before Google Chrome, and CHROME_PATH before both', () => {
  const home = mkdtempSync(join(tmpdir(), 'vantage-home-'));
  const at = (build: number): string => join(home, `Library/Caches/ms-playwright/chromium-${build}/chrome-mac-${process.arch}/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`);
  try {
    for (const build of [999, 1259]) {
      mkdirSync(dirname(at(build)), { recursive: true });
      writeFileSync(at(build), '');
    }
    expect(findChrome({ HOME: home })).toBe(at(1259));
    expect(findChrome({ HOME: home, CHROME_PATH: at(999) })).toBe(at(999));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

const chrome = findChrome();
test.skipIf(!chrome)('the kept browser draws slide after slide, each from its own files and with no script of its own', async () => {
  const b = new SlideBrowser(chrome!);
  try {
    const css = new TextEncoder().encode('body{margin:0;background:#00ff00}');
    // Its script would paint the page red; the policy at its head stops it.
    const first = await b.draw(slide('<!doctype html><link rel="stylesheet" href="a.css"><body><script>document.body.style.background="red"</script>', { 'a.css': css }));
    const second = await b.draw(slide('<!doctype html><body style="margin:0">'));
    expect([pixel(first), pixel(second)]).toEqual(['00ff00', 'ffffff']);
  } finally {
    b.close();
  }
});

/** The color of a PNG's first pixel, as hex. */
function pixel(png: Uint8Array): string {
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const len = new DataView(png.buffer, png.byteOffset + at).getUint32(0);
    const type = new TextDecoder().decode(png.subarray(at + 4, at + 8));
    if (type === 'IDAT') parts.push(Buffer.from(png.subarray(at + 8, at + 8 + len)));
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(parts));
  return Buffer.from(raw.subarray(1, 4)).toString('hex');
}
