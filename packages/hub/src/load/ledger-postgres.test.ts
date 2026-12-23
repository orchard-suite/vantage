/**
 * The ledger's store on a real Postgres (VAN-3107). PGlite binds a list of
 * dates as an array; the `postgres` driver names it by its first element,
 * so only a real server shows whether the store's arrays bind.
 */
import { describe, expect, test } from 'bun:test';
import { connectPostgres } from '../db/postgres.ts';
import { migrate } from '../db/migrate.ts';
import { silentLogger } from '../log.ts';
import { loadFlame } from './flame.ts';
import { HOUR_MS, Ledger, SLOW_MS, bucketOf } from './ledger.ts';
import { readHistory } from './view-days.ts';

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('the load ledger on postgres', () => {
  test('a flush stores its hours, its days, its stacks, and its slowest calls, and a second adds into the same row', async () => {
    const db = connectPostgres(url!, silentLogger, { max: 2 });
    await migrate(db, silentLogger);
    const name = `GET /proof-${Date.now().toString(36)}`;
    const ledger = new Ledger(db, silentLogger);
    try {
      ledger.note('route', name, { calls: 1, ms: 3, time: 3, peak: 3 });
      ledger.slow({ at: new Date(), kind: 'route', name, caller: 'person:u', ms: SLOW_MS + 1, status: 200, parts: { db: 5 }, statements: [{ sql: 'select 1 where $1', calls: 2, ms: 5 }] });
      ledger.slow({ at: new Date(), kind: 'job', name, caller: 'jobs', ms: SLOW_MS + 2, parts: {} });
      await ledger.flush();
      ledger.note('route', name, { calls: 1, ms: 700, time: 700, peak: 700, errors: 1 });
      await ledger.flush();
      expect(ledger.flushes).toBe(2);
      const rows = await db.query<{ calls: number; errors: number; peak: number; buckets: string[] }>('select calls::int, errors::int, peak::float8 as peak, buckets from load_hours where kind = $1 and name = $2', ['route', name]);
      expect(rows.length).toBe(1);
      expect(rows[0]!.calls).toBe(2);
      expect(rows[0]!.errors).toBe(1);
      expect(Number(rows[0]!.peak)).toBe(700);
      const b = rows[0]!.buckets.map(Number);
      expect(b[bucketOf(3)]).toBe(1);
      expect(b[bucketOf(700)]).toBe(1);
      const slow = await db.query<{ status: number | null; parts: Record<string, number>; statements: unknown[] }>('select status, parts, statements from load_slow where name = $1 order by ms', [name]);
      expect(slow.map((s) => s.status)).toEqual([200, null]);
      expect(slow[0]!.parts).toEqual({ db: 5 });
      expect(slow.map((s) => s.statements)).toEqual([[{ sql: 'select 1 where $1', calls: 2, ms: 5 }], []]);
      // The day beside the hour, and a stack down to its statement, bind and read back.
      const id = ledger.statement('select 2 where $1');
      ledger.note('stack', `people\t${name}\tdb\t${id}`, { calls: 4, ms: 8, rows: 4 });
      await ledger.flush();
      const today = new Date().toISOString().slice(0, 10);
      const days = await db.query<{ calls: number }>('select calls::int from load_days where day = $1::date and kind = $2 and name = $3', [today, 'route', name]);
      expect(days.map((d) => d.calls)).toEqual([2]);
      const flame = await loadFlame({ dbRead: db }, { checks: [] }, 'db', new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS).toISOString());
      expect(flame.areas.flatMap((a) => a.works).find((w) => w.name === name)?.lines[0]?.what).toBe('select 2 where $1');
      const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
      expect((await readHistory(db, tomorrow)).series('route', name, (d) => d.calls).at(-1)).toBe(2);
    } finally {
      await db.query('delete from load_hours where name = $1 or name like $2', [name, `%\t${name}\t%`]);
      await db.query('delete from load_days where name = $1', [name]);
      await db.query('delete from load_statements where sql = $1', ['select 2 where $1']);
      await db.query('delete from load_slow where name = $1', [name]);
      await db.close();
    }
  });
});
