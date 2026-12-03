/** The ledger's arithmetic, and that two flushes of one hour add up in one row (VAN-3107). */
import { describe, expect, test } from 'bun:test';
import { BOUNDS, HOUR_MS, Ledger, PENDING_MAX, bucketOf, quantile } from './ledger.ts';
import type { Db } from '../db/db.ts';
import { createLogger, type LogFields } from '../log.ts';
import { newWork, timed, within } from './work.ts';
import { testContext } from '../testing.ts';

describe('buckets and quantiles', () => {
  test('a timing falls in the first bucket whose bound holds it; past the last it has a bucket of its own', () => {
    expect(bucketOf(0)).toBe(0);
    expect(bucketOf(5)).toBe(0);
    expect(bucketOf(6)).toBe(1);
    expect(bucketOf(2_400)).toBe(BOUNDS.indexOf(2_500));
    expect(bucketOf(10_000_000)).toBe(BOUNDS.length);
  });

  test('a quantile is the bound of the bucket it falls in, never past the slowest call', () => {
    const b = new Array(BOUNDS.length + 1).fill(0);
    b[bucketOf(3)] = 90;
    b[bucketOf(800)] = 9;
    b[bucketOf(40_000)] = 1;
    expect(quantile(b, 0.5, 40_000)).toBe(5);
    expect(quantile(b, 0.95, 40_000)).toBe(1_000);
    expect(quantile(b, 0.999, 40_000)).toBe(40_000);
    expect(quantile(b, 0.5, 2)).toBe(2);
    expect(quantile([], 0.5, 0)).toBeNull();
  });
});

describe('work and its parts', () => {
  test('a part inside another counts only to the outer one, and time outside any work goes to the background', async () => {
    const work = newWork('test', 'people', 'person:u', 'people');
    const outside: number[] = [];
    await within(work, () => timed('render', () => timed('db', async () => 1)));
    expect(work.parts.render.calls).toBe(1);
    expect(work.parts.db.calls).toBe(0);
    await timed('db', async () => 1, (ms) => outside.push(ms));
    expect(outside.length).toBe(1);
  });
});

describe('the ledger', () => {
  test('two flushes in one hour add their counts and their buckets into one row', async () => {
    const ctx = await testContext();
    const ledger = ctx.load.ledger;
    await ledger.flush();
    await ctx.db.query('delete from load_hours');
    ledger.note('route', 'GET /x', { calls: 1, ms: 3, time: 3, peak: 3 });
    ledger.note('route', 'GET /x', { calls: 1, ms: 700, time: 700, peak: 700 });
    await ledger.flush();
    ledger.note('route', 'GET /x', { calls: 1, ms: 4, time: 4, peak: 4, errors: 1 });
    await ledger.flush();
    const rows = await ctx.db.query<{ calls: number; ms: number; errors: number; peak: number; buckets: number[] }>("select calls::int, ms::float8 as ms, errors::int, peak::float8 as peak, buckets from load_hours where kind = 'route' and name = 'GET /x'");
    expect(rows.length).toBe(1);
    expect(rows[0]!.calls).toBe(3);
    expect(rows[0]!.errors).toBe(1);
    expect(Number(rows[0]!.peak)).toBe(700);
    const b = rows[0]!.buckets.map(Number);
    expect(b[bucketOf(3)]).toBe(2);
    expect(b[bucketOf(700)]).toBe(1);
    await ctx.db.close();
  });
});

describe('a store that keeps failing', () => {
  test('keeps what it could not store, never more than PENDING_MAX rows, letting the oldest hours go first', async () => {
    const down = { query: () => Promise.reject(new Error('database down')) } as unknown as Db;
    const warned: LogFields[] = [];
    const log = createLogger('warn', { write: (line) => void warned.push(JSON.parse(line) as LogFields) });
    const ledger = new Ledger(down, log);
    const realNow = Date.now;
    try {
      const start = Math.floor(realNow() / HOUR_MS) * HOUR_MS;
      Date.now = () => start;
      for (let i = 0; i < PENDING_MAX; i++) ledger.note('route', `GET /old/${i}`, { calls: 1 });
      await ledger.flush();
      expect(ledger.held).toBe(PENDING_MAX);
      Date.now = () => start + HOUR_MS;
      for (let i = 0; i < 10; i++) ledger.note('route', `GET /new/${i}`, { calls: 1 });
      await ledger.flush();
      expect(ledger.held).toBe(PENDING_MAX);
      expect(ledger.noted('route', 'GET /new/9')?.calls).toBe(1);
      expect(warned.at(-1)).toMatchObject({ msg: 'load.store.failed', rows: PENDING_MAX + 10, dropped: 10 });
    } finally {
      Date.now = realNow;
    }
  });
});
