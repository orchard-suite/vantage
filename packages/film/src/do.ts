/**
 * Does the steps of a walk on a page, as a person would: finds each thing by
 * what it is and what it says, moves to it, and presses it. A film's hand
 * travels so a watcher can follow it; a picture's goes straight there.
 */
import type { BrowserContext, Locator, Page, Request } from 'playwright-core';
import { moveDate, type Clock } from './clock.ts';
import type { DoStep, Target } from './walk.ts';

/** How long a thing may take to be on the screen, and the pause that lets a person see what a press did. */
export const SEE_MS = 10_000;
const AFTER_MS = 650;
/** The hand's way from one thing to the next, in steps of one frame. */
const WAY = { steps: 24, stepMs: 16 } as const;

/** How often a thing is looked at until it stands still, for up to three seconds. */
const STILL = { looks: 30, apartMs: 100 } as const;
/** How often the hand goes after a thing that moved on its way there. */
const REACHES = 5;

/** Sets a browser's clock to what the app's own shows now. It runs on from there at the true speed, since a page waits by it. */
export const atClock = async (context: BrowserContext, app: Clock): Promise<void> => {
  const from = Date.now();
  await context.addInitScript(`(${moveDate.toString()})(${JSON.stringify({ at: app.at + (from - app.from) / app.slow, from, slow: 1 } satisfies Clock)})`);
};

export function find(root: Page | Locator, t: Target): Locator {
  const from = t.in ? find(root, t.in) : root;
  const got = t.by === 'css' ? from.locator(t.css) : t.by === 'text' ? from.getByText(t.exact ? t.text : new RegExp(`^\\s*${escaped(t.text)}`), { exact: t.exact }) : from.getByRole(t.role as Parameters<Page['getByRole']>[0], { name: t.exact ? t.name : new RegExp(`^${escaped(t.name)}`), exact: t.exact });
  return got.filter({ visible: true }).first();
}
const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class Hand {
  private x: number;
  private y: number;
  private readonly page: Page;
  private readonly travels: boolean;
  constructor(page: Page, size: { readonly width: number; readonly height: number }, travels = true) {
    this.page = page;
    this.travels = travels;
    this.x = size.width / 2;
    this.y = size.height * 0.8;
  }
  async to(l: Locator, at?: readonly [number, number]): Promise<void> {
    await l.waitFor({ state: 'visible', timeout: SEE_MS });
    await l.scrollIntoViewIfNeeded({ timeout: SEE_MS });
    // Something that stays put, such as a list's head, may cover it where it stopped: the middle of the page is clear of those.
    const clear = (): Promise<boolean> => l.evaluate((e, [x, y]) => { const b = e.getBoundingClientRect(); const on = document.elementFromPoint(b.x + b.width * x, b.y + b.height * y); return on !== null && (e.contains(on) || on.contains(e)); }, at ?? ([0.5, 0.5] as const));
    for (let i = 0; i < REACHES; i++) {
      if (!(await clear())) await l.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      const box = await this.still(l);
      if (!box) throw new Error('it has no place on the screen');
      // A wide row is pressed near its start, where its words are.
      await this.move(box.x + (at ? box.width * at[0] : Math.min(box.width / 2, 160)), box.y + box.height * (at?.[1] ?? 0.5));
      // The page may have moved it on the way: a list that grew above it puts another row under the hand, and a chat that scrolls to its end takes it under the head.
      const now = await l.boundingBox();
      if (now && now.x === box.x && now.y === box.y && (await clear())) return;
    }
  }
  /** Where a thing is once it stands still: a page that scrolls on by itself carries it out from under a press. */
  private async still(l: Locator): Promise<Awaited<ReturnType<Locator['boundingBox']>>> {
    let at = await l.boundingBox();
    for (let i = 0; at && i < STILL.looks; i++) {
      await this.page.waitForTimeout(STILL.apartMs);
      const now = await l.boundingBox();
      if (now && now.x === at.x && now.y === at.y) return now;
      at = now;
    }
    return at;
  }
  async move(x: number, y: number): Promise<void> {
    if (!this.travels) {
      await this.page.mouse.move(x, y, { steps: 3 });
      [this.x, this.y] = [x, y];
      return;
    }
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
    // A watcher sees a film's press; a picture's holds nothing, so the page has no time to move under it.
    if (this.travels) await this.page.waitForTimeout(90);
    await this.page.mouse.up();
  }
  /** Takes hold of a thing near its top and moves it to the top of another, and lets go unless `held`. */
  async carry(l: Locator, onto: Locator, held: boolean): Promise<void> {
    await this.to(l);
    const [a, b] = [await l.boundingBox(), await onto.boundingBox()];
    if (!a || !b) throw new Error('it has no place on the screen');
    const x = a.x + Math.min(a.width / 2, 90);
    const y = a.y + Math.min(a.height / 2, 30);
    await this.move(x, y);
    await this.page.mouse.down();
    // A list takes hold only once the thing has moved a little.
    await this.move(x, y - 14);
    await this.move(b.x + Math.min(b.width / 2, 90), b.y + 8);
    if (!held) await this.page.mouse.up();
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

export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => !document.querySelector('[aria-busy="true"]'), undefined, { timeout: SEE_MS }).catch(() => undefined);
}

/** How often a page is asked whether it still waits for an answer, how many times in a row it must not, and when it is taken as it is. */
const QUIET = { apartMs: 100, looks: 4, mostMs: 8000 } as const;

/** Knows when a page has all it asked for: nothing it fetched is still on its way, but for the streams it listens on, and nothing on it says it is busy. */
export class Quiet {
  private readonly open = new Set<Request>();
  private readonly page: Page;
  constructor(page: Page) {
    this.page = page;
    const over = (r: Request): void => void this.open.delete(r);
    page.on('request', (r) => r.resourceType() !== 'eventsource' && this.open.add(r));
    page.on('requestfinished', over);
    page.on('requestfailed', over);
    page.on('response', (r) => /event-stream/.test(r.headers()['content-type'] ?? '') && over(r.request()));
  }
  async wait(): Promise<void> {
    const until = Date.now() + QUIET.mostMs;
    for (let still = 0; still < QUIET.looks && Date.now() < until; ) {
      await this.page.waitForTimeout(QUIET.apartMs);
      const busy = this.open.size > 0 || (await this.page.evaluate(() => document.querySelector('[aria-busy="true"]') !== null).catch(() => true));
      still = busy ? 0 : still + 1;
    }
  }
}

/** Does one step, and waits until the page has answered it. `after` is how long a person is given to see what it did. */
export async function doStep(page: Page, mouse: Hand, base: string, s: DoStep, after = AFTER_MS): Promise<void> {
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
  } else if ('pick' in s) {
    const from = find(page, s.from);
    await mouse.to(from);
    await from.selectOption({ label: s.pick });
  } else if ('key' in s) await page.keyboard.press(s.key);
  else if ('see' in s) await find(page, s.see).waitFor({ state: 'visible', timeout: (s.within ?? SEE_MS / 1000) * 1000 });
  else if ('show' in s) await mouse.to(find(page, s.show));
  else if ('drag' in s) await mouse.carry(find(page, s.drag), find(page, s.to), s.drop === false);
  else if ('select' in s) await mouse.over(find(page, s.select));
  else if ('open' in s) await page.goto(new URL(s.open, base).toString(), { waitUntil: 'load' });
  else return page.waitForTimeout(s.hold * 1000);
  await settled(page);
  await page.waitForTimeout(after);
}

/** Why a step could not be done, in the browser's own first line. */
export const whyOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split('\n')[0]!.replace(/^locator\.\w+: /, '');
