/**
 * The app's part in the hub's browser telemetry: `/telemetry.js` loads
 * first and keeps sessions, web vitals, errors, and API spans; the app
 * tells it each page the reader moves to, by the page's kind (a fixed
 * list, never a name or an address), and each error a page throws.
 */

interface FaroApi {
  setView(view: { name: string }): void;
  pushEvent(name: string, attributes?: Record<string, string>): void;
  pushError(error: Error, options?: { context?: Record<string, string> }): void;
}

const faro = (): FaroApi | undefined => (globalThis as unknown as { readonly faro?: { readonly api?: FaroApi } }).faro?.api;

/** The reader moved to another page; `first` is the page the browser opened. */
export function pageShown(kind: string, first: boolean): void {
  const f = faro();
  if (!f) return;
  f.setView({ name: kind });
  if (!first) f.pushEvent('route.change', { view: kind });
}

/** A page threw while it drew. */
export function pageFailed(error: Error, kind: string): void {
  faro()?.pushError(error, { context: { view: kind } });
}
