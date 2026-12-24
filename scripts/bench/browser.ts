/**
 * What a person waits on in a browser (VAN-0012): each page a person
 * opens, loaded whole in Chromium as one person, timed until every panel
 * has its data, so a page whose frame comes fast but whose Timeline fills
 * late is timed by the Timeline. A load is done when no request but the
 * page's live stream of changes has been in flight for a second; its time is the end of the last answer it
 * waited on. Each load keeps its slowest request, the one a fix starts at.
 *
 * The speed bench runs it on its own hub (`bun scripts/bench/speed.ts
 * --browser [--only today,inbox]`), which signs the person in from the
 * proxy's headers. Chromium comes from `bunx playwright install chromium`.
 */
import { chromium } from 'playwright-core';
import { budgetOf, type Budget } from './perf/budgets.ts';
import type { Subject } from './perf/surfaces.ts';
import { SURFACES } from './perf/surfaces.ts';

const QUIET_MS = 1000;
/** A page's live stream of changes stays open while the page does, and its telemetry reports after it drew: neither is data the page waits on. */
const waited = (r: { resourceType(): string; url(): string }): boolean => r.resourceType() !== 'eventsource' && !new URL(r.url()).pathname.startsWith('/api/telemetry');
const LIMIT_MS = 120_000;

export interface PageTiming {
  readonly surface: string;
  readonly n: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly budget: Budget;
  /** The request that ended last in the slowest load, by its route, and when it ended. */
  readonly slowest: { readonly path: string; readonly ms: number };
  readonly requests: number;
  /** Every request of the slowest load, by its route's shape, from when it began to when it ended: a request that begins only as another ends waits on it. */
  readonly waterfall: readonly Request[];
  readonly error?: string;
}

interface Request {
  readonly path: string;
  readonly start: number;
  readonly end: number;
}

/** The words a space's path uses for its own parts; any other segment there names a document. */
const PARTS = new Set(['work', 'decisions', 'records', 'goals', 'api', 'plan', 'map', 'pages', 'settings']);

/** A path cut to its route's shape: a space, a document, and any segment holding a digit become placeholders, so a waterfall reads by route. */
export function shapeOf(path: string): string {
  const seg = path.split('/');
  return seg
    .map((x, i) => {
      if (!x) return x;
      if (seg[i - 1] === 'w' || seg[i - 1] === 'spaces' || seg[i - 1] === 'workspaces') return ':workspace';
      if (seg[i - 1] === 'program' || seg[i - 1] === 'scopes') return ':scope';
      if (seg[1] === 'w' && i === 3 && !PARTS.has(x)) return ':doc';
      return /^v\d+$/.test(x) || (!/\d/.test(x) && x.length <= 24) ? x : ':id';
    })
    .join('/');
}

/** Loads each page a person opens, as `subject`, `loads` times after one that warms what a process starts once. */
export async function timePages(hub: string, subject: Subject, o: { readonly only?: readonly string[] | undefined; readonly loads: number; readonly log: (line: string) => void }): Promise<PageTiming[]> {
  const base = hub.replace(/\/$/, '');
  const pages = SURFACES.filter((s) => s.who === 'person' && (!o.only || o.only.includes(s.id))).flatMap((s) => {
    const first = s.steps(subject)[0]?.[0];
    return first && (first.page || first.html) && first.method === 'GET' ? [{ id: s.id, path: first.path }] : [];
  });

  const browser = await chromium.launch();
  const out: PageTiming[] = [];
  try {
    const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-user': subject.email, 'x-forwarded-email': subject.email }, viewport: { width: 1440, height: 900 } });
    for (const p of pages) {
      const times: number[] = [];
      let slowest = { path: '', ms: 0 };
      let requests = 0;
      let waterfall: Request[] = [];
      let error: string | undefined;
      for (let i = 0; i <= o.loads; i++) {
        const page = await context.newPage();
        const inFlight = new Map<unknown, number>();
        const ended: { path: string; at: number }[] = [];
        const fall: Request[] = [];
        let last = performance.now();
        const t0 = performance.now();
        // A live stream of changes stays open while the page does: it is no data the page waits on.
        page.on('request', (r) => void (waited(r) && inFlight.set(r, performance.now() - t0)));
        const done = (r: { url(): string }): void => {
          const start = inFlight.get(r);
          if (start === undefined) return;
          inFlight.delete(r);
          last = performance.now();
          const path = new URL(r.url()).pathname;
          ended.push({ path, at: last - t0 });
          fall.push({ path: shapeOf(path), start: Math.round(start), end: Math.round(last - t0) });
        };
        page.on('requestfinished', done);
        page.on('requestfailed', done);
        try {
          await page.goto(`${base}${p.path}`, { waitUntil: 'commit', timeout: LIMIT_MS });
          while (inFlight.size || performance.now() - last < QUIET_MS) {
            if (performance.now() - t0 > LIMIT_MS) throw new Error(`still loading after ${LIMIT_MS / 1000} s`);
            await Bun.sleep(50);
          }
        } catch (err) {
          error = (err as Error).message.slice(0, 160);
        }
        await page.close();
        // The first load warms what a process starts once, as the API bench's does.
        if (i === 0) continue;
        const ms = Math.round(last - t0);
        times.push(ms);
        requests = Math.max(requests, ended.length);
        if (ms >= slowest.ms) {
          const end = ended.sort((a, b) => b.at - a.at)[0];
          slowest = { path: shapeOf(end?.path ?? p.path), ms: Math.round(end?.at ?? ms) };
          waterfall = fall.sort((a, b) => a.start - b.start);
        }
      }
      const sorted = [...times].sort((a, b) => a - b);
      const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
      out.push({ surface: p.id, n: times.length, p50: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] ?? 0, budget: budgetOf(p.id), slowest, requests, waterfall, ...(error ? { error } : {}) });
      o.log(`${p.id}: p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, last to end ${slowest.path} at ${slowest.ms} ms${error ? `, ${error}` : ''}`);
    }
  } finally {
    await browser.close();
  }
  return out;
}
