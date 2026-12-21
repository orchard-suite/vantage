/**
 * What the estate's AI gateway counted, read from Tally (ORC-4016), for the
 * Money room: every gateway key's month and its days, and whose key it is
 * by the estate's rule (a person's email, or none for an app's).
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { tallyRead } from './tally.ts';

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

/** What the gateway counted in a month (YYYY-MM). */
export async function gatewayRead(ctx: AppContext, month: string, now = Date.now()): Promise<GatewayRead> {
  const r = await tallyRead(
    ctx,
    '/v1/gateway/keys',
    month,
    (raw) => {
      const body = KeysSchema.parse(raw);
      if (!body.read) throw new Error('Tally has not read the gateway yet');
      return { read: new Date(body.read), value: body.keys.map(keyOf) };
    },
    now,
  );
  if (r.state !== 'read') return r;
  return { state: 'read', read: r.read, keys: r.value, ...(r.error ? { error: r.error } : {}) };
}

function keyOf(k: z.output<typeof KeysSchema>['keys'][number]): GatewayKey {
  return { key: k.key, ...(k.person ? { person: k.person.toLowerCase() } : {}), usd: k.cost, days: new Map(k.days.map((d) => [d.day, d.cost])) };
}
