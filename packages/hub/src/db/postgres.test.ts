import { describe, expect, test } from 'bun:test';
import { connectPostgres } from './postgres.ts';
import { silentLogger } from '../log.ts';
import { migrate, readMigrations } from './migrate.ts';
import type { Db } from './db.ts';

const url = process.env['VANTAGE_TEST_DATABASE_URL'];

describe.if(Boolean(url))('postgres driver', () => {
  test('json text parameters land as objects, not double-encoded strings', async () => {
    const db = connectPostgres(url!, silentLogger);
    await db.exec('create temporary table if not exists t_json (payload jsonb)');
    await db.query('insert into t_json (payload) values ($1)', [JSON.stringify({ a: 1 })]);
    const rows = await db.query<{ payload: { a: number } }>('select payload from t_json');
    expect(rows[0]!.payload.a).toBe(1);
    const got: string[] = [];
    const un = await db.listen('t_json_chan', (p) => got.push(p));
    await db.notify('t_json_chan', 'x');
    await new Promise((r) => setTimeout(r, 100));
    expect(got).toEqual(['x']);
    await un();
    await db.close();
  });

  test('no session compiles a query, however the planner prices it', async () => {
    const db = connectPostgres(url!, silentLogger);
    expect((await db.query<{ jit: string }>('show jit'))[0]!.jit).toBe('off');
    await db.transaction(async (tx) => {
      expect((await tx.query<{ jit: string }>('show jit'))[0]!.jit).toBe('off');
    });
    await db.close();
  });

  test('arrays of dates and big integers bind as the arrays the query casts them to', async () => {
    const db = connectPostgres(url!, silentLogger);
    const at = new Date('2026-01-02T03:04:05.000Z');
    const rows = await db.query<{ at: Date | null; n: string }>('select * from unnest($1::timestamptz[], $2::bigint[]) as t(at, n)', [[at, null], [9007199254740993n, 2n]]);
    expect(rows.map((r) => [r.at?.toISOString() ?? null, String(r.n)])).toEqual([
      [at.toISOString(), '9007199254740993'],
      [null, '2'],
    ]);
    await db.close();
  });

  test('a time read as text binds back to the same microsecond', async () => {
    const db = connectPostgres(url!, silentLogger);
    const [row] = await db.query<{ at: string }>(`select '2026-01-02 03:04:05.123456+00'::timestamptz::text as at`);
    const back = await db.query<{ same: boolean; at: string }>('select $1::timestamptz = $2::timestamptz as same, $1::timestamptz::text as at', [row!.at, '2026-01-02 03:04:05.123456+00']);
    expect(back[0]).toEqual({ same: true, at: row!.at });
    const day = await db.query<{ d: string }>('select $1::date::text as d', ['2026-01-02']);
    expect(day[0]!.d).toBe('2026-01-02');
    await db.close();
  });

  test('a notify inside a transaction arrives once the transaction commits', async () => {
    const db = connectPostgres(url!, silentLogger);
    const got: string[] = [];
    const un = await db.listen('t_tx_chan', (p) => got.push(p));
    await db.transaction(async (tx) => {
      await tx.notify('t_tx_chan', 'committed');
      await tx.notify('t_tx_chan', 'committed');
      await tx.notify('t_tx_chan', 'second');
      await new Promise((r) => setTimeout(r, 100));
      // A listener told now would look for rows this transaction has not committed.
      expect(got).toEqual([]);
    });
    await new Promise((r) => setTimeout(r, 100));
    // Each notice goes once, after the outermost commit.
    expect(got).toEqual(['committed', 'second']);
    await db
      .transaction(async (tx) => {
        await tx.notify('t_tx_chan', 'rolled back');
        throw new Error('roll back');
      })
      .catch(() => undefined);
    await new Promise((r) => setTimeout(r, 100));
    expect(got).toEqual(['committed', 'second']);
    await un();
    await db.close();
  });

  test('a full pool times the wait for a connection, and a transaction holding the last one never waits on itself', async () => {
    const waits: number[] = [];
    const db = connectPostgres(url!, silentLogger, { max: 1, onWait: (ms) => waits.push(ms) });
    const inside = db.transaction(async (tx) => {
      await tx.query('select pg_sleep(0.05)');
      return (await tx.query<{ n: number }>('select 1 as n'))[0]!.n;
    });
    const after = db.query<{ n: number }>('select 2 as n');
    expect([await inside, (await after)[0]!.n]).toEqual([1, 2]);
    expect(waits.length).toBe(1);
    await db.close();
  });

  test('a password source signs in every connection, the listener included', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const role = `vantage_token_${Date.now().toString(36)}`;
    await admin.exec(`create role ${role} login password 'first-token'`);
    const target = new URL(url!);
    target.username = role;
    target.password = '';
    let asked = 0;
    const db = connectPostgres(target.toString(), silentLogger, { max: 2, password: async () => (asked++, 'first-token') });
    try {
      const rows = await db.query<{ who: string }>('select current_user as who');
      expect(rows[0]!.who).toBe(role);
      const got: string[] = [];
      const un = await db.listen('t_token_chan', (p) => got.push(p));
      await db.notify('t_token_chan', 'x');
      await new Promise((r) => setTimeout(r, 100));
      expect(got).toEqual(['x']);
      // The pool's connection and the listener's own connection each asked.
      expect(asked).toBeGreaterThanOrEqual(2);
      await un();
      const wrong = connectPostgres(target.toString(), silentLogger, { max: 1, password: async () => 'expired-token' });
      await expect(wrong.query('select 1')).rejects.toThrow();
      await wrong.close();
    } finally {
      await db.close();
      await admin.exec(`drop role ${role}`);
      await admin.close();
    }
  });

  test('two processes migrating one fresh database apply each migration exactly once', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const name = `vantage_migrate_${Date.now().toString(36)}`;
    await admin.exec(`create database ${name}`);
    const target = new URL(url!);
    target.pathname = `/${name}`;
    const a = connectPostgres(target.toString(), silentLogger);
    const b = connectPostgres(target.toString(), silentLogger);
    try {
      const [ra, rb] = await Promise.all([migrate(a, silentLogger), migrate(b, silentLogger)]);
      const all = readMigrations().map((m) => m.name);
      expect([...ra.applied, ...rb.applied].sort()).toEqual(all);
      expect(ra.skipped + rb.skipped).toBe(all.length);
    } finally {
      await a.close();
      await b.close();
      await admin.exec(`drop database ${name}`);
      await admin.close();
    }
  });
});


