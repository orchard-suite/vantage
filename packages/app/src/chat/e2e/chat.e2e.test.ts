/**
 * Sprout's chat end to end: a real browser on the built app, against a
 * whole hub with its engine on several copies. Only Claude Code is a
 * stand-in (`playbook.ts`). Needs the app built (`bun run build`) and a
 * Chromium (`findChrome`).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chromium, type Browser, type Page } from 'playwright-core';
import { findChrome } from '../../../../renderer/src/chrome.ts';
import { startChatHub, type ChatHub } from './hub.ts';
import { expectResume, RESUMED_ANSWER, SLOW_WORDS } from './playbook.ts';

const LONG = 60_000;
let hub: ChatHub;
let browser: Browser;

beforeAll(async () => {
  const chrome = findChrome();
  if (!chrome) throw new Error('the chat e2e needs Chromium: set CHROME_PATH');
  hub = await startChatHub();
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
});

afterAll(async () => {
  await browser?.close();
  await hub?.close();
});

async function newChat(): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${hub.url}/sprout`);
  return page;
}

const box = (page: Page) => page.getByRole('textbox', { name: 'Message Sprout' });

async function send(page: Page, text: string): Promise<void> {
  await box(page).fill(text);
  await box(page).press('Enter');
}

const idle = (page: Page) => page.getByRole('button', { name: 'Stop generation' }).waitFor({ state: 'hidden' });

describe("Sprout's chat in a browser", () => {
  test(
    'a message goes to Sprout, its answer streams in, and the conversation is still there after a reload',
    async () => {
      const page = await newChat();
      await send(page, 'Draw the shop');
      await page.waitForURL(/\/sprout\/[^/]+$/);
      await page.getByText('You said: Draw the shop').waitFor();
      expect(await box(page).textContent()).toBe('');
      await page.reload();
      await page.getByText('You said: Draw the shop').waitFor();
      expect(await page.getByText('Draw the shop', { exact: true }).count()).toBeGreaterThan(0);
    },
    LONG,
  );

  test(
    'a message sent while Sprout answers waits in the queue, then goes once the answer ends',
    async () => {
      const page = await newChat();
      await send(page, 'Answer slowly');
      await page.getByText('word2', { exact: false }).waitFor();
      await send(page, 'And the dock');
      await page.getByRole('listitem', { name: 'Queued message 1 of 1, not sent' }).waitFor();
      await page.getByText('You said: And the dock').waitFor({ timeout: 20_000 });
      await page.getByRole('listitem', { name: /Queued message/ }).waitFor({ state: 'detached' });
      expect(await page.getByText(`word${SLOW_WORDS}`, { exact: false }).count()).toBe(1);
    },
    LONG,
  );

  test(
    'Send now stops the answer under way for the queued message, and Stop ends an answer',
    async () => {
      const page = await newChat();
      await send(page, 'Count slowly');
      await page.getByText('word2', { exact: false }).waitFor();
      await send(page, 'Draw the yard instead');
      const queued = page.getByRole('listitem', { name: 'Queued message 1 of 1, not sent' });
      await queued.getByRole('button', { name: 'Send now' }).click();
      await page.getByText('You said: Draw the yard instead').waitFor();
      expect(await page.getByText(`word${SLOW_WORDS}`, { exact: false }).count()).toBe(0);

      await send(page, 'Go on slowly');
      await page.getByText('word2', { exact: false }).last().waitFor();
      await page.getByRole('button', { name: 'Stop generation' }).click();
      await idle(page);
      expect(await page.getByText(`word${SLOW_WORDS}`, { exact: false }).count()).toBe(0);
    },
    LONG,
  );

  test(
    "Sprout's question waits for the person, and their choice goes back to it",
    async () => {
      const page = await newChat();
      await send(page, 'Please ask me');
      await page.getByText('Which shop?').first().waitFor();
      await page.getByRole('button', { name: /North/ }).first().click();
      await page.getByText('You chose North.').waitFor();
      await page.getByText('Which shop? North').first().waitFor();
    },
    LONG,
  );

  test(
    "Sprout's plan waits for a yes: words sent ask for a change, and Approve plan lets it start",
    async () => {
      const page = await newChat();
      await send(page, 'Make a plan');
      await page.getByText('Draw the shop').first().waitFor();
      await page.getByRole('button', { name: 'Approve plan' }).waitFor();
      await send(page, 'Add the yard');
      await page.getByText('Changing the plan: Add the yard').waitFor();
      await page.getByText('You asked for changes: Add the yard').waitFor();
      await page.getByRole('button', { name: 'Approve plan' }).click();
      await page.getByText('Starting on the plan.').waitFor();
      await page.getByText('You approved the plan.').waitFor();
      expect(await page.getByRole('button', { name: 'Approve plan' }).count()).toBe(0);
    },
    LONG,
  );

  test(
    '/clear starts a fresh session for the next message, under a New session rule',
    async () => {
      const page = await newChat();
      await send(page, 'Draw the shop');
      await page.getByText('You said: Draw the shop').waitFor();
      const before = hub.claude.starts.length;
      await send(page, '/clear');
      await page.getByText('Your next message starts a fresh session').waitFor();
      await send(page, 'Start over');
      await page.getByText('You said: Start over').waitFor();
      await page.getByRole('separator', { name: 'New session' }).waitFor();
      await page.getByText('Your next message starts a fresh session').waitFor({ state: 'detached' });
      // The fresh turn began a session of its own, not the old one resumed.
      expect(hub.claude.starts.length).toBe(before + 1);
      expect(hub.claude.starts.at(-1)?.resume).toBeUndefined();
    },
    LONG,
  );

  // Last: it stops three of the engine's four copies.
  test(
    'a turn moved too often ends with Resume, which goes on with it under a Resumed rule',
    async () => {
      const page = await newChat();
      await send(page, 'Please hold');
      await page.getByText('Working on it').waitFor();
      for (let move = 0; move < 3; move++) {
        const deadline = Date.now() + 10_000;
        while (!(await hub.stopBusyCopy())) {
          if (Date.now() > deadline) throw new Error(`no copy took the turn before move ${move + 1}`);
          await Bun.sleep(50);
        }
      }
      await page.getByText('The hub restarted too many times while this turn ran.', { exact: false }).waitFor({ timeout: 20_000 });
      expectResume();
      await page.getByRole('button', { name: 'Resume conversation' }).click();
      await page.getByRole('separator', { name: 'Resumed' }).waitFor();
      await page.getByText(RESUMED_ANSWER).waitFor();
      await page.getByRole('button', { name: 'Resume conversation' }).waitFor({ state: 'detached' });
    },
    LONG,
  );
});
