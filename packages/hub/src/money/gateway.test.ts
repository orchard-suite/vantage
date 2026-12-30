/** The Money room's read of the AI gateway from Tally (ORC-4016): a read that fails never shows a gateway that used nothing. */
import { expect, test } from 'bun:test';
import { testContext } from '../testing.ts';
import { gatewayRead } from './gateway.ts';
import { unreported } from './gateway-spend.ts';

const MONTH = '2026-12';
const KEYS = { month: MONTH, read: '2026-12-17T14:00:00.000Z', keys: [{ key: 'dev--ada--max', person: 'Ada@Example.com', cost: 40, days: [{ day: '2026-12-16', cost: 15 }, { day: '2026-12-17', cost: 25 }] }] };

test('a gateway read that fails keeps the last good count with its error, and one never read says so', async () => {
  let up = true;
  const fetch = Object.assign(async () => (up ? Response.json(KEYS) : new Response('unavailable', { status: 503 })), { preconnect: () => undefined });
  const ctx = await testContext({ env: { TALLY_URL: 'https://tally.example.com', TALLY_TOKEN: 'tally-token' }, fetch });
  const t0 = Date.parse('2026-12-17T15:00:00.000Z');

  const first = await gatewayRead(ctx, MONTH, t0);
  expect(first).toMatchObject({ state: 'read', keys: [{ key: 'dev--ada--max', person: 'ada@example.com', usd: 40 }] });

  // Tally goes down, and the count is due again: the room keeps the last count, and says why it is old.
  up = false;
  const later = await gatewayRead(ctx, MONTH, t0 + 10 * 60_000);
  expect(later.state).toBe('read');
  if (later.state !== 'read') return;
  expect(later.keys[0]?.usd).toBe(40);
  expect(later.read.toISOString()).toBe(KEYS.read);
  expect(later.error).toBe('Tally answered 503');

  // A month no read ever worked for is a failed read, never a month of zero.
  expect(await gatewayRead(ctx, '2026-11', t0)).toEqual({ state: 'failed', error: 'Tally answered 503' });

  // Tally answers again after the wait: the error clears.
  up = true;
  expect(await gatewayRead(ctx, MONTH, t0 + 12 * 60_000)).not.toHaveProperty('error');
});

test('a gateway address with no token starts the hub and reads as failed, never as no gateway', async () => {
  const ctx = await testContext({ env: { TALLY_URL: 'https://tally.example.com' } });
  expect(await gatewayRead(ctx, MONTH)).toEqual({ state: 'failed', error: 'The hub has TALLY_URL but no TALLY_TOKEN.' });
});

test("what nobody reported adds up to the month's gap, though a report came a day late, and is never under zero", () => {
  const days = (o: Record<string, number>) => new Map(Object.entries(o));
  const blank = unreported(days({ '2026-12-01': 100, '2026-12-02': 20, '2026-12-03': 40 }), days({ '2026-12-01': 60, '2026-12-02': 50 }));
  expect([...blank]).toEqual([['2026-12-01', 25], ['2026-12-03', 25]]);
  expect(unreported(days({ '2026-12-01': 30 }), days({ '2026-12-02': 31 })).size).toBe(0);
});

test('a Tally that counts no gateway reads as no gateway, never as a failure', async () => {
  const fetch = Object.assign(async () => new Response('404 page not found', { status: 404 }), { preconnect: () => undefined });
  const ctx = await testContext({ env: { TALLY_URL: 'https://tally.example.com', TALLY_TOKEN: 'tally-token' }, fetch });
  expect(await gatewayRead(ctx, MONTH)).toEqual({ state: 'off' });
});
