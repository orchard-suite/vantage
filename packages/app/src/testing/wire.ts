/**
 * The hub's API for a component test: every call the page makes is kept,
 * and each is answered from the test's own function. A file that wires
 * calls `withWire()` once, so the real fetch comes back after each test.
 */
import { afterEach } from 'bun:test';
import { act } from '@testing-library/react';

export interface Sent {
  readonly url: string;
  readonly method: string;
  readonly body: unknown;
}

/** An answer with a status other than 200. */
export class Reply {
  constructor(
    readonly status: number,
    readonly body: unknown = {},
  ) {}
}

/** Where a page listens for the hub's live events. */
export const LIVE_EVENTS = '/api/events';

export function withWire(): void {
  const real = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = real;
  });
}

/** Answers each call with `answer`'s body for its address, or its Reply; returns the calls as they are made. */
export function wire(answer: (url: string) => unknown = () => ({})): Sent[] {
  const sent: Sent[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    // The live events stream a page opens on its own is no call a test asks about.
    if (!url.startsWith(LIVE_EVENTS)) sent.push({ url, method: String(init.method ?? 'GET'), body: typeof init.body === 'string' ? JSON.parse(init.body) : (init.body ?? undefined) });
    const a = answer(url);
    const r = a instanceof Reply ? a : new Reply(200, a);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return sent;
}

/** Lets the writes a test started land. */
export const settle = (): Promise<void> => act(() => new Promise<void>((r) => setTimeout(r, 0)));
