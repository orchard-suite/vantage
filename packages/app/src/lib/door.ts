/**
 * How this page reaches the hub. A door is a client of the same engine
 * (VAN-5030 point 1): the hub's own pages go with the browser's session,
 * its cookie and an EventSource. A pane inside another maker's app never
 * sees that session, so it carries the person's own session in its
 * Authorization header (VAN-5030 point 3): every call carries it, and a
 * stream is read with fetch, which can send it.
 * Every call the app makes to the hub goes through here.
 */
import { FetchStream, type EventStream } from './event-stream.ts';

export type { EventStream } from './event-stream.ts';

import { setCsrf } from './api.ts';
import { heard } from './release.ts';
import { RELEASE_HEADER } from '../../../hub/src/web/app-paths.ts';

/** The Authorization header's scheme for a carried session; the hub reads the same (auth/session.ts). */
const SESSION_SCHEME = 'Session';

let carried: string | undefined;

/** The session this page carries, for a pane, with its CSRF token; none for the hub's own pages. */
export function carrySession(session: { readonly session: string; readonly csrf: string } | undefined): void {
  carried = session?.session;
  setCsrf(session?.csrf);
}

/** A call to the hub, with this page's way in. Every answer names the hub's release, so the page hears of a newer one. */
export async function hubFetch(url: string, init: RequestInit = {}): Promise<Response> {
  let r: Response;
  if (!carried) r = await fetch(url, { credentials: 'same-origin', ...init });
  else {
    const headers = new Headers(init.headers);
    headers.set('authorization', `${SESSION_SCHEME} ${carried}`);
    r = await fetch(url, { ...init, headers, credentials: 'omit' });
  }
  heard(r.headers.get(RELEASE_HEADER));
  return r;
}

/** A stream of the hub's events, with this page's way in; null where the page can open none. */
export function openStream(url: string): EventStream | null {
  if (carried) return new FetchStream(url, hubFetch);
  if (typeof EventSource === 'undefined') return null;
  return new EventSource(url) as unknown as EventStream;
}
