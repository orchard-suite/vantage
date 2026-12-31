/**
 * How the app talks to the hub: a page's model by its address, and a write
 * through the hub's API with the session's CSRF token. A refusal throws the
 * hub's own words. Each write tells the telemetry when it leaves and how it
 * ended, so a press that never became a write shows, and so does a write
 * that never came back.
 */
import type { PageModel } from '../../../hub/src/web/app-page.ts';
import { PAGE_HEADER, RELEASE_HEADER } from '../../../hub/src/web/app-paths.ts';
import { paneAddress } from '../../../hub/src/web/admin-pane/paths.ts';
import { hubFetch } from './door.ts';
import { writeStarted } from './telemetry.ts';
import { knowsPage, updated } from './release.ts';
import { noteMovedOn, seenIn, seenOnScreen } from './seen.ts';

let csrf: string | undefined;

/** The session's CSRF token, from the frame. */
export function setCsrf(token: string | undefined): void {
  csrf = token;
}

/** The session's CSRF token, for a bundle the app mounts that writes on its own. */
export const csrfToken = (): string | undefined => csrf;

/** The page an address asks the hub for: the address itself, or less of it where the rest only says how the page is drawn. */
export const pageOf = (href: string): string => {
  const [path = '', query = ''] = href.split('?', 2);
  return paneAddress(path, new URLSearchParams(query)) ?? href;
};

/** A page's place in the cache of models: the page shown and a peek read the same one. */
export const pageKey = (href: string): readonly ['page', string] => ['page', href];

/** A refusal from the hub: its status and its words. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }
}

/** What the hub says when it refuses: its `say`, its error, or a plain line. */
function refusal(status: number, body: { error?: string; details?: { say?: string } & Record<string, unknown> }): Refused {
  const said = new Refused(status, body.details?.say ?? body.error ?? 'That did not work.', body.details);
  if (body.details?.['moved'] === true) noteMovedOn(said.message);
  return said;
}

/**
 * The headers every write carries: the session's CSRF token, and an
 * Idempotency-Key, which the hub asks of an item's writes so one sent twice
 * lands once. Each write gets a key of its own; a control that may send the
 * same write again passes the key it holds in `extra`. Each also says where
 * in the feed its page was read (seen.ts): the oldest on screen, or the
 * control's own in `extra`.
 */
function writeHeaders(base: Readonly<Record<string, string>>, extra: Readonly<Record<string, string>> = {}): Record<string, string> {
  const headers: Record<string, string> = { 'idempotency-key': crypto.randomUUID(), ...seenOnScreen(), ...base, ...extra };
  if (csrf) headers['x-csrf-token'] = csrf;
  return headers;
}

