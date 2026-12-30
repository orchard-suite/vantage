/**
 * The slide renderer service (VAN-3033): POST /render takes one HTML slide
 * and the files it names, and answers its picture as a PNG. It runs beside
 * the hub, apart from it, because it draws HTML an agent wrote: it holds no
 * secret, reaches no network, and answers only the hub. It keeps a few
 * browsers open, each drawing one slide at a time, since one browser paints
 * one frame at a time however many pages it holds. A draw a caller waits on
 * (`?first=1`) goes before any drawn in the background, and those leave the
 * first browser free for it, which runs above the others, so the draws in
 * the background slow it as little as they can. Callers that ask
 * for the same slide at once share one draw, and a draw whose callers all
 * left is never started, or is stopped. POST /print takes a page the same
 * way and answers it as a PDF. POST /read takes a picture or a PDF a person
 * sent and answers the words in it (VANW-1435), one file at a time and
 * below every draw.
 */
import { SlideBrowser } from './browser.ts';
import { findChrome, type HtmlSlide } from './chrome.ts';
import { reader, Unread } from './read.ts';

/** How far below the kept browser the others run: as far as it goes, so the three of them together take about one part in twenty of the CPU a caller who waits needs. */
const BACKGROUND_NICE = 19;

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
  /** Set by the pool while the draw waits: called once the draw is moved up, so it may take the browser kept for a waiting caller. */
  wake?: () => void;
}

/**
 * Runs each draw on a free browser of `browsers`: a waiting caller's
 * first, then oldest first. The first browser is kept for callers who
 * wait whenever there are two or more: draws in the background take only
 * the others, so a caller who waits never waits behind them for a browser,
 * and takes the kept one when it is free.
 */
export function pool<B>(browsers: readonly B[]): <T>(ticket: Ticket, fn: (browser: B) => Promise<T>) => Promise<T> {
  const kept = browsers.length > 1 ? browsers[0] : undefined;
  const free = [...browsers];
  const waiting: { ticket: Ticket; go: (b: B) => void }[] = [];
  /** The browser a draw may take now: the kept one first for a caller who waits, then any; any but the kept one for a draw in the background. */
  const take = (first: boolean): B | undefined => {
    const i = first && kept !== undefined && free.includes(kept) ? free.indexOf(kept) : free.findLastIndex((b) => first || b !== kept);
    return i < 0 ? undefined : free.splice(i, 1)[0];
  };
  const hand = (): void => {
    for (;;) {
      const i = waiting.findIndex((w) => w.ticket.first);
      const at = i >= 0 ? i : 0;
      const next = waiting[at];
      const b = next && take(next.ticket.first);
      if (!next || b === undefined) return;
      waiting.splice(at, 1);
      delete next.ticket.wake;
      next.go(b);
    }
  };
  return async <T>(ticket: Ticket, fn: (browser: B) => Promise<T>): Promise<T> => {
    // A browser it may take now is taken at once; otherwise the draw waits its turn.
    const now = ticket.first || !waiting.length ? take(ticket.first) : undefined;
    const b =
      now ??
      (await new Promise<B>((go) => {
        waiting.push({ ticket, go });
        ticket.wake = hand;
        hand();
      }));
    try {
      return await fn(b);
    } finally {
      free.push(b);
      hand();
    }
  };
}

/** The slide a request asks for, or why it cannot be drawn. */
export function slideOf(body: unknown, print = false): HtmlSlide | string {
  const b = body && typeof body === 'object' ? (body as RenderBody) : undefined;
  if (!b || typeof b.html !== 'string' || !b.html) return 'html is required';
  const size = (v: unknown, d: number, max: number): number => (typeof v === 'number' && v > 0 && v <= max ? Math.round(v) : d);
  const files: Record<string, Uint8Array> = {};
  for (const [path, b64] of Object.entries(b.files ?? {})) if (typeof b64 === 'string') files[path] = new Uint8Array(Buffer.from(b64, 'base64'));
  return { html: b.html, path: typeof b.path === 'string' && b.path ? b.path : 'slide.html', files, width: size(b.width, 1920, 4096), height: size(b.height, 1080, 4096), scale: size(b.scale, 2, 3), ...(print ? { print } : {}) };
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
    if (first && !mine.ticket.first) {
      mine.ticket.first = true;
      mine.ticket.wake?.();
    }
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

/** One line of the renderer's log, as JSON. */
function say(level: 'info' | 'warn', message: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ level, time: new Date().toISOString(), message, ...fields }));
}

