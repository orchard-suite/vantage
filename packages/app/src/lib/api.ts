/**
 * How the app talks to the hub: a page's model by its address, and a write
 * through the hub's API with the session's CSRF token. A refusal throws the
 * hub's own words.
 */
import type { PageModel } from '../../../hub/src/web/app-page.ts';
import { PAGE_HEADER } from '../../../hub/src/web/app-paths.ts';


let csrf: string | undefined;

/** The session's CSRF token, from the frame. */
export function setCsrf(token: string | undefined): void {
  csrf = token;
}

/** The session's CSRF token, for a bundle the app mounts that writes on its own. */
export const csrfToken = (): string | undefined => csrf;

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
  return new Refused(status, body.details?.say ?? body.error ?? 'That did not work.', body.details);
}

/** Sends JSON and reads the answer; a refusal throws. `extra` adds headers, such as an item write's Idempotency-Key. */
export async function send<T = Record<string, unknown>>(method: string, url: string, body?: unknown, extra: Readonly<Record<string, string>> = {}): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json', ...extra };
  if (csrf) headers['x-csrf-token'] = csrf;
  const r = await fetch(url, { method, headers, credentials: 'same-origin', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/** Sends a file's bytes as they are and reads the answer; a refusal throws. */
export async function sendBytes<T>(url: string, bytes: Blob): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/octet-stream', accept: 'application/json' };
  if (csrf) headers['x-csrf-token'] = csrf;
  const r = await fetch(url, { method: 'POST', headers, credentials: 'same-origin', body: bytes });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/** Sends form data, files and all, and reads the answer; a refusal throws. `extra` adds headers, such as an Idempotency-Key. */
export async function sendForm<T>(url: string, form: FormData, extra: Readonly<Record<string, string>> = {}): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', ...extra };
  if (csrf) headers['x-csrf-token'] = csrf;
  const r = await fetch(url, { method: 'POST', headers, credentials: 'same-origin', body: form });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/** Reads JSON from the hub; a refusal throws. */
export async function get<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { headers: { accept: 'application/json' }, credentials: 'same-origin', ...(signal ? { signal } : {}) });
  const j = (await r.json().catch(() => ({}))) as T & { error?: string; details?: { say?: string } };
  if (!r.ok) throw refusal(r.status, j);
  return j;
}

/** Reads text from the hub, such as a conversation's transcript; a refusal throws. */
export async function getText(url: string, signal?: AbortSignal): Promise<string> {
  const r = await fetch(url, { headers: { accept: 'text/*' }, credentials: 'same-origin', ...(signal ? { signal } : {}) });
  if (!r.ok) throw refusal(r.status, (await r.json().catch(() => ({}))) as { error?: string; details?: { say?: string } });
  return r.text();
}

/** What asking for a page came to: its model at the address it settled on, an error to draw in the frame, or an address the app cannot draw. */
export type Fetched =
  | { readonly kind: 'page'; readonly href: string; readonly model: PageModel }
  | { readonly kind: 'error'; readonly href: string; readonly status: number; readonly message?: string }
  | { readonly kind: 'elsewhere'; readonly href: string };

/** A page's model. A page that sends the reader on is followed, and the address it settled on comes back with it. */
export async function fetchPage(href: string, signal?: AbortSignal): Promise<Fetched> {
  const r = await fetch(href, { headers: { [PAGE_HEADER]: '1', accept: 'application/json' }, credentials: 'same-origin', ...(signal ? { signal } : {}) });
  const at = new URL(r.url || href, location.origin);
  const settled = at.origin === location.origin ? `${at.pathname}${at.search}` : at.href;
  if (r.ok && r.headers.get(PAGE_HEADER) === '1') return { kind: 'page', href: settled, model: (await r.json()) as PageModel };
  if (r.ok || at.origin !== location.origin) return { kind: 'elsewhere', href: settled };
  const body = (await r.json().catch(() => ({}))) as { error?: string; details?: { exists?: boolean } };
  return { kind: 'error', href: settled, status: r.status, ...(body.details?.exists && body.error ? { message: body.error } : {}) };
}
