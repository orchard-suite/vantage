/**
 * Acts one walk out in a headless Chromium and keeps its pictures: each
 * frame the page drew with how long it stood, and the still. Playwright
 * runs under Node here, its own runtime: under Bun its link to the browser
 * now and then stops answering.
 *
 *   node act.ts '<ActAsk as JSON>'    prints one line of JSON, an ActAnswer
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Locator, type Page } from 'playwright-core';
import { stepWords, type Step, type Target, type Walk } from './walk.ts';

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
}
export type ActAnswer = { readonly ok: true; readonly seconds: number } | { readonly ok: false; readonly why: string };

/** A film is read on a page about half this wide on a sharp screen, so each frame is drawn at twice its size. */
const SCALE = 2;
/** How long a thing may take to be on the screen, and the pause that lets a person see what a press did. */
const SEE_MS = 10_000;
const AFTER_MS = 650;
/** The hand's way from one thing to the next, in steps of one frame. */
const WAY = { steps: 24, stepMs: 16 } as const;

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

function find(root: Page | Locator, t: Target): Locator {
  const from = t.in ? find(root, t.in) : root;
  const got = t.by === 'css' ? from.locator(t.css) : t.by === 'text' ? from.getByText(t.exact ? t.text : new RegExp(`^\\s*${escaped(t.text)}`), { exact: t.exact }) : from.getByRole(t.role as Parameters<Page['getByRole']>[0], { name: t.exact ? t.name : new RegExp(`^${escaped(t.name)}`), exact: t.exact });
  return got.filter({ visible: true }).first();
}
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class Hand {
  private x: number;
  private y: number;
  private readonly page: Page;
  constructor(page: Page, size: Walk['size']) {
    this.page = page;
    this.x = size.width / 2;
    this.y = size.height * 0.8;
  }
  async to(l: Locator, at?: readonly [number, number]): Promise<void> {
    await l.waitFor({ state: 'visible', timeout: SEE_MS });
    await l.scrollIntoViewIfNeeded({ timeout: SEE_MS });
    // Something that stays put, such as a list's head, may cover it where it stopped: the middle of the page is clear of those.
    const clear = (): Promise<boolean> => l.evaluate((e, [x, y]) => { const b = e.getBoundingClientRect(); const on = document.elementFromPoint(b.x + b.width * x, b.y + b.height * y); return on !== null && (e.contains(on) || on.contains(e)); }, at ?? ([0.5, 0.5] as const));
    if (!(await clear())) await l.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const box = await l.boundingBox();
    if (!box) throw new Error('it has no place on the screen');
    // A wide row is pressed near its start, where its words are.
    await this.move(box.x + (at ? box.width * at[0] : Math.min(box.width / 2, 160)), box.y + box.height * (at?.[1] ?? 0.5));
  }
  async move(x: number, y: number): Promise<void> {
    const [fx, fy] = [this.x, this.y];
    for (let i = 1; i <= WAY.steps; i++) {
      const k = i / WAY.steps;
      const e = k * k * (3 - 2 * k);
      await this.page.mouse.move(fx + (x - fx) * e, fy + (y - fy) * e);
      await this.page.waitForTimeout(WAY.stepMs);
    }
    [this.x, this.y] = [x, y];
  }
  async press(): Promise<void> {
    await this.page.mouse.down();
    await this.page.waitForTimeout(90);
    await this.page.mouse.up();
  }
  /** Drags over a thing's words. */
  async over(l: Locator): Promise<void> {
    await l.waitFor({ state: 'visible', timeout: SEE_MS });
    await l.scrollIntoViewIfNeeded({ timeout: SEE_MS });
    const box = await l.boundingBox();
    if (!box) throw new Error('it has no place on the screen');
    await this.move(box.x + 1, box.y + 4);
    await this.page.mouse.down();
    await this.move(box.x + box.width - 1, box.y + box.height - 4);
    await this.page.mouse.up();
  }
}

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), undefined, { timeout: SEE_MS }).catch(() => undefined);
}

async function act(ask: ActAsk): Promise<ActAnswer> {
  const { walk } = ask;
  const browser = await chromium.launch({ executablePath: ask.chrome, args: ['--no-sandbox', '--hide-scrollbars', `--force-device-scale-factor=${SCALE}`, `--window-size=${walk.size.width},${walk.size.height}`] });
  try {
    const context = await browser.newContext({ viewport: null, colorScheme: 'light', ...(ask.headers ? { extraHTTPHeaders: { ...ask.headers } } : {}), ...(ask.state ? { storageState: ask.state } : {}) });
    context.setDefaultTimeout(SEE_MS);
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
      if ('press' in s) {
        const on = find(page, s.press);
        if (s.maybe && !(await on.count())) return;
        await mouse.to(on, s.at);
        if (s.holding) await page.keyboard.down(s.holding);
        await mouse.press();
        if (s.holding) await page.keyboard.up(s.holding);
      } else if ('type' in s) {
        const into = find(page, s.into);
        await mouse.to(into);
        await mouse.press();
        await page.keyboard.type(s.type, { delay: 38 });
      } else if ('key' in s) await page.keyboard.press(s.key);
      else if ('see' in s) await find(page, s.see).waitFor({ state: 'visible', timeout: (s.within ?? SEE_MS / 1000) * 1000 });
      else if ('show' in s) await mouse.to(find(page, s.show));
      else if ('select' in s) await mouse.over(find(page, s.select));
      else if ('open' in s) await page.goto(new URL(s.open, ask.base).toString(), { waitUntil: 'load' });
      else if ('start' in s) return void (await roll());
      else if ('hold' in s) return void (await page.waitForTimeout(s.hold * 1000));
      else {
        await page.screenshot({ path: still, scale: 'css' });
        taken = true;
        return;
      }
      await settled(page);
      await page.waitForTimeout(AFTER_MS);
    };
    for (const [i, s] of walk.steps.entries()) {
      try {
        await take(s);
      } catch (e) {
        await page.screenshot({ path: join(ask.out, 'stopped.png'), scale: 'css' }).catch(() => undefined);
        return { ok: false, why: `it stopped at step ${i + 1}, ${stepWords(s)}: ${(e as Error).message.split('\n')[0]!.replace(/^locator\.\w+: /, '')}` };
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

const ask = JSON.parse(process.argv[2] ?? '{}') as ActAsk;
const answer = await act(ask).catch((e: unknown): ActAnswer => ({ ok: false, why: e instanceof Error ? e.message.split('\n')[0]! : String(e) }));
process.stdout.write(`${JSON.stringify(answer)}\n`);
