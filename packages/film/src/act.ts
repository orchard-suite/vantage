/**
 * Acts one walk out in a headless Chromium and keeps its pictures: each
 * frame the page drew with how long it stood, and the still. Playwright
 * runs under Node here, its own runtime: under Bun its link to the browser
 * now and then stops answering.
 *
 *   node act.ts <file with the ActAsk as JSON>    prints one line of JSON, an ActAnswer
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import type { Clock } from './clock.ts';
import { atClock, doStep, Hand, SEE_MS, settled, whyOf } from './do.ts';
import { stepWords, type Step, type Walk } from './walk.ts';

export interface ActAsk {
  readonly chrome: string;
  readonly base: string;
  readonly walk: Walk;
  /** Where the frames and the still go. */
  readonly out: string;
  /** How the hand looks, at rest and as it presses. */
  readonly hand: { readonly rest: string; readonly press: Readonly<Record<string, string>> };
  /** Headers every request carries, such as a preview's sign-in. */
  readonly headers?: Readonly<Record<string, string>>;
  /** A Playwright storage state, for an app its reader signs in to. */
  readonly state?: string;
  /** The app's own clock, where it has one. */
  readonly clock?: Clock;
}
export type ActAnswer = { readonly ok: true; readonly seconds: number } | { readonly ok: false; readonly why: string };

/** A film is read on a page about half this wide on a sharp screen, so each frame is drawn at twice its size. */
const SCALE = 2;
/** The hand a watcher follows: it moves with the pointer and changes as it presses. */
const hand = (look: ActAsk['hand']): string => `addEventListener('DOMContentLoaded', () => {
  const look = ${JSON.stringify(look)};
  const h = document.createElement('div');
  h.id = 'film-hand';
  h.setAttribute('aria-hidden', 'true');
  h.style.cssText = 'position:fixed;z-index:2147483647;left:0;top:0;margin:-13px;pointer-events:none;opacity:0;' + look.rest;
  const rest = h.style.background;
  document.documentElement.appendChild(h);
  const at = (e) => { h.style.left = e.clientX + 'px'; h.style.top = e.clientY + 'px'; h.style.opacity = '1'; const home = document.querySelector('dialog[open]') || document.documentElement; if (h.parentNode !== home) home.appendChild(h); };
  addEventListener('mousemove', at, true);
  addEventListener('mousedown', (e) => { at(e); Object.assign(h.style, look.press); }, true);
  addEventListener('mouseup', () => { h.style.transform = ''; h.style.background = rest; }, true);
});`;

async function act(ask: ActAsk): Promise<ActAnswer> {
  const { walk } = ask;
  const browser = await chromium.launch({ executablePath: ask.chrome, args: ['--no-sandbox', '--hide-scrollbars', `--force-device-scale-factor=${SCALE}`, `--window-size=${walk.size.width},${walk.size.height}`] });
  try {
    const context = await browser.newContext({ viewport: null, colorScheme: 'light', ...(ask.headers ? { extraHTTPHeaders: { ...ask.headers } } : {}), ...(ask.state ? { storageState: ask.state } : {}) });
    context.setDefaultTimeout(SEE_MS);
    if (ask.clock) await atClock(context, ask.clock);
    await context.addInitScript(hand(ask.hand));
    const page = await context.newPage();
    const frames: { readonly file: string; readonly at: number }[] = [];
    mkdirSync(ask.out, { recursive: true });
    const cdp = await context.newCDPSession(page);
    // The window itself is made this big, on a sharp screen: a size and a scale only emulated draw half of a frame that sits in a picture.
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    const got = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width: walk.size.width * 2 - got.width, height: walk.size.height * 2 - got.height } });
    cdp.on('Page.screencastFrame', (f) => {
      const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
      writeFileSync(join(ask.out, file), Buffer.from(f.data, 'base64'));
      frames.push({ file, at: f.metadata.timestamp ?? Date.now() / 1000 });
      void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
    });
    const answer = await page.goto(new URL(walk.at, ask.base).toString(), { waitUntil: 'load' });
    if ((answer?.status() ?? 0) >= 400) return { ok: false, why: `${walk.at} answered ${answer!.status()}` };
    await settled(page);
    await page.waitForTimeout(900);
    const mouse = new Hand(page, walk.size);
    const still = join(ask.out, 'still.png');
    let taken = false;
    const roll = (): Promise<unknown> => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: walk.size.width * SCALE, maxHeight: walk.size.height * SCALE });
    if (!walk.steps.some((s) => 'start' in s)) await roll();
    const take = async (s: Step): Promise<void> => {
      if ('start' in s) return void (await roll());
      if (!('still' in s)) return doStep(page, mouse, ask.base, s);
      await page.screenshot({ path: still, scale: 'css' });
      taken = true;
    };
    for (const [i, s] of walk.steps.entries()) {
      try {
        await take(s);
      } catch (e) {
        await page.screenshot({ path: join(ask.out, 'stopped.png'), scale: 'css' }).catch(() => undefined);
        return { ok: false, why: `it stopped at step ${i + 1}, ${stepWords(s)}: ${whyOf(e)}` };
      }
    }
    if (!taken) await page.screenshot({ path: still, scale: 'css' });
    await page.waitForTimeout(1200);
    await cdp.send('Page.stopScreencast');
    const end = frames[frames.length - 1]?.at ?? 0;
    if (frames.length < 2) return { ok: false, why: 'the page drew nothing to film' };
    // The browser sends a frame only when the picture changed, so each stands until the next.
    const list = frames.map((f, i) => `file '${f.file}'\nduration ${(((frames[i + 1]?.at ?? end + 1.2) - f.at) || 0.001).toFixed(4)}`);
    writeFileSync(join(ask.out, 'frames.txt'), `${list.join('\n')}\nfile '${frames[frames.length - 1]!.file}'\n`);
    return { ok: true, seconds: end + 1.2 - frames[0]!.at };
  } finally {
    await browser.close();
  }
}

const ask = JSON.parse(readFileSync(process.argv[2]!, 'utf8')) as ActAsk;
const answer = await act(ask).catch((e: unknown): ActAnswer => ({ ok: false, why: e instanceof Error ? e.message.split('\n')[0]! : String(e) }));
process.stdout.write(`${JSON.stringify(answer)}\n`);
