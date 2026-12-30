import { describe, expect, test } from 'bun:test';
import { Socket } from 'node:net';
import { connectPostgres, stopAfter } from './postgres.ts';
import { dropped, givenUp, PoolWait } from './lanes.ts';
import { silentLogger } from '../log.ts';
import { migrate, readMigrations } from './migrate.ts';
import { blankDatabase } from './test-server.ts';
import type { Db } from './db.ts';
import type { AppContext } from '../context.ts';
import { linksFor } from '../text/links.ts';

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
      // A query in flight on a dead connection fails as dropped, whether the driver names the lost socket or the server's own end.
      expect(await write.then(() => 'ran', (e: unknown) => (dropped(e) ? 'dropped' : e))).toBe('dropped');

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

describe.if(Boolean(url))('one unit of work on the pool', () => {
  test('fifty statements side by side never hold more than two connections', async () => {
    const unit = {};
    const db = connectPostgres(url!, silentLogger, { max: 10, unit: () => unit });
    try {
      // Each answers how many sessions run it at that moment: a unit spread over the pool would read up to ten.
      const probe = "select pg_sleep(0.005), (select count(*)::int from pg_stat_activity where state = 'active' and query like '%lanes-probe%' and pid <> pg_backend_pid()) + 1 as n /* lanes-probe */";
      const rows = await Promise.all(Array.from({ length: 50 }, () => db.query<{ n: number }>(probe)));
      expect(Math.max(...rows.map((r) => r[0]!.n))).toBeLessThanOrEqual(2);
    } finally {
      await db.close();
    }
  });

  test('ten statements of ten kinds asked in one turn go to the database in one write', async () => {
    const unit = {};
    const db = connectPostgres(url!, silentLogger, { max: 10, unit: () => unit });
    const kinds = Array.from({ length: 10 }, (_, i) => `select pg_backend_pid() as pid, $1::int + ${i} as n`);
    const ask = () => Promise.all(kinds.map((k, i) => db.query<{ pid: number; n: number }>(k, [i])));
    const write = Socket.prototype.write;
    let writes = 0;
    try {
      // The first time a connection meets a statement it asks the server what its parameters are, a trip of its own.
      await ask();
      Socket.prototype.write = function (this: Socket, ...args: Parameters<Socket['write']>) {
        writes++;
        return write.apply(this, args);
      } as Socket['write'];
      const rows = await ask();
      Socket.prototype.write = write;
      expect(rows.map((r) => r[0]!.n)).toEqual(kinds.map((_, i) => 2 * i));
      expect(new Set(rows.map((r) => r[0]!.pid)).size).toBe(1);
      expect(writes).toBe(1);
    } finally {
      Socket.prototype.write = write;
      await db.close();
    }
  });

  test('a statement waiting on its own transaction lock never holds that transaction up, and a connection that dies fails every statement on it', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const unit = {};
    const db = connectPostgres(url!, silentLogger, { max: 4, unit: () => unit });
    const table = `t_lanes_${Date.now().toString(36)}`;
    await admin.exec(`create table ${table} (id int primary key, n int)`);
    await admin.query(`insert into ${table} values (1, 0)`);
    try {
      // The plain update waits on the row the transaction holds, while the transaction's callback asks past it.
      let locked!: () => void;
      const held = new Promise<void>((r) => (locked = r));
      const tx = db.transaction(async (t) => {
        await t.query(`update ${table} set n = n + 1 where id = 1`);
        locked();
        await new Promise((r) => setTimeout(r, 50));
        return (await db.query<{ x: number }>('select 7 as x'))[0]!.x;
      });
      await held;
      const plain = db.query(`update ${table} set n = n + 10 where id = 1`);
      const busy = db.query('select pg_sleep(0.2)');
      expect(await tx).toBe(7);
      await Promise.all([plain, busy]);
      expect(await admin.query(`select n from ${table}`)).toEqual([{ n: 11 }]);

      // A write in flight and the writes queued behind it each fail; none waits forever.
      const sent = Array.from({ length: 5 }, (_, i) => db.query(`insert into ${table} select ${10 + i}, 0 from pg_sleep(0.3) /* lane-kill */`).then(() => 'ran', (e: unknown) => (dropped(e) ? 'dropped' : e)));
      await killWhenRunning(admin, 'lane-kill');
      expect((await Promise.all(sent)).every((c) => c === 'ran' || c === 'dropped')).toBe(true);
      expect(await Promise.all(sent)).toContain('dropped');
      expect((await db.query<{ x: number }>('select 1 as x'))[0]!.x).toBe(1);
    } finally {
      await admin.exec(`drop table ${table}`);
      await db.close();
      await admin.close();
    }
  }, 20_000);
});

