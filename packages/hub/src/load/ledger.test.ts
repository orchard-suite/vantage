/** The ledger's arithmetic, and that two flushes of one hour add up in one row (VAN-3107). */
import { describe, expect, test } from 'bun:test';
import { BOUNDS, HOUR_MS, Ledger, PENDING_MAX, addInto, bucketOf, quantile, type Sum } from './ledger.ts';
import type { Db } from '../db/db.ts';
import { createLogger, type LogFields } from '../log.ts';
import { newWork, timed, within } from './work.ts';
import { bare } from '../testing.ts';
import { check, judge, normalOf } from './checks.ts';
import { said } from './signals.ts';
import { loadFlame } from './flame.ts';
import { BACKGROUND } from './load.ts';
import { loadView } from './view.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { createWorker } from '../worker/loop.ts';
import { ownKey } from './db-own.ts';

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

  test('past a second a quantile reads the finer steps, counts each timing once, and reads coarse where a row lacks them', () => {
    const sum = (): Sum => ({ calls: 0, ms: 0, rows: 0, bytes: 0, errors: 0, extra: 0, peak: 0, buckets: [] });
    const fine = sum();
    for (const t of [...Array(90).fill(3), ...Array(9).fill(11_000), 26_000]) addInto(fine, { time: t, peak: t });
    expect(quantile(fine.buckets, 0.5, fine.peak)).toBe(5);
    expect(quantile(fine.buckets, 0.95, fine.peak)).toBe(12_500);
    expect(quantile(fine.buckets, 0.999, fine.peak)).toBe(26_000);
    // A process from before the finer steps adds its timings coarse: that bucket no longer adds up in fine ones, so it reads coarse.
    const mixed = sum();
    addInto(mixed, fine);
    mixed.buckets[bucketOf(11_000)]! += 1;
    mixed.peak = 40_000;
    expect(quantile(mixed.buckets, 0.95, mixed.peak)).toBe(30_000);
  });
});

describe('how a number stands', () => {
  test('a time is over only past its budget, any other number at it; a number is outside its normal only past its four weeks by a clear margin, and under a week of days judges nothing', () => {
    // A time is counted to the top of its bucket, so a route whose slow answers fall in the bucket that ends at its budget is inside it.
    expect(judge(1_000, 'ms', 1_000, undefined)).toBe('ok');
    expect(judge(2_500, 'ms', 1_000, undefined)).toBe('over');
    expect(judge(50, 'count', 50, undefined)).toBe('over');
    const days = [300, 320, 340, 360, 380, 400, 420, 440, 460, 500];
    const normal = normalOf(days);
    expect(normal).toEqual([320, 460]);
    expect(judge(590, 'ms', 1_000, normal)).toBe('ok');
    expect(judge(740, 'ms', 1_000, normal)).toBe('off');
    expect(normalOf([300, null, 320, 340, 360, 380, 400])).toBeUndefined();
  });

  test('one bad number reddens its check and never its other numbers, and a slow number with too few calls is not judged rather than fine, unless it is about a thing too small to matter', () => {
    const calls = (have: number, of: number) => ({ have, of, noun: ['call', 'calls'] as const });
    const tool = (n: number, p99: number, failed: number) =>
      check('tools', 'vantage_outline', {}, [
        { label: 'p99', unit: 'ms', value: p99, budget: 1_000, needs: calls(n, 20) },
        { label: 'Failed', unit: 'percent', value: failed, budget: 0.05, needs: calls(n, 50) },
      ], said);
    const failing = tool(69, 165, 0.058);
    expect([failing.state, ...failing.measures.map((m) => m.state)]).toEqual(['over', 'ok', 'over']);
    const rare = tool(2, 5_100, 0);
    expect([rare.state, rare.advice]).toEqual(['few', undefined]);
    // Enough calls to judge its leading number is enough to stand by it.
    expect(tool(22, 165, 0).state).toBe('ok');
    const table = (rows: number) => check('database', 'table: orders', {}, [{ label: 'Dead rows', unit: 'percent', value: 0.6, budget: 0.5, matters: { have: rows, of: 1_000, noun: ['row', 'rows'] } }], said).state;
    expect([table(12), table(1_000)]).toEqual(['ok', 'over']);
  });
});

describe('work and its parts', () => {
  test('a part inside another counts only to the outer one, and time outside any work goes to the background', async () => {
    const work = newWork('test', 'people', 'person:u', 'people');
    const outside: number[] = [];
    await within(work, () => timed('render', () => timed('db', async () => 1)));
    expect(work.parts.render.calls).toBe(1);
    expect(work.parts.db.calls).toBe(0);
    await timed('db', async () => 1, (_p, ms) => outside.push(ms));
    expect(outside.length).toBe(1);
  });
});

describe("the database's own time", () => {
  test("a statement keys the same as the hub sends it and as the database counts it, or its own time goes uncounted", () => {
    const pairs = [
      ['select 1 as x from schema_migrations where name = $1', 'select $2 as x from schema_migrations where name = $1'],
      ["select pg_advisory_xact_lock(hashtext('vantage.migrate'))", 'select pg_advisory_xact_lock(hashtext($1))'],
      ['insert into item_links (item_id, rel, target, share) values ($n, ...)', 'insert into item_links (item_id, rel, target, share) values ($1, $2, $3, $4)'],
      ['select 1 as x from item_rows\n  where active_at is null and done = true limit 1', 'select $1 as x from item_rows where active_at is null and done = $2 limit $3'],
    ];
    for (const [hub, database] of pairs) expect(ownKey(hub!)).toBe(ownKey(database!));
    expect(ownKey('select a from t limit 1')).not.toBe(ownKey('select b from t limit $1'));
  });
});

describe('the ledger', () => {
  test('two flushes in one hour add their counts and their buckets into one row', async () => {
    const { ctx } = await bare();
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
  });
});

describe('work on the hub\'s own clock', () => {
  test('a worker\'s pass is counted under its loop\'s name down to the statement, never under no name', async () => {
    const { ctx } = await bare();
    // The test's own statements run as a loop too, so only the hub's could land under no name.
    const asked = <T extends object>(sql: string): Promise<T[]> => ctx.load.loop('test', () => ctx.db.query<T>(sql));
    // The pass may cross the top of an hour, so its hour and the next are both read.
    const hour = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS).toISOString();
    await ctx.load.ledger.flush();
    await asked('delete from load_hours');
    await createWorker(ctx).tick();
    await ctx.load.ledger.flush();
    const stacks = (await asked<{ name: string }>("select name from load_hours where kind = 'stack'")).map((r) => r.name.split('\t'));
    expect(stacks.filter(([, work]) => work === BACKGROUND)).toEqual([]);
    const flame = await loadFlame(ctx, await loadView(ctx, DEFAULT_ORG, 24), 'db', hour, 2);
    const claim = flame.areas.find((a) => a.area === 'loops')?.works.find((w) => w.name === 'loop:claim');
    expect(claim?.lines.some((l) => l.what.includes('jobs'))).toBe(true);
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
