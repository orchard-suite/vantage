/**
 * A server-sent event stream that a notice feeds. It pings while it is
 * open and ends its subscription when the reader leaves or the copy
 * drains. What it reads on a notice is read for the caller who holds the
 * stream open, on that caller's connections, never the hub's own: a
 * notice's handler is the hub's work, so a read left inside it would wait
 * behind the one connection the hub's own loops get (db/shares.ts).
 */
import type { Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import { currentWork } from '../load/work.ts';

const PING_MS = 25_000;

/**
 * Reads what is new each time it is called, one read at a time: a call
 * that lands while a read runs reads again after it, so a notice is never
 * lost and never read twice at once. `read` answers true while there may
 * be more to read. Made where the stream opens, so each read after the
 * first is a pass named `name` that serves the stream's own caller.
 */
export function follower(ctx: AppContext, name: string, read: () => Promise<boolean>): () => Promise<void> {
  const serves = currentWork()?.area ?? 'people';
  let reading = false;
  let again = false;
  const pass = async (): Promise<void> => {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    try {
      do {
        again = false;
        while (await read());
      } while (again);
    } finally {
      reading = false;
    }
  };
  return () => ctx.load.loop(name, pass, { kind: 'listen', serves });
}

/** An event stream that pings, and ends its subscription when the reader leaves or the copy drains. */
export function eventStream(c: Context<HubEnv>, ctx: AppContext, open: (write: (text: string) => void, end: () => void) => Promise<() => Promise<void>>): Response {
  const enc = new TextEncoder();
  let unsubscribe: (() => Promise<void>) | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const stop = (): void => {
    clearInterval(ping);
    unsubscribe?.().catch((err: unknown) => ctx.log.debug('sprout.stream.unsubscribe.failed', { error: err }));
    unsubscribe = undefined;
  };
  const body = new ReadableStream({
    async start(controller) {
      controller.enqueue(enc.encode(': connected\n\nretry: 1000\n\n'));
      const write = (text: string): void => {
        try {
          controller.enqueue(enc.encode(text));
        } catch {
          // the stream closed between the notice and this write
        }
      };
      const end = (): void => {
        stop();
        try {
          controller.close();
        } catch {
          // already closed by the reader
        }
      };
      unsubscribe = await open(write, end);
      ping = setInterval(() => write(': ping\n\n'), PING_MS);
      c.req.raw.signal.addEventListener('abort', end);
    },
    cancel: stop,
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
}
