/**
 * Takes a guide's pictures in a headless Chromium: opens each one's page,
 * does its steps, and keeps the part it names; then its practices, each a
 * picture before every press a reader is asked for. Like act.ts it runs
 * under Node. They share one browser, a few pages at a time.
 *
 *   node shoot.ts <file with the ShootAsk as JSON>    prints one line of JSON, a Shot for each picture
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright-core';
import { atClock, doStep, find, Hand, Quiet, SEE_MS, whyOf } from './do.ts';
import type { Clock } from './clock.ts';
import type { Place, PracticeCopy } from '@vantage/render';
import { said, stepWords, type Picture, type Practice, type Target } from './walk.ts';

export interface ShootAsk {
  readonly chrome: string;
  readonly base: string;
  readonly pictures: readonly Picture[];
  readonly practices: readonly Practice[];
  /** Where the pictures go, each as `<name>.webp`. */
  readonly out: string;
  /** How a line round a thing looks, and a number beside one. */
  readonly pen: { readonly box: string; readonly mark: string; readonly room: number; readonly dot: number };
  /** Words on a screen that failed: it is not taken. */
  readonly faults: readonly string[];
  readonly headers?: Readonly<Record<string, string>>;
  readonly state?: string;
  readonly clock?: Clock;
}
/** What a number of a picture counts, in shares of the picture: where its dot is, and the thing itself. */
export interface MarkPlace {
  readonly dot: readonly [number, number];
  readonly of: Place;
}
export type Shot = { readonly name: string; readonly width: number; readonly height: number; readonly marks?: readonly MarkPlace[] } | { readonly name: string; readonly why: string };
export type Practiced = { readonly name: string; readonly copy: PracticeCopy } | { readonly name: string; readonly why: string };
export interface ShootAnswer {
  readonly shots: readonly Shot[];
  readonly practices: readonly Practiced[];
}

/** A picture is read at about half this many dots on a sharp screen. */
const SCALE = 2;
const QUALITY = 84;
/** The window a practice is done in. Its pictures fill a page's width and a reader waits for each, so they are drawn a little less sharp. */
const STAGE = { width: 1280, height: 760 } as const;
const STAGE_SCALE = 1.5;
const STAGE_QUALITY = 78;
const AT_ONCE = 8;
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
async function drawn(page: Page, p: Picture, pen: ShootAsk['pen'], part: Awaited<ReturnType<typeof kept>>): Promise<MarkPlace[]> {
  const places: MarkPlace[] = [];
  const share = (n: number, of: number): number => Math.round(Math.min(1, Math.max(0, n / of)) * 10_000) / 10_000;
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
    const thing = await at(m.of);
    const all = (await thing.boundingBox())!;
    const b = await thing.evaluate((e, side) => {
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
    const from = { x: share(all.x - part.x, part.width), y: share(all.y - part.y, part.height) };
    places.push({ dot: [share(inside.left + d / 2 - part.x, part.width), share(inside.top + d / 2 - part.y, part.height)], of: { ...from, w: share(all.x + all.width - part.x, part.width) - from.x, h: share(all.y + all.height - part.y, part.height) - from.y } });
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
  return places;
}

async function opened(browser: Browser, ask: ShootAsk, viewport: { readonly width: number; readonly height: number }, scale: number): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { ...viewport }, deviceScaleFactor: scale, colorScheme: 'light', reducedMotion: 'reduce', ...(ask.headers ? { extraHTTPHeaders: { ...ask.headers } } : {}), ...(ask.state ? { storageState: ask.state } : {}) });
  context.setDefaultTimeout(SEE_MS);
  if (ask.clock) await atClock(context, ask.clock);
  return context;
}

/** Stops at a screen that shows the app failed: a guide would teach the fault. */
async function sound(page: Page, faults: readonly string[]): Promise<void> {
  for (const words of faults) if (await page.getByText(words).filter({ visible: true }).count()) throw new Error(`the screen says "${words}"`);
}

const stillCss = (hide: readonly string[]): string => `${STILL}${hide.length ? `\n${hide.join(',')}{display:none!important}` : ''}`;

