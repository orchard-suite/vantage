/**
 * The one Chromium the chat's browser tests share: launched once for the
 * test process and handed to each file that asks. A file gives each case a
 * context of its own and closes its contexts when it ends; the browser
 * ends with the process.
 */
import { chromium, type Browser } from 'playwright-core';
import { findChrome } from '../../../../renderer/src/chrome.ts';

let shared: Promise<Browser> | undefined;

/** The process's browser, launched on the first ask. */
export function sharedBrowser(): Promise<Browser> {
  const chrome = findChrome();
  if (!chrome) throw new Error('the chat e2e needs Chromium: set CHROME_PATH');
  return (shared ??= chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] }));
}

/** Closes every context a file opened, so the next file starts with none. */
export async function closeContexts(browser: Browser | undefined): Promise<void> {
  for (const context of browser?.contexts() ?? []) await context.close();
}
