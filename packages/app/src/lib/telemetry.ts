/**
 * The app's part in the hub's browser telemetry: `/telemetry.js` loads
 * first and keeps sessions, web vitals, errors, and API spans; the app
 * tells it each page the reader moves to, by the page's kind (a fixed
 * list, never a name or an address), how long the page took to come, each
 * page the hub refused, each error a page throws, and each write: when it
 * starts and how it ends, by its route, never its address.
 */

interface FaroApi {
  setView(view: { name: string }): void;
  pushEvent(name: string, attributes?: Record<string, string>): void;
  pushError(error: Error, options?: { context?: Record<string, string> }): void;
}

const faro = (): FaroApi | undefined => (globalThis as unknown as { readonly faro?: { readonly api?: FaroApi } }).faro?.api;

/** The reader moved to another page; `first` is the page the browser opened, `ms` how long its model took to come. */
export function pageShown(kind: string, first: boolean, ms: number): void {
  const f = faro();
  if (!f) return;
  f.setView({ name: kind });
  if (!first) f.pushEvent('route.change', { view: kind, ms: String(Math.round(ms)) });
}

/** A person pressed something a new chat offers to start from: which app's, and its name, never its words. */
export function starterPicked(app: string, starter: string): void {
  faro()?.pushEvent('sprout.starter', { app, starter });
}

/** The hub answered a page with an error: its status, never the address. */
export function pageRefused(status: number): void {
  faro()?.pushEvent('route.error', { status: String(status) });
}

/** A page threw while it drew. */
export function pageFailed(error: Error, kind: string): void {
  faro()?.pushError(error, { context: { view: kind } });
}

/** How deep a route is told: the API, its version or area, and the collection, as in `/api/v1/items`. */
const ROUTE_DEPTH = 3;

/**
 * A write's route, never its address: the API's first words as they are,
 * then `:x` for each part after them, which may be a key, an id, or a name
 * someone chose. The query never comes.
 */
export function routeOf(url: string): string {
  const parts = new URL(url, 'http://hub').pathname.split('/').slice(1);
  return `/${parts.map((p, i) => (i < ROUTE_DEPTH && /^[a-z][a-z0-9-]*$/.test(p) ? p : ':x')).join('/')}`;
}

/** How a write ended: the hub took it, the hub refused it, or it never reached an answer. */
export type WriteOutcome = 'landed' | 'refused' | 'failed';

/** A write is about to leave; the answer says how it ended, with the hub's status when it answered. */
export function writeStarted(method: string, url: string): (outcome: WriteOutcome, status?: number) => void {
  const route = routeOf(url);
  const t0 = performance.now();
  faro()?.pushEvent('write.start', { method, route });
  return (outcome, status) => faro()?.pushEvent('write.end', { method, route, outcome, ms: String(Math.round(performance.now() - t0)), ...(status === undefined ? {} : { status: String(status) }) });
}
