/**
 * The Money room's reads from Tally (ORC-4016), one shape for each: the
 * hub reads them with TALLY_URL and TALLY_TOKEN, and without TALLY_URL
 * there is nothing to read. Tally serves a read only where it counts that
 * source, so a read it does not have (404) is an estate without the
 * source, such as one with no AI gateway: off, never a failure.
 *
 * A read is kept a few minutes for each month. A read that fails keeps the
 * last good one with its error, so the room says how old its count is and
 * never shows a count of nothing.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';

const TIMEOUT_MS = 8000;
/** How long a good read serves before the next one. */
const FRESH_MS = 5 * 60_000;
/** How long a failed read waits before it tries again. */
const RETRY_MS = 60_000;

export type TallyRead<T> =
  | { readonly state: 'off' }
  /** `read` is when Tally last read its source; `error` is why the newest try failed, when it did. */
  | { readonly state: 'read'; readonly read: Date; readonly value: T; readonly error?: string }
  /** No read has ever worked for this month. */
  | { readonly state: 'failed'; readonly error: string };

interface Held<T> {
  good?: { readonly read: Date; readonly value: T; readonly at: number };
  error?: { readonly message: string; readonly at: number };
  /** When Tally last said it does not count this source. */
  absent?: number;
}

const held = new WeakMap<AppContext, Map<string, Held<unknown>>>();

/**
 * What Tally answers at `path` for a month (YYYY-MM), or for what `query`
 * asks in its place. `parse` turns its
 * answer into the value and when Tally read its source, and throws when it
 * cannot.
 */
export async function tallyRead<T>(ctx: AppContext, path: string, month: string | { readonly days: number }, parse: (body: unknown, now: number) => { readonly read: Date; readonly value: T }, now = Date.now()): Promise<TallyRead<T>> {
  const { TALLY_URL: base, TALLY_TOKEN: token } = ctx.config;
  if (!base) return { state: 'off' };
  // A token kept in a secret that has not reached the hub yet: Tally is there, and the room says why it cannot read it.
  if (!token) return { state: 'failed', error: 'The hub has TALLY_URL but no TALLY_TOKEN.' };
  let reads = held.get(ctx);
  if (!reads) held.set(ctx, (reads = new Map()));
  const query = typeof month === 'string' ? `month=${encodeURIComponent(month)}` : `days=${month.days}`;
  const key = `${path} ${query}`;
  const h = (reads.get(key) ?? {}) as Held<T>;
  reads.set(key, h);
  if (h.absent !== undefined && now - h.absent < FRESH_MS) return { state: 'off' };
  const fresh = h.good && now - h.good.at < FRESH_MS && !h.error;
  const waiting = h.error && now - h.error.at < RETRY_MS;
  if (!fresh && !waiting) {
    try {
      const res = await ctx.fetch(`${base}${path}?${query}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.status === 404) {
        reads.set(key, { absent: now });
        return { state: 'off' };
      }
      if (!res.ok) throw new Error(`Tally answered ${res.status}`);
      const got = parse(await res.json(), now);
      h.good = { ...got, at: now };
      delete h.error;
    } catch (err) {
      const message = err instanceof z.ZodError ? 'Tally answered in a shape the hub does not read' : err instanceof Error ? err.message : String(err);
      h.error = { message, at: now };
      ctx.log.warn('money.tally.failed', { path, query, error: message });
    }
  }
  if (h.good) return { state: 'read', read: h.good.read, value: h.good.value, ...(h.error ? { error: h.error.message } : {}) };
  return { state: 'failed', error: h.error?.message ?? 'not read' };
}
