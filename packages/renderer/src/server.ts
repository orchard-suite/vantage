/**
 * The slide renderer service (VAN-3033): POST /render takes one HTML slide
 * and the files it names, and answers its picture as a PNG. It runs beside
 * the hub, apart from it, because it draws HTML an agent wrote: it holds no
 * secret, reaches no network, and answers only the hub. A few draws run at
 * once; the rest wait their turn.
 */
import { drawHtml, findChrome, type HtmlSlide } from './chrome.ts';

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

export function serve(opts: { port: number; chrome: string; concurrency: number }): ReturnType<typeof Bun.serve> {
  const run = limiter(opts.concurrency);
  return Bun.serve({
    port: opts.port,
    maxRequestBodySize: BODY_LIMIT,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/healthz') return Response.json({ ok: true });
      if (url.pathname !== '/render' || req.method !== 'POST') return new Response('not found', { status: 404 });
      const slide = slideOf(await req.json().catch(() => undefined));
      if (typeof slide === 'string') return Response.json({ error: slide }, { status: 400 });
      const started = Date.now();
      try {
        const png = await run(() => drawHtml(slide, opts.chrome));
        console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message: 'slide.drawn', ms: Date.now() - started, bytes: png.byteLength }));
        return new Response(png, { headers: { 'content-type': 'image/png' } });
      } catch (e) {
        console.log(JSON.stringify({ level: 'warn', time: new Date().toISOString(), message: 'slide.failed', ms: Date.now() - started, error: (e as Error).message }));
        return Response.json({ error: (e as Error).message }, { status: 422 });
      }
    },
  });
}

if (import.meta.main) {
  const chrome = findChrome();
  if (!chrome) throw new Error('no Chromium: set CHROME_PATH');
  const s = serve({ port: Number(process.env['PORT'] ?? 8080), chrome, concurrency: Number(process.env['CONCURRENCY'] ?? 2) });
  console.log(JSON.stringify({ level: 'info', time: new Date().toISOString(), message: 'renderer.listening', port: s.port, chrome }));
}
