/**
 * What the estate's AI gateway counted, read from Tally (ORC-4016), for the
 * Money room: every gateway key's month and its days, and whose key it is
 * by the estate's rule (a person's email, or none for an app's). The hub
 * reads it with TALLY_URL and TALLY_TOKEN; without TALLY_URL there is no
 * gateway, and the room shows only what runs reported.
 *
 * A read is kept a few minutes for each month. A read that fails keeps the
 * last good one with its error, so the room says how old its count is and
 * never shows a gateway that used nothing.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';

const TIMEOUT_MS = 8000;
/** How long a good read serves before the next one. */
const FRESH_MS = 5 * 60_000;
/** How long a failed read waits before it tries again. */
const RETRY_MS = 60_000;

const KeysSchema = z.object({
  month: z.string(),
  read: z.string().optional(),
  keys: z.array(
    z.object({
      key: z.string().min(1),
      person: z.string().optional(),
      cost: z.number(),
      days: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), cost: z.number() })).default([]),
    }),
  ),
});

/** One gateway key's month: its key, whose it is, and what it cost each day it used anything. */
export interface GatewayKey {
  readonly key: string;
  /** The person's email, lowercased; absent for an app's key. */
  readonly person?: string;
  readonly usd: number;
  /** Day (YYYY-MM-DD) to US dollars. */
  readonly days: ReadonlyMap<string, number>;
}

export type GatewayRead =
  | { readonly state: 'off' }
  /** `read` is when Tally last read the gateway; `error` is why the newest try failed, when it did. */
  | { readonly state: 'read'; readonly read: Date; readonly keys: readonly GatewayKey[]; readonly error?: string }
  /** No read has ever worked for this month. */
  | { readonly state: 'failed'; readonly error: string };

interface Held {
  good?: { readonly read: Date; readonly keys: readonly GatewayKey[]; readonly at: number };
  error?: { readonly message: string; readonly at: number };
}

const held = new WeakMap<AppContext, Map<string, Held>>();

/** What the gateway counted in a month (YYYY-MM). */
export async function gatewayRead(ctx: AppContext, month: string, now = Date.now()): Promise<GatewayRead> {
  const { TALLY_URL: base, TALLY_TOKEN: token } = ctx.config;
  if (!base) return { state: 'off' };
  // A token kept in a secret that has not reached the hub yet: the gateway is there, and the room says why it cannot read it.
  if (!token) return { state: 'failed', error: 'The hub has TALLY_URL but no TALLY_TOKEN.' };
  let months = held.get(ctx);
  if (!months) held.set(ctx, (months = new Map()));
  const h = months.get(month) ?? {};
  months.set(month, h);
  const fresh = h.good && now - h.good.at < FRESH_MS && !h.error;
  const waiting = h.error && now - h.error.at < RETRY_MS;
  if (!fresh && !waiting) {
    try {
      const res = await ctx.fetch(`${base}/v1/gateway/keys?month=${encodeURIComponent(month)}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`Tally answered ${res.status}`);
      const body = KeysSchema.parse(await res.json());
      if (!body.read) throw new Error('Tally has not read the gateway yet');
      h.good = { read: new Date(body.read), keys: body.keys.map(keyOf), at: now };
      delete h.error;
    } catch (err) {
      const message = err instanceof z.ZodError ? 'Tally answered in a shape the hub does not read' : err instanceof Error ? err.message : String(err);
      h.error = { message, at: now };
      ctx.log.warn('money.gateway.failed', { month, error: message });
    }
  }
  if (h.good) return { state: 'read', read: h.good.read, keys: h.good.keys, ...(h.error ? { error: h.error.message } : {}) };
  return { state: 'failed', error: h.error?.message ?? 'not read' };
}

function keyOf(k: z.output<typeof KeysSchema>['keys'][number]): GatewayKey {
  return { key: k.key, ...(k.person ? { person: k.person.toLowerCase() } : {}), usd: k.cost, days: new Map(k.days.map((d) => [d.day, d.cost])) };
}
