/**
 * Sprout's chat end to end: a real browser on the built app, against a
 * whole hub with its engine running. Only Claude Code is a stand-in
 * (`playbook.ts`). Needs the app built (`bun run build`) and a Chromium
 * (`findChrome`).
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { Browser, Page } from 'playwright-core';
import { closeContexts, sharedBrowser } from './browser.ts';
import { startChatHub, type ChatHub } from './hub.ts';

const LONG = 60_000;
let hub: ChatHub;
let browser: Browser;

beforeAll(async () => {
  hub = await startChatHub();
  browser = await sharedBrowser();
}, LONG);

afterAll(async () => {
  await closeContexts(browser);
  await hub?.close();
}, LONG);

const box = (page: Page) => page.getByRole('textbox', { name: 'Message Sprout' });

async function send(page: Page, text: string): Promise<void> {
  await box(page).fill(text);
  await box(page).press('Enter');
}

test(
  'the app and the hub stop agreeing: a message, its answer, a reload, and a choice sent back to Sprout',
  async () => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${hub.url}/sprout`);
    await send(page, 'Draw the shop');
    await page.waitForURL(/\/sprout\/[^/]+$/);
    await page.getByText('You said: Draw the shop').waitFor();
    expect(await box(page).textContent()).toBe('');
    await page.reload();
    await page.getByText('You said: Draw the shop').waitFor();

    await send(page, 'Please ask me');
    await page.getByText('Which shop?').first().waitFor();
    await page.getByRole('button', { name: /North/ }).first().click();
    await page.getByText('You chose North.').waitFor();
  },
  LONG,
);