export function serve(opts: { port: number; chrome: string; browsers: number }): ReturnType<typeof Bun.serve> {
  const n = Math.max(1, opts.browsers);
  // The first browser is the pool's kept one: it draws the slides callers wait on, at the size a look takes them. The others draw in the background, below it.
  const browsers = Array.from({ length: n }, (_, i) => new SlideBrowser(opts.chrome, (message, fields) => say(message.endsWith('.failed') || message.endsWith('.ended') ? 'warn' : 'info', message, { browser: i, ...fields }), n > 1 && i > 0 ? { nice: BACKGROUND_NICE, scale: 2 } : { scale: n > 1 ? 1 : 2 }));
  // The kept browser starts alone, so a look right after a start finds it warm; the others start once it is, one after another.
  void browsers.reduce((before, b) => before.then(() => b.warm()), Promise.resolve());
  const run = pool(browsers);
  const draw = sharedDraws((slide, signal, ticket) =>
    run(ticket, (browser) => {
      if (signal.aborted) throw signal.reason as Error;
      return browser.draw(slide, signal);
    }),
  );
  const read = reader({ nice: BACKGROUND_NICE });
  return Bun.serve({
    port: opts.port,
    maxRequestBodySize: BODY_LIMIT,
    async fetch(req, server) {
      const url = new URL(req.url);
      if (url.pathname === '/healthz') return Response.json({ ok: true });
      if (url.pathname === '/read' && req.method === 'POST') {
        // A long PDF takes minutes, and the hub that waits says when it stops waiting.
        server.timeout(req, 0);
        const began = Date.now();
        try {
          const text = await read(new Uint8Array(await req.arrayBuffer()), req.headers.get('content-type') ?? '', req.signal);
          say('info', 'file.read', { ms: Date.now() - began, letters: text.length });
          return Response.json({ text });
        } catch (e) {
          const unread = e instanceof Unread;
          say('warn', req.signal.aborted ? 'file.dropped' : 'file.failed', { ms: Date.now() - began, error: (e as Error).message });
          return Response.json({ error: (e as Error).message }, { status: unread ? 422 : 500 });
        }
      }
      const print = url.pathname === '/print';
      if ((!print && url.pathname !== '/render') || req.method !== 'POST') return new Response('not found', { status: 404 });
      const body = await req.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(body);
      } catch {
        parsed = undefined;
      }
      const slide = slideOf(parsed, print);
      if (typeof slide === 'string') return Response.json({ error: slide }, { status: 400 });
      const started = Date.now();
      try {
        const first = url.searchParams.get('first') === '1';
        const { png, shared } = await draw(new Bun.CryptoHasher('sha256').update(`${url.pathname}\n${body}`).digest('hex'), slide, req.signal, first);
        // One line a draw: a caller that shared another's draw says so on a line of its own.
        say('info', print ? 'page.printed' : shared ? 'slide.shared' : 'slide.drawn', { ms: Date.now() - started, bytes: png.byteLength, first, scale: slide.scale });
        return new Response(png, { headers: { 'content-type': print ? 'application/pdf' : 'image/png' } });
      } catch (e) {
        const gone = req.signal.aborted;
        say(gone ? 'info' : 'warn', gone ? 'slide.dropped' : 'slide.failed', { ms: Date.now() - started, error: (e as Error).message });
        return Response.json({ error: (e as Error).message }, { status: 422 });
      }
    },
  });
}

if (import.meta.main) {
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chromium: set CHROME_PATH');
  const browsers = Number(process.env['BROWSERS'] ?? 4);
  const s = serve({ port: Number(process.env['PORT'] ?? 8080), chrome, browsers });
  say('info', 'renderer.listening', { port: s.port, chrome, browsers });
}
