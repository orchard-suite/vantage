import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruneKept, TestPool } from './test-pool.ts';

const pool = new TestPool();
const orgs = async (db: { query<T extends object>(text: string): Promise<T[]> }): Promise<string[]> => (await db.query<{ slug: string }>('select slug from orgs order by slug')).map((r) => r.slug);
const addOrg = (slug: string): string => `insert into orgs (id, name, slug) values (gen_random_uuid(), '${slug}', '${slug}')`;

describe('the pool of test databases', () => {
  test('the next loan holds none of the last one\'s rows, and its sequences start where a new database\'s do', async () => {
    const first = await pool.take();
    const clean = await orgs(first.db);
    const before = (await first.db.query<{ n: string }>("select nextval('item_events_position_seq')::text as n"))[0]!.n;
    await first.db.exec(addOrg('till'));
    expect(await orgs(first.db)).toEqual([...clean, 'till'].sort());
    await first.db.close();
    const second = await pool.take();
    expect(await orgs(second.db)).toEqual(clean);
    expect((await second.db.query<{ n: string }>("select nextval('item_events_position_seq')::text as n"))[0]!.n).toBe(before);
    expect(pool.waiting).toBe(0);
    await second.db.close();
    expect(pool.waiting).toBe(1);
  });

  test('a database given back refuses the test that still holds it', async () => {
    const loan = await pool.take();
    await loan.db.close();
    await expect(loan.db.query('select 1')).rejects.toThrow('given back');
    // Work that outlives its test reads while a later test waits on a rejection of its own. A refusal made already rejected fails that test, though its reader handles it.
    const read = async (): Promise<unknown> => loan.db.query('select 1');
    let late: Promise<string> | undefined;
    const own = new Promise((_, reject) =>
      setImmediate(() => {
        late = read().then(String, (e: Error) => e.message);
        setImmediate(() => reject(new Error('its own')));
      }),
    );
    await expect(own).rejects.toThrow('its own');
    expect(await late).toContain('given back');
  });

  test('a world is built once and put back for each loan that names it, whatever the loan before wrote', async () => {
    const built = await pool.take('shop');
    expect(built.kept).toBeUndefined();
    await built.db.exec(addOrg('shop'));
    const seeded = await orgs(built.db);
    await built.keep({ till: 3 });
    await built.db.exec(`${addOrg('stray')}; delete from orgs where slug = 'shop'`);
    await built.db.close();

    const other = await pool.take();
    expect(await orgs(other.db)).not.toContain('shop');
    await other.db.close();

    const again = await pool.take('shop');
    expect(again.kept).toEqual({ till: 3 });
    expect(await orgs(again.db)).toEqual(seeded);
    await again.db.close();
  });

  test('a test that changes the schema, even a function in place, loses the database: the next loan is a new one', async () => {
    const loan = await pool.take();
    await loan.db.exec("create or replace function hub_today() returns text language sql stable as $$ select '1999-01-01'::text $$");
    await loan.db.close();
    expect(pool.waiting).toBe(1);
    const next = await pool.take();
    expect(pool.waiting).toBe(0);
    expect((await next.db.query<{ d: string }>('select hub_today() as d'))[0]!.d).not.toBe('1999-01-01');
    await next.db.close();
  });
});

describe('the kept templates', () => {
  test('a template no process read for a day is deleted, and one read since stays', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kept-'));
    try {
      const day = 24 * 60 * 60 * 1000;
      const now = Date.now();
      const old = join(dir, 'old.tar');
      const fresh = join(dir, 'fresh.tar');
      const half = join(dir, 'old.tar.1.part');
      for (const f of [old, fresh, half]) writeFileSync(f, 'x');
      utimesSync(old, new Date(now - 2 * day), new Date(now - 2 * day));
      utimesSync(half, new Date(now - 2 * day), new Date(now - 2 * day));
      utimesSync(fresh, new Date(now - day / 2), new Date(now - day / 2));
      pruneKept(dir, now);
      expect(existsSync(old)).toBe(false);
      expect(existsSync(half)).toBe(false);
      expect(existsSync(fresh)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
