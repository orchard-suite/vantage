/**
 * One headless Chromium the slide renderer keeps open (VAN-3033), driven
 * over a pipe only this process holds: no debugging port, nothing another
 * process can reach. Each draw gets a browser context of its own (its own
 * storage, cache, and page process) that is thrown away after, and its
 * slide is written to a folder of its own and loaded under the slide's
 * policy, so a slide still loads only its own files and runs no script.
 * Starting Chromium is most of what a draw cost when each draw started one.
 * A browser that dies fails the draws it held, and the next draw starts
 * another.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { BROWSER_ARGS, DRAW_TIMEOUT_MS, ERR_LINES, slideFolder, type HtmlSlide } from './chrome.ts';

type Message = { id?: number; method?: string; sessionId?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message: string } };

/** A Chromium open over its pipe: send a command, hear its events, and learn when it ends. */
interface Live {
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>;
  /** Calls `on` with each event of one page until the returned function stops it. */
  listen(sessionId: string, on: (method: string, params: Record<string, unknown>) => void): () => void;
  /** Set once it has ended, with why. */
  ended: Error | undefined;
  kill(): void;
}

/** The pipe Chromium reads commands from (fd 3) and writes answers to (fd 4): JSON, each message ended by a NUL. */
function open(chrome: string): Live {
  const home = mkdtempSync(join(tmpdir(), 'vantage-browser-'));
  const child: ChildProcess = spawn(chrome, [...BROWSER_ARGS, '--remote-debugging-pipe', `--user-data-dir=${join(home, 'profile')}`, `--crash-dumps-dir=${join(home, 'crash')}`, 'about:blank'], {
    stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
    // Everything Chromium writes goes in its own folder: a pod's home may be read-only or not a folder at all.
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache') },
  });
  const toChrome = child.stdio[3] as Writable;
  const fromChrome = child.stdio[4] as Readable;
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
    kill: () => child.kill('SIGKILL'),
  };
  let held: Buffer = Buffer.alloc(0);
  fromChrome.on('data', (d: Buffer) => {
    held = held.length ? Buffer.concat([held, d]) : d;
    for (let end = held.indexOf(0); end >= 0; end = held.indexOf(0)) {
      const m = JSON.parse(held.subarray(0, end).toString()) as Message;
      held = held.subarray(end + 1);
      if (m.id !== undefined) {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) w?.reject(new Error(m.error.message));
        else w?.resolve(m.result ?? {});
      } else if (m.method && m.sessionId) for (const l of listeners) if (l.sessionId === m.sessionId) l.on(m.method, m.params ?? {});
    }
  });
  const end = (why: string): void => {
    if (live.ended) return;
    live.ended = new Error(`chromium ${why}${said.length ? `: ${said.join(' | ')}` : ''}`);
    for (const w of waiting.values()) w.reject(live.ended);
    waiting.clear();
    rmSync(home, { recursive: true, force: true });
  };
  child.on('error', (e) => end(`could not start (${e.message})`));
  child.on('exit', (code, signal) => end(signal ? `was killed by ${signal}` : `exited ${code}`));
  // A pipe closed under a write is the browser ending; the exit says why.
  toChrome.on('error', () => undefined);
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

export class SlideBrowser {
  private live: Live | undefined;

  constructor(private readonly chrome: string) {}

  /**
   * Starts the browser now and draws one blank slide in it, so the first
   * slide a caller waits on finds a browser that has drawn before: a
   * browser's first draw costs several times what the next ones do.
   */
  warm(): void {
    this.browser();
    void this.draw({ html: '<!doctype html><html><body></body></html>', path: 'warm.html', files: {}, width: 1920, height: 1080, scale: 2 }).catch(() => undefined);
  }

  /** The open browser, started when there is none or the last one ended. */
  private browser(): Live {
    if (!this.live || this.live.ended) this.live = open(this.chrome);
    return this.live;
  }

  /** Draws one slide to a PNG. `signal` ends it early: its callers left. */
  async draw(slide: HtmlSlide, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    const timeout = AbortSignal.timeout(DRAW_TIMEOUT_MS);
    const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const b = this.browser();
    const { dir, url } = slideFolder(slide);
    let context: string | undefined;
    try {
      const made = await within(b.send('Target.createBrowserContext', { disposeOnDetach: true }), stop);
      context = made['browserContextId'] as string;
      const { targetId } = await within(b.send('Target.createTarget', { url: 'about:blank', browserContextId: context }), stop);
      const { sessionId } = (await within(b.send('Target.attachToTarget', { targetId, flatten: true }), stop)) as { sessionId: string };
      await within(Promise.all([b.send('Page.enable', {}, sessionId), b.send('Emulation.setDeviceMetricsOverride', { width: slide.width, height: slide.height, deviceScaleFactor: slide.scale, mobile: false }, sessionId)]), stop);
      let unlisten = (): void => undefined;
      const loaded = new Promise<void>((resolve) => (unlisten = b.listen(sessionId, (method) => method === 'Page.loadEventFired' && resolve())));
      try {
        const nav = await within(b.send('Page.navigate', { url }, sessionId), stop);
        if (typeof nav['errorText'] === 'string' && nav['errorText']) throw new Error(`the slide did not load: ${nav['errorText']}`);
        await within(loaded, stop);
      } finally {
        unlisten();
      }
      // Its faces in, and one frame painted with them. This is the renderer's own call; the slide's policy still stops any script of its own.
      await within(b.send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => r(true))))', awaitPromise: true }, sessionId), stop);
      const { data } = (await within(b.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }, sessionId), stop)) as { data: string };
      return new Uint8Array(Buffer.from(data, 'base64'));
    } catch (e) {
      if (timeout.aborted) {
        // A browser that cannot finish one slide in time is not trusted with the next.
        b.kill();
        throw new Error(`the slide took longer than ${DRAW_TIMEOUT_MS / 1000}s to draw`);
      }
      throw b.ended ?? e;
    } finally {
      if (context && !b.ended) await b.send('Target.disposeBrowserContext', { browserContextId: context }).catch(() => undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  }

  close(): void {
    this.live?.kill();
  }
}
