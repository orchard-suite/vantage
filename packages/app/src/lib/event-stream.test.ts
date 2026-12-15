/** A pane reaches the hub with its token, and reads the hub's events with fetch the way EventSource would (VAN-5030 point 1). */
import { afterEach, describe, expect, test } from 'bun:test';
import { csrfToken } from './api.ts';
import { carrySession, hubFetch, openStream } from './door.ts';
import { FetchStream } from './event-stream.ts';

const body = (chunks: readonly string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(c) {
      for (const chunk of chunks) c.enqueue(new TextEncoder().encode(chunk));
      c.close();
    },
  });

const settle = () => new Promise((r) => setTimeout(r, 10));

describe('an initiative read with fetch', () => {
  test('hands each named event its data, across chunks, and sends the last id when it opens again', async () => {
    const asked: Headers[] = [];
    let calls = 0;
    const stream = new FetchStream('/api/events', async (_url, init) => {
      asked.push(new Headers(init?.headers));
      calls += 1;
      if (calls > 1) return new Response('no', { status: 403 });
      return new Response(body([': hello\n\nid: 7\nevent: conv', 'ersations\ndata: {"a":\ndata: 1}\n\n', 'retry: 40\ndata: plain\n\n']));
    });
    const got: string[] = [];
    let opened = 0;
    let errors = 0;
    stream.onopen = () => (opened += 1);
    stream.onerror = () => (errors += 1);
    stream.addEventListener('conversations', (e) => got.push(`conversations ${e.data}`));
    stream.addEventListener('message', (e) => got.push(`message ${e.data}`));
    await settle();
    expect(got).toEqual(['conversations {"a":\n1}', 'message plain']);
    expect(opened).toBe(1);
    // The stream ended, so it says so and tries again after the wait the hub named.
    expect(errors).toBe(1);
    expect(stream.readyState).toBe(0);
    await new Promise((r) => setTimeout(r, 80));
    expect(asked[1]?.get('last-event-id')).toBe('7');
    // A refusal is for good.
    expect(stream.readyState).toBe(2);
    stream.close();
  });
});

describe('the way in', () => {
  afterEach(() => carrySession(undefined));

  test("a pane's calls carry the person's session and no cookie; the hub's own pages go with the session", async () => {
    const seen: { auth: string | null; credentials: RequestCredentials | undefined }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      seen.push({ auth: new Headers(init?.headers).get('authorization'), credentials: init?.credentials });
      return new Response(body([]));
    }) as typeof fetch;
    try {
      await hubFetch('/api/v1/sprout');
      carrySession({ session: 'sealed', csrf: 'c1' });
      expect(csrfToken()).toBe('c1');
      await hubFetch('/api/v1/sprout', { headers: { accept: 'application/json' } });
      const s = openStream('/api/events');
      expect(s).toBeInstanceOf(FetchStream);
      s?.close();
    } finally {
      globalThis.fetch = real;
    }
    expect(seen[0]).toEqual({ auth: null, credentials: 'same-origin' });
    expect(seen[1]).toEqual({ auth: 'Session sealed', credentials: 'omit' });
  });
});
