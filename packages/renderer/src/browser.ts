/**
 * One headless Chromium the slide renderer keeps open (VAN-3033), driven
 * over a pipe only this process holds: no debugging port, nothing another
 * process can reach. Each draw gets a browser context of its own (its own
 * storage, cache, and page process) that is thrown away after, and its
 * slide is written to a folder of its own and loaded under the slide's
 * policy, so a slide still loads only its own files and runs no script.
 * Starting Chromium is most of what a draw cost when each draw started one,
 * and making a draw's context and tab is most of what is left beside the
 * picture, so the next draw's is made while the browser is idle. A browser
 * that dies fails the draws it held, says why, and starts and warms again
 * on its own, waiting longer each time it dies again before a warm.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { BROWSER_ARGS, DRAW_TIMEOUT_MS, ERR_LINES, START_TIMEOUT_MS, slideFolder, type HtmlSlide } from './chrome.ts';

export type Message = { id?: number; method?: string; sessionId?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message: string } };

/** A Chromium open over its pipe: send a command, hear its events, and learn when it ends. */
interface Live {
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  /** Calls `on` with each event of one page until the returned function stops it. */
  listen(sessionId: string, on: (method: string, params: Record<string, unknown>) => void): () => void;
  /** Set once it has ended, with why. */
  ended: Error | undefined;
  kill(): void;
}

/**
 * Reads Chromium's pipe, JSON messages each ended by a NUL, and calls `on`
 * with each whole one. A picture comes in many pieces, so each piece is
 * searched alone and joined to the ones before it once, when its message
 * ends: joining and searching all of it again on every piece costs a
 * picture's size times its pieces, on the thread that answers every caller.
 */
export function messages(on: (m: Message) => void): (piece: Buffer) => void {
  let parts: Buffer[] = [];
  return (piece) => {
    let rest = piece;
    for (let end = rest.indexOf(0); end >= 0; end = rest.indexOf(0)) {
      parts.push(rest.subarray(0, end));
      const whole = parts.length === 1 ? parts[0]! : Buffer.concat(parts);
      parts = [];
      rest = rest.subarray(end + 1);
      on(JSON.parse(whole.toString()) as Message);
    }
    if (rest.length) parts.push(rest);
  };
}

/**
 * Starts Chromium with a watcher beside it that ends it when this process
 * does, however that comes: a kill lets this process clean up nothing, and
 * Chromium, told by its closed pipe to quit, hangs for good while a browser
 * context is open. The watcher reads fd 5, which only this process holds. A
 * line on it says Chromium has already ended; its end with no line says
 * this process has, so the watcher kills Chromium and removes its folder
 * (`$1`). Chromium takes the shell's own place, so the child started here
 * is Chromium itself. The watcher lets go of Chromium's pipes, and outlives
 * a signal sent to them all.
 */
const WATCHED = `home=$1; shift
( trap '' HUP INT TERM; exec 3<&- 4>&- 2>/dev/null; read -r _ <&5 && exit; kill -9 $$; sleep 1; rm -rf "$home" ) &
exec 5<&- "$@"`;

