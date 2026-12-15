/**
 * The ledger's store on a real Postgres (VAN-3107). PGlite binds a list of
 * dates as an array; the `postgres` driver names it by its first element,
 * so only a real server shows whether the store's arrays bind.
 */
import { describe, expect, test } from 'bun:test';
import { connectPostgres } from '../db/postgres.ts';
import { migrate } from '../db/migrate.ts';
import { silentLogger } from '../log.ts';
import { Ledger, SLOW_MS, bucketOf } from './ledger.ts';

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('the load ledger on postgres', () => {
  test('a flush stores its hours and its slowest calls, and a second adds into the same row', async () => {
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
    } finally {
      await db.query('delete from load_hours where name = $1', [name]);
      await db.query('delete from load_slow where name = $1', [name]);
      await db.close();
    }
  });
});
