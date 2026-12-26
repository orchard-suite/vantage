/**
 * What a person waits on in a browser (VAN-0012): each page a person
 * opens, loaded whole in Chromium as one person, timed until every panel
 * has its data, so a page whose frame comes fast but whose Timeline fills
 * late is timed by the Timeline. A load is done when no request but the
 * page's live stream of changes has been in flight for a second; its time is the end of the last answer it
 * waited on. Each load keeps its slowest request, the one a fix starts at.
 *
 * The page's live streams of changes are blocked: on each change to
 * anything it shows, a page reads itself again, so on a hub whose jobs
 * write, those reads would land in some loads and not in others. What one
 * costs is the page's own row in the trace; how often it happens is the
 * witness's.
 *
 * The hub is on this machine, so the browser reaches it through a relay
 * (relay.ts) that holds every byte for the wire people reach the busiest
 * hub over (scripts/bench/wire.ts), as an open connection does: a
 * page that asks one thing after another is as slow here as it is for them.
 * The slowest load's time is split into the wire, the hub, and the browser
 * (perf/floor.ts), along the chain of requests that decided it.
 *
 * The speed bench runs it on its own hub (`bun scripts/bench/speed.ts
 * --browser [--only today,inbox]`), which signs the person in from the
 * proxy's headers. Chromium comes from `bunx playwright install chromium`.
 */
import { chromium, type Request } from 'playwright-core';
import { budgetOf, type Budget } from './perf/budgets.ts';
import { hubMsOf, splitOf, type PageSplit, type Sent } from './perf/floor.ts';
import type { Subject } from './perf/surfaces.ts';
import { startRelay } from './relay.ts';
import { SURFACES } from './perf/surfaces.ts';

const QUIET_MS = 1000;
/** The hub's streams of changes, which a page opens after it drew. */
const LIVE = ['*/api/events*', '*/api/me/events*', '*/api/sprout/events*'];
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
  /** Every request of the slowest load that went to the hub, by its route's shape, from when it began to when it ended: a request that begins only as another ends waits on it. */
  readonly waterfall: readonly Sent[];
  /** Where the slowest load's time went. */
  readonly split: PageSplit;
  readonly error?: string;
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

/** The hub's own time on a request that took `ms`, from its answer. One the page dropped before it answered waited on the hub all along. */
const hubOf = async (r: Request, ms: number): Promise<number> => (r.failure() ? ms : (hubMsOf(await r.response().then((x) => x?.headerValue('server-timing'), () => null)) ?? 0));

/** Loads each page a person opens, as `subject`, `loads` times after one that warms what a process starts once. */
export async function timePages(hub: string, subject: Subject, o: { readonly only?: readonly string[] | undefined; readonly loads: number; /** One round trip on the wire, which the relay in front of the hub adds. */ readonly wireMs: number; readonly log: (line: string) => void }): Promise<PageTiming[]> {
  const base = hub.replace(/\/$/, '');
  const pages = SURFACES.filter((s) => s.who === 'person' && (!o.only || o.only.includes(s.id))).flatMap((s) => {
    const first = s.steps(subject)[0]?.[0];
    return first && (first.page || first.html) && first.method === 'GET' ? [{ id: s.id, path: first.path }] : [];
  });

  // The pages keep the hub's own address, which its sign-in and its check of a write's origin know; only the connection goes to the relay.
  const wire = await startRelay(base, o.wireMs);
  const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${new URL(base).host} ${new URL(wire.url).host}`] });
  const out: PageTiming[] = [];
  try {
    const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-user': subject.email, 'x-forwarded-email': subject.email }, viewport: { width: 1440, height: 900 } });
    for (const p of pages) {
      const times: number[] = [];
      let slowest = { path: '', ms: 0 };
      let requests = 0;
      let waterfall: Sent[] = [];
      let error: string | undefined;
      for (let i = 0; i <= o.loads; i++) {
        const page = await context.newPage();
        // What the browser's own cache answers never crosses the wire.
        const cached = new Set<string>();
        const ids = new Map<string, string>();
        const cdp = await context.newCDPSession(page);
        cdp.on('Network.requestWillBeSent', (e) => {
          ids.set(e.requestId, e.request.url);
        });
        cdp.on('Network.requestServedFromCache', (e) => {
          const url = ids.get(e.requestId);
          if (url) cached.add(url);
        });
        cdp.on('Network.responseReceived', (e) => {
          if (e.response.fromDiskCache) cached.add(e.response.url);
        });
        await cdp.send('Network.enable');
        await cdp.send('Network.setBlockedURLs', { urls: LIVE });
        const inFlight = new Map<unknown, number>();
        const ended: { path: string; at: number }[] = [];
        const fall: Promise<Sent & { readonly url: string }>[] = [];
        let last = performance.now();
        const t0 = performance.now();
        // A live stream of changes stays open while the page does: it is no data the page waits on.
        page.on('request', (r) => void (waited(r) && inFlight.set(r, performance.now() - t0)));
        const done = (r: Request): void => {
          const start = inFlight.get(r);
          if (start === undefined) return;
          inFlight.delete(r);
          last = performance.now();
          const path = new URL(r.url()).pathname;
          ended.push({ path, at: last - t0 });
          const end = last - t0;
          fall.push(hubOf(r, end - start).then((hub) => ({ url: r.url(), path: shapeOf(path), start: Math.round(start), end: Math.round(end), hub: Math.round(hub) })));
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
        const sent = (await Promise.all(fall)).filter((x) => !cached.has(x.url)).map(({ url: _, ...x }) => x);
        await page.close();
        // The first load warms what a process starts once, as the API bench's does.
        if (i === 0) continue;
        const ms = Math.round(last - t0);
        times.push(ms);
        requests = Math.max(requests, ended.length);
        if (ms >= slowest.ms) {
          const end = ended.sort((a, b) => b.at - a.at)[0];
          slowest = { path: shapeOf(end?.path ?? p.path), ms: Math.round(end?.at ?? ms) };
          waterfall = sent.sort((a, b) => a.start - b.start);
        }
      }
      const sorted = [...times].sort((a, b) => a - b);
      const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
      const split = splitOf(waterfall, o.wireMs);
      out.push({ surface: p.id, n: times.length, p50: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] ?? 0, budget: budgetOf(p.id), slowest, requests, waterfall, split, ...(error ? { error } : {}) });
      o.log(`${p.id}: p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, last to end ${slowest.path} at ${slowest.ms} ms; of the slowest load ${split.wire} ms is the wire (${split.rounds} round trips one after another), ${split.hub} ms the hub, ${split.browser} ms the browser: ${split.chain.join(' then ')}${error ? `, ${error}` : ''}`);
    }
  } finally {
    await browser.close();
    wire.stop();
  }
  return out;
}
