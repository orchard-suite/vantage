/**
 * Takes a guide's pictures in a headless Chromium: opens each one's page,
 * does its steps, and keeps the part it names. Like act.ts it runs under
 * Node. The pictures share one browser, a few pages at a time.
 *
 *   node shoot.ts '<ShootAsk as JSON>'    prints one line of JSON, a Shot for each picture
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { atClock, doStep, find, Hand, SEE_MS, settled, whyOf } from './do.ts';
import { stepWords, type Picture } from './walk.ts';

export interface ShootAsk {
  readonly chrome: string;
  readonly base: string;
  readonly pictures: readonly Picture[];
  /** Where the pictures go, each as `<name>.webp`. */
  readonly out: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly state?: string;
  readonly clock?: number;
}
export type Shot = { readonly name: string; readonly width: number; readonly height: number } | { readonly name: string; readonly why: string };

/** A picture is read at about half this many dots on a sharp screen. */
const SCALE = 2;
const QUALITY = 84;
const AT_ONCE = 4;
/** What a step is given to draw, when nobody watches it. */
const DRAWN_MS = 250;
/** A picture holds still: nothing blinks, and nothing is half way. */
const STILL = '*,*::before,*::after{caret-color:transparent!important;animation:none!important;transition:none!important}';

/** The smallest part of the window that holds all a picture keeps, in CSS pixels. */
async function kept(page: Page, p: Picture): Promise<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }> {
  if (!p.of) return { x: 0, y: 0, ...p.size };
  // A part further down its page is brought up, under whatever stays at the page's top.
  const first = find(page, p.of[0]!);
  await first.waitFor({ state: 'visible', timeout: SEE_MS });
  await first.evaluate((el, pad) => {
    const at = el.getBoundingClientRect();
    if (at.top + Math.min(at.height, innerHeight / 2) <= innerHeight) return;
    (el as HTMLElement).style.scrollMarginTop = `${Math.max(pad, 80)}px`;
    el.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, p.pad);
  await page.waitForTimeout(DRAWN_MS);
  const boxes = await Promise.all(p.of.map(async (t) => {
    const l = find(page, t);
    await l.waitFor({ state: 'visible', timeout: SEE_MS });
    return (await l.boundingBox())!;
  }));
  const x = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)) - p.pad));
  const y = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.y)) - p.pad));
  const right = Math.min(p.size.width, Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + p.pad));
  const foot = Math.min(p.size.height, Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + p.pad));
  if (right <= x || foot <= y) throw new Error('what it keeps is outside the window');
  return { x, y, width: right - x, height: foot - y };
}

async function shoot(browser: Browser, ask: ShootAsk, p: Picture): Promise<Shot> {
  const context = await browser.newContext({ viewport: p.size, deviceScaleFactor: SCALE, colorScheme: 'light', reducedMotion: 'reduce', ...(ask.headers ? { extraHTTPHeaders: { ...ask.headers } } : {}), ...(ask.state ? { storageState: ask.state } : {}) });
  try {
    context.setDefaultTimeout(SEE_MS);
    if (ask.clock) await atClock(context, ask.clock);
    const page = await context.newPage();
    const stopped = async (why: string): Promise<Shot> => {
      await page.screenshot({ path: join(ask.out, `${p.name}.stopped.png`), scale: 'css' }).catch(() => undefined);
      return { name: p.name, why };
    };
    const answer = await page.goto(new URL(p.at, ask.base).toString(), { waitUntil: 'load' });
    if ((answer?.status() ?? 0) >= 400) return await stopped(`${p.at} answered ${answer!.status()}`);
    const still = `${STILL}${p.hide.length ? `\n${p.hide.join(',')}{display:none!important}` : ''}`;
    await page.addStyleTag({ content: still });
    await settled(page);
    await page.waitForTimeout(700);
    const mouse = new Hand(page, p.size, false);
    for (const [i, s] of p.steps.entries()) {
      try {
        await doStep(page, mouse, ask.base, s, DRAWN_MS);
        if ('open' in s) await page.addStyleTag({ content: still });
      } catch (e) {
        return await stopped(`it stopped at step ${i + 1}, ${stepWords(s)}: ${whyOf(e)}`);
      }
    }
    try {
      // What is drawn as it comes near, such as a slide, is given the time to come.
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => undefined);
      await page.waitForTimeout(DRAWN_MS);
      const part = await kept(page, p);
      const at = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
      const cdp = await context.newCDPSession(page);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: QUALITY, clip: { ...part, x: part.x + at.x, y: part.y + at.y, scale: 1 } });
      writeFileSync(join(ask.out, `${p.name}.webp`), Buffer.from(data, 'base64'));
      return { name: p.name, width: part.width, height: part.height };
    } catch (e) {
      return await stopped(`it could not be taken: ${whyOf(e)}`);
    }
  } finally {
    await context.close();
  }
}

const ask = JSON.parse(process.argv[2] ?? '{}') as ShootAsk;
mkdirSync(ask.out, { recursive: true });
const browser = await chromium.launch({ executablePath: ask.chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
const shots: Shot[] = [];
const queue = [...ask.pictures];
await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
  for (let p = queue.shift(); p; p = queue.shift()) shots.push(await shoot(browser, ask, p).catch((e: unknown): Shot => ({ name: p!.name, why: whyOf(e) })));
}));
await browser.close();
process.stdout.write(`${JSON.stringify(shots)}\n`);