/** Ends every other session running `marker` once it has started. */
async function killWhenRunning(admin: Db, marker: string): Promise<void> {
  for (let i = 0; i < 50; i++) {
    const rows = await admin.query<{ n: number }>("select count(pg_terminate_backend(pid))::int as n from pg_stat_activity where query like $1 and pid <> pg_backend_pid()", [`%${marker}%`]);
    if (rows[0]!.n > 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`no session ran ${marker}`);
}

describe.if(Boolean(url))('a session ended under a query', () => {
  test('a read is sent again, a write is not, and a transaction runs again whole', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const db = connectPostgres(url!, silentLogger);
    const table = `t_drop_${Date.now().toString(36)}`;
    await admin.exec(`create table ${table} (n int)`);
    try {
      const [read] = await Promise.all([db.query<{ x: number }>('select 1 as x from pg_sleep(0.5) /* read-marker */'), killWhenRunning(admin, 'read-marker')]);
      expect(read).toEqual([{ x: 1 }]);

      const write = db.query(`insert into ${table} select 1 from pg_sleep(0.5) /* write-marker */`);
      await killWhenRunning(admin, 'write-marker');
      // The driver reports a query in flight on a dead connection as `write CONNECTION_CLOSED`.
      expect(await write.then(() => 'ran', (e: { code?: string }) => e.code)).toBe('CONNECTION_CLOSED');

      let runs = 0;
      const tx = db.transaction(async (t) => {
        runs++;
        await t.query(`insert into ${table} values (2)`);
        await t.query('select pg_sleep(0.5) /* tx-marker */');
      });
      await Promise.all([tx, killWhenRunning(admin, 'tx-marker')]);
      expect(runs).toBe(2);
      expect(await admin.query(`select n from ${table} order by n`)).toEqual([{ n: 2 }]);
    } finally {
      await admin.exec(`drop table ${table}`);
      await db.close();
      await admin.close();
    }
  }, 20_000);
});