/** Does a practice once, and keeps the screen before each press its reader is asked for. */
async function practice(browser: Browser, ask: ShootAsk, p: Practice): Promise<Practiced> {
  const context = await opened(browser, ask, STAGE, STAGE_SCALE);
  try {
    const page = await context.newPage();
    const quiet = new Quiet(page);
    const stopped = async (why: string): Promise<Practiced> => {
      await page.screenshot({ path: join(ask.out, `${p.name}.stopped.png`), scale: 'css' }).catch(() => undefined);
      return { name: p.name, why };
    };
    const answer = await page.goto(new URL(p.at, ask.base).toString(), { waitUntil: 'load' });
    if ((answer?.status() ?? 0) >= 400) return await stopped(`${p.at} answered ${answer!.status()}`);
    await page.addStyleTag({ content: stillCss(p.hide) });
    await quiet.wait();
    const cdp = await context.newCDPSession(page);
    let n = 0;
    const keep = async (): Promise<string> => {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: STAGE_QUALITY });
      const file = `${p.name}-${++n}.webp`;
      writeFileSync(join(ask.out, file), Buffer.from(data, 'base64'));
      return file;
    };
    const mouse = new Hand(page, STAGE, false);
    const steps: { img: string; say: string; box: Place }[] = [];
    for (const [i, { step, say }] of p.steps.entries()) {
      try {
        const thing = 'press' in step ? step.press : 'type' in step ? step.into : 'pick' in step ? step.from : undefined;
        if (say && thing) {
          const on = find(page, thing);
          await on.waitFor({ state: 'visible', timeout: SEE_MS });
          await on.scrollIntoViewIfNeeded({ timeout: SEE_MS });
          await quiet.wait();
          const b = (await on.boundingBox())!;
          const share = (v: number, of: number): number => Math.round((v / of) * 10_000) / 10_000;
          steps.push({ img: await keep(), say, box: { x: share(b.x, STAGE.width), y: share(b.y, STAGE.height), w: share(b.width, STAGE.width), h: share(b.height, STAGE.height) } });
        }
        await doStep(page, mouse, ask.base, step, DRAWN_MS);
        if ('open' in step) await page.addStyleTag({ content: stillCss(p.hide) });
      } catch (e) {
        return await stopped(`it stopped at step ${i + 1}, ${stepWords(step)}: ${whyOf(e)}`);
      }
    }
    await page.mouse.move(0, 0);
    // A practice that ends by naming what it waits for has its last screen: one that waited longer could show what came after.
    if (!('see' in p.steps.at(-1)!.step)) await quiet.wait();
    await page.waitForTimeout(DRAWN_MS);
    try {
      await sound(page, ask.faults);
    } catch (e) {
      return await stopped(`its last screen could not be taken: ${whyOf(e)}`);
    }
    const end = await keep();
    for (const step of p.after) {
      try {
        await doStep(page, mouse, ask.base, step, DRAWN_MS);
      } catch (e) {
        return await stopped(`it could not put back what it changed, ${stepWords(step)}: ${whyOf(e)}`);
      }
    }
    return { name: p.name, copy: { title: p.title, done: p.done, ...(p.yours ? { yours: p.yours } : {}), ...STAGE, steps, end } };
  } finally {
    await context.close();
  }
}

async function shoot(browser: Browser, ask: ShootAsk, p: Picture): Promise<Shot> {
  const context = await opened(browser, p.headers ? { ...ask, headers: { ...ask.headers, ...p.headers } } : ask, p.size, SCALE);
  try {
    const page = await context.newPage();
    const quiet = new Quiet(page);
    const stopped = async (why: string): Promise<Shot> => {
      await page.screenshot({ path: join(ask.out, `${p.name}.stopped.png`), scale: 'css' }).catch(() => undefined);
      return { name: p.name, why };
    };
    const answer = await page.goto(new URL(p.at, ask.base).toString(), { waitUntil: 'load' });
    if ((answer?.status() ?? 0) >= 400) return await stopped(`${p.at} answered ${answer!.status()}`);
    const still = stillCss(p.hide);
    await page.addStyleTag({ content: still });
    await quiet.wait();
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
      await quiet.wait();
      await page.waitForTimeout(DRAWN_MS);
      await sound(page, ask.faults);
      const part = await kept(page, p);
      const marks = p.box.length || p.marks.length ? await drawn(page, p, ask.pen, part) : [];
      const at = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
      const cdp = await context.newCDPSession(page);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: QUALITY, clip: { ...part, x: part.x + at.x, y: part.y + at.y, scale: 1 } });
      writeFileSync(join(ask.out, `${p.name}.webp`), Buffer.from(data, 'base64'));
      for (const s of p.after) await doStep(page, mouse, ask.base, s, DRAWN_MS);
      if (p.after.length) await quiet.wait();
      return { name: p.name, width: part.width, height: part.height, ...(marks.length ? { marks } : {}) };
    } catch (e) {
      return await stopped(`it could not be taken: ${whyOf(e)}`);
    }
  } finally {
    await context.close();
  }
}

const ask = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as ShootAsk;
mkdirSync(ask.out, { recursive: true });
const browser = await chromium.launch({ executablePath: ask.chrome, args: ['--no-sandbox', '--hide-scrollbars'] });
/** Does each of these, `atOnce` at a time. */
async function each<T extends { readonly name: string }, R>(all: readonly T[], one: (x: T) => Promise<R>, atOnce = AT_ONCE): Promise<(R | { readonly name: string; readonly why: string })[]> {
  const out: (R | { readonly name: string; readonly why: string })[] = [];
  const queue = [...all];
  await Promise.all(Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
    for (let x = queue.shift(); x; x = queue.shift()) out.push(await one(x).catch((e: unknown) => ({ name: x!.name, why: whyOf(e) })));
  }));
  return out;
}
// The practices come last: they change the app the pictures are taken of. They change it for each other too, down to its colors, so each has it to itself.
const shots = await each(ask.pictures.filter((p) => !p.after.length), (p) => shoot(browser, ask, p));
for (const p of ask.pictures.filter((x) => x.after.length)) shots.push(...(await each([p], (x) => shoot(browser, ask, x))));
// One that stopped is tried once more by itself: on a busy machine a page can come too late.
for (const [i, s] of shots.entries()) {
  const p = 'why' in s && ask.pictures.find((x) => x.name === s.name && !x.after.length);
  if (p) shots[i] = (await each([p], (x) => shoot(browser, ask, x)))[0]!;
}
const practices = await each(ask.practices, (p) => practice(browser, ask, p), 1);
await browser.close();
process.stdout.write(`${JSON.stringify({ shots, practices } satisfies ShootAnswer)}\n`);
