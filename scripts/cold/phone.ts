/**
 * The phone the cold reader reads on: a headless Chromium driven by
 * Playwright under Node, its own runtime, in a process of its own
 * (screen.ts starts it). Under Bun, Playwright's link to the browser now
 * and then stops answering: a page's load or the browser's start never
 * comes back, and not even Playwright's own deadline fires.
 *
 * It reads one request a line on stdin, `{"id", "url", "headers"}`, and
 * answers each on stdout, `{"id", "text"}` or `{"id", "error"}`.
 *
 *   node scripts/cold/phone.ts <chrome>
 */
import { createInterface } from 'node:readline';
import { chromium } from 'playwright-core';
import { FIRST_SCREEN_ENDS, screenText } from '../../packages/app/src/testing/screen-text.ts';

/** A phone the size most people hold. */
const PHONE = { width: 390, height: 844 } as const;

interface Ask {
  readonly id: number;
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

const chrome = process.argv[2];
if (!chrome) throw new Error('usage: node scripts/cold/phone.ts <chrome>');
const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });

async function read(ask: Ask): Promise<string> {
  const context = await browser.newContext({ viewport: PHONE, extraHTTPHeaders: { ...ask.headers } });
  try {
    const page = await context.newPage();
    const answer = await page.goto(ask.url, { waitUntil: 'load' });
    if (answer?.status() !== 200) throw new Error(`${new URL(ask.url).pathname} answered ${answer?.status()}`);
    // The page is read once the app drew it and nothing it waits on is in flight; its live stream stays open, so it is not waited for.
    await page.waitForSelector('#main > *', { timeout: 15_000 });
    await page.waitForFunction(() => !document.querySelector('.shell[aria-busy="true"]'), undefined, { timeout: 15_000 });
    await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
    // The app's column as the screen draws it: its top bar, then the page; the bar of places along the foot only marks where the first screen ends.
    return await page.evaluate(screenText, { rootSelector: '.main', firstScreenEnds: FIRST_SCREEN_ENDS });
  } finally {
    await context.close();
  }
}

const say = (line: Record<string, unknown>): void => void process.stdout.write(`${JSON.stringify(line)}\n`);
say({ ready: true });
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const ask = JSON.parse(line) as Ask;
  try {
    say({ id: ask.id, text: await read(ask) });
  } catch (e) {
    say({ id: ask.id, error: e instanceof Error ? e.message.split('\n')[0] : String(e) });
  }
}
await browser.close();
