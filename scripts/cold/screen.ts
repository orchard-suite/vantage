/**
 * The screen the cold reader reads a page on (VAN-0014 point 10, VAN-5067):
 * a phone, since the reader is often on one. The world's hub is served
 * to a headless Chromium, the page is drawn by the app with its own
 * styles, and only what that screen shows is read (screen-text.ts), with
 * the line where its first screen ends. One browser serves every page of
 * a world, opened on the first page read.
 */
import { chromium, type Browser } from 'playwright-core';
import { findChrome } from '../../packages/renderer/src/chrome.ts';
import { FIRST_SCREEN_ENDS, screenText } from '../../packages/app/src/testing/screen-text.ts';

/** A phone the size most people hold. */
export const PHONE = { width: 390, height: 844 } as const;

export interface Screen {
  /** A page as the words the screen shows, read as the person whose headers are given. */
  read(path: string, headers: Readonly<Record<string, string>>): Promise<string>;
  close(): Promise<void>;
}

export function phoneScreen(fetch: (r: Request) => Response | Promise<Response>): Screen {
  let server: ReturnType<typeof Bun.serve> | undefined;
  let browser: Promise<Browser> | undefined;
  const started = (): Promise<Browser> => {
    const chrome = findChrome();
    if (!chrome) throw new Error('the cold reader reads pages in Chromium: set CHROME_PATH');
    server ??= Bun.serve({ port: 0, hostname: '127.0.0.1', fetch });
    return (browser ??= chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] }));
  };
  return {
    async read(path, headers) {
      const b = await started();
      const context = await b.newContext({ viewport: PHONE, extraHTTPHeaders: { ...headers } });
      try {
        const page = await context.newPage();
        const answer = await page.goto(`http://127.0.0.1:${server!.port}${path}`, { waitUntil: 'load' });
        if (answer?.status() !== 200) throw new Error(`${path} answered ${answer?.status()}`);
        // The page is read once the app drew it and nothing it waits on is in flight; its live stream stays open, so it is not waited for.
        await page.waitForSelector('#main > *', { timeout: 15_000 });
        await page.waitForFunction(() => !document.querySelector('.shell[aria-busy="true"]'), undefined, { timeout: 15_000 });
        await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => undefined);
        // The app's column as the screen draws it: its top bar, then the page; the bar of places along the foot only marks where the first screen ends.
        return await page.evaluate(screenText, { rootSelector: '.main', firstScreenEnds: FIRST_SCREEN_ENDS });
      } finally {
        await context.close();
      }
    },
    async close() {
      if (browser) await (await browser).close();
      server?.stop(true);
    },
  };
}
