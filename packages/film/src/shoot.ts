/**
 * Takes a guide's pictures in a headless Chromium: opens each one's page,
 * does its steps, and keeps the part it names. Like act.ts it runs under
 * Node. The pictures share one browser, a few pages at a time.
 *
 *   node shoot.ts '<ShootAsk as JSON>'    prints one line of JSON, a Shot for each picture
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type Locator, type Page } from 'playwright-core';
import { atClock, doStep, find, Hand, SEE_MS, settled, whyOf } from './do.ts';
import { said, stepWords, type Picture, type Target } from './walk.ts';

export interface ShootAsk {
  readonly chrome: string;
  readonly base: string;
  readonly pictures: readonly Picture[];
  /** Where the pictures go, each as `<name>.webp`. */
  readonly out: string;
  /** How a line round a thing looks, and a number beside one. */
  readonly pen: { readonly box: string; readonly mark: string; readonly room: number; readonly dot: number };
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
  const c = p.crop;
  const from = { x: x + (c?.x ?? 0), y: y + (c?.y ?? 0) };
  const size = { width: Math.min(right - from.x, c?.width ?? Infinity), height: Math.min(foot - from.y, c?.height ?? Infinity) };
  if (size.width <= 0 || size.height <= 0) throw new Error('what it keeps is outside the window');
  return { ...from, ...size };
}

/** Draws the lines and the numbers a picture asks for, over the page as it stands. One outside what the picture keeps stops it: a list would explain a number nobody sees. */
async function drawn(page: Page, p: Picture, pen: ShootAsk['pen'], part: Awaited<ReturnType<typeof kept>>): Promise<void> {
  const seen = (b: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }, t: Target): void => {
    if (b.x >= part.x + part.width - 4 || b.y >= part.y + part.height - 4 || b.x + b.width <= part.x + 4 || b.y + b.height <= part.y + 4) throw new Error(`${said(t)} is outside the picture`);
  };
  const at = async (t: Target): Promise<Locator> => {
    const l = find(page, t);
    await l.waitFor({ state: 'visible', timeout: SEE_MS }).catch(() => { throw new Error(`${said(t)} is not on the screen`); });
    return l;
  };
  const lines: { left: number; top: number; width?: number; height?: number; words?: string }[] = [];
  for (const t of p.box) {
    const b = (await (await at(t)).boundingBox())!;
    seen(b, t);
    lines.push({ left: b.x - pen.room, top: b.y - pen.room, width: b.width + pen.room * 2, height: b.height + pen.room * 2 });
  }
  for (const [i, m] of p.marks.entries()) {
    const b = await (await at(m.of)).evaluate((e, side) => {
      const box = e.getBoundingClientRect();
      const whole = { x: box.x, y: box.y, width: box.width, height: box.height };
      // A button is one thing to its edge. Anything else is as wide as the words on its first line.
      if (side === 'corner' || side === 'above' || e.matches('button, summary, .btn')) return whole;
      const words: DOMRect[] = [];
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t; t = walk.nextNode()) {
        if (!t.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(t);
        words.push(...range.getClientRects());
      }
      const first = words[0];
      if (!first) return whole;
      const right = Math.max(...words.filter((r) => r.top < first.bottom && r.bottom > first.top).map((r) => r.right));
      return { x: first.x, y: first.y, width: right - first.x, height: first.height };
    }, m.side);
    const d = pen.dot;
    const mid = b.y + b.height / 2 - d / 2;
    const spot = m.side === 'corner' ? { left: b.x - d / 2, top: b.y - d / 2 } : m.side === 'before' ? { left: b.x - d - 8, top: mid } : m.side === 'after' ? { left: b.x + b.width + 8, top: mid } : { left: b.x + b.width / 2 - d / 2, top: b.y - d - 3 };
    const inside = { left: Math.max(part.x + 3, Math.min(spot.left, part.x + part.width - d - 3)), top: Math.max(part.y + 3, Math.min(spot.top, part.y + part.height - d - 3)) };
    seen({ x: spot.left, y: spot.top, width: d, height: d }, m.of);
    lines.push({ ...inside, words: String(i + 1) });
  }
  await page.evaluate(([all, look]) => {
    // A thing over the page, such as a menu, is over anything the page itself holds.
    const home = document.querySelector('dialog[open]') ?? document.body;
    for (const l of all) {
      const el = document.createElement('div');
      el.style.cssText = `position:fixed;pointer-events:none;box-sizing:border-box;left:${l.left}px;top:${l.top}px;${l.words ? look.mark : `${look.box};width:${l.width}px;height:${l.height}px`}`;
      if (l.words) el.textContent = l.words;
      home.append(el);
    }
  }, [lines, pen] as const);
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
      if (p.box.length || p.marks.length) await drawn(page, p, ask.pen, part);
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