/** The pipe Chromium reads commands from (fd 3) and writes answers to (fd 4): JSON, each message ended by a NUL. */
function open(chrome: string, nice: number, ended: (why: Error) => void): Live {
  const home = mkdtempSync(join(tmpdir(), 'vantage-browser-'));
  const args = [...BROWSER_ARGS, '--remote-debugging-pipe', `--user-data-dir=${join(home, 'profile')}`, `--crash-dumps-dir=${join(home, 'crash')}`, 'about:blank'];
  // A browser that draws in the background runs below the one a caller waits on, it and every process it starts.
  const child: ChildProcess = spawn('/bin/sh', ['-c', WATCHED, 'sh', home, ...(nice ? ['nice', '-n', String(nice)] : []), chrome, ...args], {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe', 'pipe'],
    // Everything Chromium writes goes in its own folder: a pod's home may be read-only or not a folder at all.
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache') },
  });
  const toChrome = child.stdio[3] as Writable;
  const fromChrome = child.stdio[4] as Readable;
  const watcher = (child.stdio as readonly unknown[])[5] as Writable;
  const said: string[] = [];
  child.stderr?.on('data', (d: Buffer) => {
    for (const line of d.toString().split('\n')) if (line.trim()) said.push(line.slice(0, 300));
    if (said.length > ERR_LINES) said.splice(0, said.length - ERR_LINES);
  });
  const waiting = new Map<number, { resolve: (r: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  const listeners = new Set<{ sessionId: string; on: (method: string, params: Record<string, unknown>) => void }>();
  let next = 0;
  const live: Live = {
    ended: undefined,
    send: (method, params = {}, sessionId) =>
      new Promise((resolve, reject) => {
        if (live.ended) return reject(live.ended);
        const id = ++next;
        waiting.set(id, { resolve, reject });
        toChrome.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
      }),
    listen: (sessionId, on) => {
      const l = { sessionId, on };
      listeners.add(l);
      return () => listeners.delete(l);
    },
    // A process that has ended is never signalled: its number may be another's by now.
    kill: () => void (live.ended || child.kill('SIGKILL')),
  };
  fromChrome.on(
    'data',
    messages((m) => {
      if (m.id !== undefined) {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) w?.reject(new Error(m.error.message));
        else w?.resolve(m.result ?? {});
      } else if (m.method && m.sessionId) for (const l of listeners) if (l.sessionId === m.sessionId) l.on(m.method, m.params ?? {});
    }),
  );
  const end = (why: string): void => {
    if (live.ended) return;
    live.ended = new Error(`chromium ${why}${said.length ? `: ${said.join(' | ')}` : ''}`);
    ended(live.ended);
    for (const w of waiting.values()) w.reject(live.ended);
    waiting.clear();
    watcher.end('\n');
    rmSync(home, { recursive: true, force: true });
  };
  child.on('error', (e) => end(`could not start (${e.message})`));
  child.on('exit', (code, signal) => end(signal ? `was killed by ${signal}` : `exited ${code}`));
  // A pipe that fails is the browser ending, and the exit says why. A browser that ends as it starts
  // fails either pipe before it is joined, and an error no one listens for ends this process.
  toChrome.on('error', () => undefined);
  fromChrome.on('error', () => undefined);
  watcher.on('error', () => undefined);
  return live;
}

/** Waits for `p`, or fails when the draw runs out of time or its callers leave. */
function within<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason as Error);
  return new Promise<T>((resolve, reject) => {
    const stop = (): void => reject(signal.reason as Error);
    signal.addEventListener('abort', stop, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** A page made ready before its draw: a browser context of its own, one blank tab in it, attached. */
interface Ready {
  readonly live: Live;
  readonly context: string;
  readonly sessionId: string;
}

/** What a browser says about itself: when it starts, ends, or could not warm. */
export type BrowserLog = (message: string, fields: Record<string, unknown>) => void;

/**
 * How a browser runs: how far below the others it runs (a nice value, 0 for
 * none), the scale it mostly draws at, which its warm draw uses, and how
 * long it waits before it starts again after it dies, doubled each time
 * it dies again before a warm, up to a minute.
 */
export interface BrowserOptions {
  readonly nice?: number;
  readonly scale?: number;
  readonly restartMs?: number;
}

const RESTART_MAX_MS = 60_000;

/**
 * The slide a browser warms on: text in a slide face and the system's,
 * a gradient, a shadow, and a picture, so a browser's first draw of each
 * kind of thing is this one and not a caller's. A blank page warms only
 * the browser, and the first real slide after it still costs twice the next.
 */
const warmSlide = (): string => readFileSync(new URL('./warm.html', import.meta.url), 'utf8');

export class SlideBrowser {
  private live: Live | undefined;
  /** The page the next draw takes, made after the last draw ended, so a draw starts at its navigation. */
  private ready: Promise<Ready> | undefined;
  /** The draw before the next one: each waits for the last to end. */
  private turn: Promise<void> = Promise.resolve();
  private closed = false;
  /** How long it waits to start again after it dies. */
  private restartIn: number;

  constructor(
    private readonly chrome: string,
    private readonly log: BrowserLog = () => undefined,
    private readonly opts: BrowserOptions = {},
  ) {
    this.restartIn = opts.restartMs ?? 1000;
  }

  /**
   * Starts the browser now and draws one slide in it at the scale it
   * mostly draws, so the first slide a caller waits on finds a browser that
   * has drawn one like it, with its next page ready: a browser's first
   * draw costs several times what the next ones do.
   */
  warm(): Promise<void> {
    const started = Date.now();
    return Promise.try(() => this.draw({ html: warmSlide(), path: 'warm.html', files: {}, width: 1920, height: 1080, scale: this.opts.scale ?? 2 })).then(
      () => {
        this.restartIn = this.opts.restartMs ?? 1000;
        this.log('renderer.warm', { ms: Date.now() - started });
      },
      (e: Error) => this.log('renderer.warm.failed', { ms: Date.now() - started, error: e.message }),
    );
  }

  /** The open browser, started when there is none or the last one ended. */
  private browser(): Live {
    if (!this.live || this.live.ended) {
      const started = Date.now();
      const live: Live = open(this.chrome, this.opts.nice ?? 0, (why) => {
        this.log('renderer.browser.ended', { after: Date.now() - started, why: why.message });
        this.restart(live);
      });
      this.live = live;
      this.ready = undefined;
    }
    return this.live;
  }

  /** Starts and warms a browser again after `dead` ended, unless a draw started one first or the browser was closed. */
  private restart(dead: Live): void {
    if (this.closed) return;
    const wait = this.restartIn;
    this.restartIn = Math.min(wait * 2, RESTART_MAX_MS);
    setTimeout(() => {
      if (!this.closed && this.live === dead) void this.warm();
    }, wait).unref();
  }

  /** A fresh context with one blank tab, attached: what every draw starts from, and throws away after. */
  private async made(b: Live): Promise<Ready> {
    const { browserContextId } = (await b.send('Target.createBrowserContext', { disposeOnDetach: true })) as { browserContextId: string };
    try {
      const { targetId } = await b.send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = (await b.send('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
      await b.send('Page.enable', {}, sessionId);
      return { live: b, context: browserContextId, sessionId };
    } catch (e) {
      await b.send('Target.disposeBrowserContext', { browserContextId }).catch(() => undefined);
      throw e;
    }
  }

  /** The page made ready for this browser, or one made now. */
  private take(b: Live): Promise<Ready> {
    const r = this.ready;
    this.ready = undefined;
    return (r ?? Promise.reject(new Error('none ready'))).then(
      (page) => (page.live === b && !b.ended ? page : this.made(b)),
      () => this.made(b),
    );
  }

  /** Makes the next draw's page while the browser is idle; a failure leaves the next draw to make its own. */
  private makeNext(b: Live): void {
    if (b.ended || this.live !== b || this.ready) return;
    const next = this.made(b);
    next.catch(() => undefined);
    this.ready = next;
  }

  /**
   * Draws one slide to a PNG, or prints a page to a PDF. `signal` ends it early: its callers left.
   * A browser draws one slide at a time, its warm draw too: two pictures
   * asked of one browser at once can wait on each other's frame for good.
   */
  draw(slide: HtmlSlide, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    // The picture is answered as soon as it is taken; the next draw also waits for this one's page to be thrown away.
    let cleared: Promise<void> = Promise.resolve();
    const mine = this.turn.then(() => this.drawNow(slide, signal, (done) => (cleared = done)));
    this.turn = mine.then(
      () => cleared,
      () => cleared,
    );
    return mine;
  }

  private async drawNow(slide: HtmlSlide, signal: AbortSignal | undefined, clearing: (done: Promise<void>) => void): Promise<Uint8Array<ArrayBuffer>> {
    if (signal?.aborted) throw signal.reason as Error;
    if (this.closed) throw new Error('the browser was closed');
    // A page that needs Chromium started gets the time a start takes; the draw's own time starts when its page is ready.
    const starting = AbortSignal.timeout(START_TIMEOUT_MS);
    let timeout = starting;
    const b = this.browser();
    const { dir, url } = slideFolder(slide);
    const taken = this.take(b);
    let page: Ready | undefined;
    // Where a draw's time goes, in milliseconds from its start, so a slow one says which part was slow.
    const started = performance.now();
    const laps: Record<string, number> = {};
    const lap = (name: string): void => void (laps[name] = Math.round(performance.now() - started));
    try {
      page = await within(taken, signal ? AbortSignal.any([signal, starting]) : starting);
      lap('page');
      timeout = AbortSignal.timeout(DRAW_TIMEOUT_MS);
      const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
      const { sessionId } = page;
      await within(b.send('Emulation.setDeviceMetricsOverride', { width: slide.width, height: slide.height, deviceScaleFactor: slide.scale, mobile: false }, sessionId), stop);
      let unlisten = (): void => undefined;
      const loaded = new Promise<void>((resolve) => (unlisten = b.listen(sessionId, (method) => method === 'Page.loadEventFired' && resolve())));
      try {
        const nav = await within(b.send('Page.navigate', { url }, sessionId), stop);
        if (typeof nav['errorText'] === 'string' && nav['errorText']) throw new Error(`the slide did not load: ${nav['errorText']}`);
        await within(loaded, stop);
        lap('loaded');
      } finally {
        unlisten();
      }
      // Its faces in, and one frame painted with them. This is the renderer's own call; the slide's policy still stops any script of its own.
      await within(b.send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => r(true))))', awaitPromise: true }, sessionId), stop);
      lap('painted');
      const taking = slide.print ? b.send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true }, sessionId) : b.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, sessionId);
      const { data } = (await within(taking, stop)) as { data: string };
      lap('taken');
      this.log('renderer.drew', { scale: slide.scale, ...laps });
      return new Uint8Array(Buffer.from(data, 'base64'));
    } catch (e) {
      if (timeout.aborted) {
        // A browser that cannot start, or finish one slide, in time is not trusted with the next.
        b.kill();
        throw new Error(page ? `the slide took longer than ${DRAW_TIMEOUT_MS / 1000}s to draw` : `chromium took longer than ${START_TIMEOUT_MS / 1000}s to start`);
      }
      throw b.ended ?? e;
    } finally {
      rmSync(dir, { recursive: true, force: true });
      // The next page is made at once, beside throwing this one away: a caller who comes right after this one finds it ready.
      this.makeNext(b);
      // A page the draw left before it was ready is thrown away once it is.
      const thrown = page ? Promise.resolve(page) : taken;
      clearing(
        thrown.then(
          (p) => void (b.ended ? undefined : b.send('Target.disposeBrowserContext', { browserContextId: p.context }).catch(() => undefined)),
          () => undefined,
        ),
      );
    }
  }

  close(): void {
    this.closed = true;
    this.live?.kill();
  }
}
