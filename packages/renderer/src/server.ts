/**
 * The slide renderer service (VAN-3033): POST /render takes one HTML slide
 * and the files it names, and answers its picture as a PNG. It runs beside
 * the hub, apart from it, because it draws HTML an agent wrote: it holds no
 * secret, reaches no network, and answers only the hub. A few draws run at
 * once in one browser it keeps open; the rest wait their turn. Callers that
 * ask for the same slide at once share one draw, and a draw whose callers
 * all left is never started, or is stopped.
 */
import { SlideBrowser } from './browser.ts';
import { findChrome, type HtmlSlide } from './chrome.ts';

/** The most bytes one request may carry: the slide and every file it names. */
export const BODY_LIMIT = 24_000_000;

interface RenderBody {
  readonly html: string;
  readonly path?: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly width?: number;
  readonly height?: number;
  readonly scale?: number;
}

/** Runs draws a few at a time. */
export function limiter(max: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>((r) => waiting.push(r));
    running++;
    try {
      return await fn();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };
}

/** The slide a request asks for, or why it cannot be drawn. */
export function slideOf(body: unknown): HtmlSlide | string {
  const b = body && typeof body === 'object' ? (body as RenderBody) : undefined;
  if (!b || typeof b.html !== 'string' || !b.html) return 'html is required';
  const size = (v: unknown, d: number, max: number): number => (typeof v === 'number' && v > 0 && v <= max ? Math.round(v) : d);
  const files: Record<string, Uint8Array> = {};
  for (const [path, b64] of Object.entries(b.files ?? {})) if (typeof b64 === 'string') files[path] = new Uint8Array(Buffer.from(b64, 'base64'));
  return { html: b.html, path: typeof b.path === 'string' && b.path ? b.path : 'slide.html', files, width: size(b.width, 1920, 4096), height: size(b.height, 1080, 4096), scale: size(b.scale, 2, 3) };
}

/** One draw and the callers waiting on it. */
interface Shared {
  readonly picture: Promise<Uint8Array<ArrayBuffer>>;
  readonly leave: AbortController;
  callers: number;
}

/**
 * Draws a slide once for every caller that asks for it while it is drawn,
 * by the request's own bytes. A caller that leaves stops waiting; when the
 * last one leaves, the draw is dropped from the queue or stopped.
 */
export function sharedDraws(draw: (slide: HtmlSlide, signal: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>): (key: string, slide: HtmlSlide, signal: AbortSignal) => Promise<{ png: Uint8Array<ArrayBuffer>; shared: boolean }> {
  const drawing = new Map<string, Shared>();
  return async (key, slide, signal) => {
    let s = drawing.get(key);
    const shared = s !== undefined;
    if (!s) {
      const leave = new AbortController();
      const picture = draw(slide, leave.signal).finally(() => drawing.delete(key));
      s = { picture, leave, callers: 0 };
      drawing.set(key, s);
    }
    const mine = s;
    mine.callers++;
    let left = false;
    const go = (): void => {
      left = true;
      if (--mine.callers === 0) mine.leave.abort(new Error('every caller left'));
    };
    if (signal.aborted) go();
    else signal.addEventListener('abort', go, { once: true });
    try {
      return { png: await mine.picture, shared };
    } finally {
      signal.removeEventListener('abort', go);
      if (!left) mine.callers--;
    }
  };
}

export function serve(opts: { port: number; chrome: string; concurrency: number }): ReturnType<typeof Bun.serve> {
  const run = limiter(opts.concurrency);
  const browser = new SlideBrowser(opts.chrome);
  browser.warm();
  const draw = sharedDraws((slide, signal) =>
    run(() => {
      if (signal.aborted) throw signal.reason as Error;
      return browser.draw(slide, signal);
    }),
  );
  return Bun.serve({
    port: opts.port,
    maxRequestBodySize: BODY_LIMIT,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/healthz') return Response.json({ ok: true });
      if (url.pathname !== '/render' || req.method !== 'POST') return new Response('not found', { status: 404 });
      const body = await req.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        parsed = undefined;
      }
      const slide = slideOf(parsed);
      if (typeof slide === 'string') return Response.json({ error: slide }, { status: 400 });
      const started = Date.now();
      try {
        const { png, shared } = await draw(new Bun.CryptoHasher('sha256').update(body).digest('hex'), slide, req.signal);
        // One line a draw: a caller that shared another's draw says so on a line of its own.
        console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message: shared ? 'slide.shared' : 'slide.drawn', ms: Date.now() - started, bytes: png.byteLength }));
        return new Response(png, { headers: { 'content-type': 'image/png' } });
      } catch (e) {
        const gone = req.signal.aborted;
        console.log(JSON.stringify({ level: gone ? 'info' : 'warn', time: new Date().toISOString(), message: gone ? 'slide.dropped' : 'slide.failed', ms: Date.now() - started, error: (e as Error).message }));
        return Response.json({ error: (e as Error).message }, { status: 422 });
      }
    },
  });
}

if (import.meta.main) {
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chromium: set CHROME_PATH');
  const s = serve({ port: Number(process.env['PORT'] ?? 8080), chrome, concurrency: Number(process.env['CONCURRENCY'] ?? 3) });
  console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message: 'renderer.listening', port: s.port, chrome }));
}