/** Sends a call and reads its JSON answer; a refusal throws. A write tells the telemetry when it leaves and how it ended; a read has its own span. */
async function answer<T>(url: string, init: RequestInit & { readonly method: string }): Promise<T> {
  const ended = init.method === 'GET' ? undefined : writeStarted(init.method, url);
  let r: Response;
  try {
    r = await hubFetch(url, init);
  } catch (e) {
    ended?.('failed');
    throw e;
  }
  ended?.(r.ok ? 'landed' : 'refused', r.status);
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/** Sends JSON and reads the answer; a refusal throws. `extra` adds headers, such as the Idempotency-Key of a write that may be sent again. */
export function send<T = Record<string, unknown>>(method: string, url: string, body?: unknown, extra: Readonly<Record<string, string>> = {}): Promise<T> {
  const headers = writeHeaders({ 'content-type': 'application/json', accept: 'application/json' }, extra);
  return answer<T>(url, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

/** Sends a file's bytes as they are and reads the answer; a refusal throws. */
export function sendBytes<T>(url: string, bytes: Blob, type = 'application/octet-stream'): Promise<T> {
  return answer<T>(url, { method: 'POST', headers: writeHeaders({ 'content-type': type, accept: 'application/json' }), body: bytes });
}

/** Sends form data, files and all, and reads the answer; a refusal throws. `extra` adds headers, as `send` does. */
export function sendForm<T>(url: string, form: FormData, extra: Readonly<Record<string, string>> = {}): Promise<T> {
  return answer<T>(url, { method: 'POST', headers: writeHeaders({ accept: 'application/json' }, extra), body: form });
}

/** Reads JSON from the hub; a refusal throws. */
export async function get<T>(url: string, signal?: AbortSignal, extra: Readonly<Record<string, string>> = {}): Promise<T> {
  const r = await hubFetch(url, { headers: { accept: 'application/json', ...extra }, ...(signal ? { signal } : {}) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/**
 * Reads JSON the hub versions (shared/tag.ts) unless the version held is still
 * current: then the hub answers 304 with nothing, and so does this. The app
 * holds the answer itself, so the browser's own cache stays out of it.
 */
export async function getUnlessHeld<T>(url: string, held: string | undefined, signal?: AbortSignal): Promise<T | undefined> {
  const r = await hubFetch(url, { headers: { accept: 'application/json', ...(held ? { 'if-none-match': held } : {}) }, cache: 'no-store', ...(signal ? { signal } : {}) });
  if (r.status === 304) return undefined;
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/** Reads text from the hub, such as a conversation's transcript; a refusal throws. */
export async function getText(url: string, signal?: AbortSignal): Promise<string> {
  const r = await hubFetch(url, { headers: { accept: 'text/*' }, ...(signal ? { signal } : {}) });
  if (!r.ok) throw refusal(r.status, (await r.json().catch(() => ({}))) as { error?: string; details?: { say?: string } });
  return r.text();
}

/**
 * What asking for a page came to: its model at the address it settled on, an error to draw in the frame, an address
 * the app cannot draw, or a page another release of the hub answered in a shape this app's code does not know.
 */
export type Fetched =
  /** `seen` is where in the feed the page was read, and `card` where the Inbox's open card was, when it was read apart. */
  | { readonly kind: 'page'; readonly href: string; readonly model: PageModel; readonly seen?: number; readonly card?: number }
  | { readonly kind: 'error'; readonly href: string; readonly status: number; readonly message?: string }
  | { readonly kind: 'elsewhere'; readonly href: string }
  | { readonly kind: 'release'; readonly href: string };

/** A page's model. A page that sends the reader on is followed, and the address it settled on comes back with it. */
export async function fetchPage(href: string, signal?: AbortSignal): Promise<Fetched> {
  const r = await hubFetch(href, { headers: { [PAGE_HEADER]: '1', accept: 'application/json' }, ...(signal ? { signal } : {}) });
  const at = new URL(r.url || href, location.origin);
  const settled = at.origin === location.origin ? `${at.pathname}${at.search}` : at.href;
  if (r.ok && r.headers.get(PAGE_HEADER) === '1') {
    const model = (await r.json()) as PageModel;
    const seen = seenIn(r.headers);
    return knowsPage(r.headers.get(RELEASE_HEADER), model) ? { kind: 'page', href: settled, model, ...(seen !== undefined ? { seen } : {}) } : { kind: 'release', href: settled };
  }
  if (r.ok || at.origin !== location.origin) return { kind: 'elsewhere', href: settled };
  const body = (await r.json().catch(() => ({}))) as { error?: string; details?: { exists?: boolean } };
  return { kind: 'error', href: settled, status: r.status, ...(body.details?.exists && body.error ? { message: body.error } : {}) };
}

/**
 * Reads the page at an address, beside what is drawn there now. A page another release answered is drawn like any
 * other while its shape is the one this code was built for (VAN-6008), so a page left open goes on updating. In a
 * shape this code does not know, one already drawn stays as it is and says it stopped, so a release never takes the
 * reader's place or their words, and one not drawn yet comes back as the release's, to open in full.
 */
export async function readPage(href: string, drawn: Fetched | undefined, signal?: AbortSignal): Promise<Fetched> {
  const f = await fetchPage(href, signal);
  const kept = f.kind === 'release' && drawn?.kind === 'page';
  updated('page', !kept);
  return kept ? drawn : f;
}