describe.if(Boolean(url))('a limit for each kind of caller', () => {
  test('each kind of work is stopped at its own limit, in the database, and its connection is free at once', async () => {
    const admin = connectPostgres(url!, silentLogger);
    const LIMITS: Record<string, number> = { in: 200, people: 500, loops: 800, agents: 1100, jobs: 1400 };
    let kind = 'in';
    const waits: number[] = [];
    const db = connectPostgres(url!, silentLogger, { max: 5, onWait: (ms) => waits.push(ms), limits: () => ({ statementMs: LIMITS[kind]!, waitMs: 5_000 }), backstopMs: 10_000 });
    try {
      const order: string[] = [];
      const runs = Object.keys(LIMITS).map((k) => {
        kind = k;
        return db.query("select pg_sleep(5) /* limit-probe */").then(
          () => order.push(`${k} ran`),
          (e: unknown) => order.push(givenUp(e) === 'stopped' ? k : `${k} failed`),
        );
      });
      await Promise.all(runs);
      // Stopped in the order of their limits: each at its own, none at another's.
      expect(order).toEqual(['in', 'people', 'loops', 'agents', 'jobs']);
      // Stopped in the database too, and never sent again.
      expect(await admin.query("select pid from pg_stat_activity where state = 'active' and query like '%limit-probe%' and pid <> pg_backend_pid()")).toEqual([]);
      // Every connection came back: five at once wait for none.
      kind = 'jobs';
      await Promise.all(Array.from({ length: 5 }, () => db.query('select 1')));
      expect(waits).toEqual([]);
      expect((await db.query<{ statement_timeout: string }>('show statement_timeout'))[0]!.statement_timeout).toBe('10s');
    } finally {
      await db.close();
      await admin.close();
    }
  });

  test('a check-in that finds the pool full is told to try again, and its turn goes to no one', async () => {
    const db = connectPostgres(url!, silentLogger, { max: 1, limits: () => ({ statementMs: 5_000, waitMs: 100 }) });
    try {
      const holding = db.query('select pg_sleep(0.5)');
      const told = await db.query('select 1').then(() => undefined, (e: unknown) => givenUp(e));
      expect(told).toBe('busy');
      await holding;
      expect(await db.query<{ n: number }>('select 1 as n')).toEqual([{ n: 1 }]);
    } finally {
      await db.close();
    }
  });
});

test('a cancel that cannot reach the server fails its statement, never the process', async () => {
  const escaped: unknown[] = [];
  const keep = (err: unknown): void => void escaped.push(err);
  process.on('unhandledRejection', keep);
  try {
    const statement = Promise.withResolvers<never[]>();
    // The driver's own order: the cancel's connection fails first, then the statement it was for.
    const cancel = async (): Promise<void> => {
      setImmediate(() => statement.reject(new Error('CANCEL_UNANSWERED')));
      throw new Error('write CONNECT_TIMEOUT');
    };
    await expect(stopAfter(Object.assign(statement.promise, { cancel }), 1)).rejects.toThrow('CANCEL_UNANSWERED');
    expect(escaped).toEqual([]);
  } finally {
    process.off('unhandledRejection', keep);
  }
});

test('a database too busy for the links in a text fails the read that asked, never the process', async () => {
  const escaped: unknown[] = [];
  const keep = (err: unknown): void => void escaped.push(err);
  process.on('unhandledRejection', keep);
  try {
    // Both reads are refused, whichever comes first.
    for (const first of ['item_keys', 'decision_registries']) {
      const query = async (text: string): Promise<never> => {
        if (!text.includes(first)) await new Promise((r) => setImmediate(r));
        throw new PoolWait(100);
      };
      const ctx = { dbRead: { query } } as unknown as AppContext;
      await expect(linksFor(ctx, { orgId: 'o', copy: true }, ['SHOP-1'])).rejects.toBeInstanceOf(PoolWait);
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(escaped).toEqual([]);
  } finally {
    process.off('unhandledRejection', keep);
  }
});

test('a transaction whose tables a release changed under it runs again whole, however many of its statements went stale', async () => {
  const db = await blankDatabase();
  const tables = Array.from({ length: 8 }, (_, i) => `t_stale_${i}`);
  for (const t of tables) await db.exec(`create table ${t} (a int); insert into ${t} values (1)`);
  const all = () => db.transaction(async (tx) => {
    await tx.query('update t_stale_0 set a = a + $1::int', [1]);
    let seen = 0;
    for (const t of tables) seen += (await tx.query(`select * from ${t} where a >= $1`, [1])).length;
    return seen;
  });
  // Side by side, so every connection of the pool holds the statements.
  const each = () => Promise.all(Array.from({ length: 4 }, all));
  expect(await each()).toEqual([8, 8, 8, 8]);
  for (const t of tables) await db.exec(`alter table ${t} add column b int`);
  expect(await each()).toEqual([8, 8, 8, 8]);
  // The tries the database refused left nothing behind.
  expect((await db.query<{ a: number }>('select a from t_stale_0'))[0]!.a).toBe(9);
  await db.close();
});
