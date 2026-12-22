/**
 * The slide renderer service (VAN-3033): POST /render takes one HTML slide
 * and the files it names, and answers its picture as a PNG. It runs beside
 * the hub, apart from it, because it draws HTML an agent wrote: it holds no
 * secret, reaches no network, and answers only the hub. It keeps a few
 * browsers open, each drawing one slide at a time, since one browser paints
 * one frame at a time however many pages it holds. A draw a caller waits on
 * (`?first=1`) goes before any drawn in the background. Callers that ask
 * for the same slide at once share one draw, and a draw whose callers all
 * left is never started, or is stopped.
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

/** Where a draw stands in the queue: one a caller waits on goes first, and a shared draw is moved up when such a caller joins it. */
export interface Ticket {
  first: boolean;
}

/** Runs each draw on a free browser of `browsers`, a waiting caller's first, then oldest first. */
export function pool<B>(browsers: readonly B[]): <T>(ticket: Ticket, fn: (browser: B) => Promise<T>) => Promise<T> {
  const free = [...browsers];
  const waiting: { ticket: Ticket; go: (b: B) => void }[] = [];
  const release = (b: B): void => {
    const i = waiting.findIndex((w) => w.ticket.first);
    const next = waiting.splice(i >= 0 ? i : 0, 1)[0];
    if (next) next.go(b);
    else free.push(b);
  };
  return async <T>(ticket: Ticket, fn: (browser: B) => Promise<T>): Promise<T> => {
    const b = free.pop() ?? (await new Promise<B>((go) => waiting.push({ ticket, go })));
    try {
      return await fn(b);
    } finally {
      release(b);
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
  readonly ticket: Ticket;
  callers: number;
}

/**
 * Draws a slide once for every caller that asks for it while it is drawn,
 * by the request's own bytes. A caller that waits moves a shared draw up.
 * A caller that leaves stops waiting; when the last one leaves, the draw
 * is dropped from the queue or stopped.
 */
export function sharedDraws(draw: (slide: HtmlSlide, signal: AbortSignal, ticket: Ticket) => Promise<Uint8Array<ArrayBuffer>>): (key: string, slide: HtmlSlide, signal: AbortSignal, first?: boolean) => Promise<{ png: Uint8Array<ArrayBuffer>; shared: boolean }> {
  const drawing = new Map<string, Shared>();
  return async (key, slide, signal, first = false) => {
    let s = drawing.get(key);
    const shared = s !== undefined;
    if (!s) {
      const leave = new AbortController();
      const ticket = { first };
      const picture = draw(slide, leave.signal, ticket).finally(() => drawing.delete(key));
      s = { picture, leave, ticket, callers: 0 };
      drawing.set(key, s);
    }
    const mine = s;
    if (first) mine.ticket.first = true;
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

export function serve(opts: { port: number; chrome: string; browsers: number }): ReturnType<typeof Bun.serve> {
  const browsers = Array.from({ length: Math.max(1, opts.browsers) }, () => new SlideBrowser(opts.chrome));
  for (const b of browsers) b.warm();
  const run = pool(browsers);
  const draw = sharedDraws((slide, signal, ticket) =>
    run(ticket, (browser) => {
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
        const first = url.searchParams.get('first') === '1';
        const { png, shared } = await draw(new Bun.CryptoHasher('sha256').update(body).digest('hex'), slide, req.signal, first);
        // One line a draw: a caller that shared another's draw says so on a line of its own.
        console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message: shared ? 'slide.shared' : 'slide.drawn', ms: Date.now() - started, bytes: png.byteLength, first }));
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
  const browsers = Number(process.env['BROWSERS'] ?? 3);
  const s = serve({ port: Number(process.env['PORT'] ?? 8080), chrome, browsers });
  console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message: 'renderer.listening', port: s.port, chrome, browsers }));
}
