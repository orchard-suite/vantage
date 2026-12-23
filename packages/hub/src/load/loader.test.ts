import { expect, test } from 'bun:test';
import { Loader, once, writtenTables } from './loader.ts';
import type { Db } from '../db/db.ts';
import { measuredDb } from './measure.ts';
import { Load } from './load.ts';
import { newWork, within } from './work.ts';
import { createLogger } from '../log.ts';

test('an ask is read once, and asks by id in one turn are one read', async () => {
  const loader = new Loader();
  let reads = 0;
  const read = async () => ++reads;
  expect(await loader.once('a', ['users'], read)).toBe(1);
  expect(await loader.once('a', ['users'], read)).toBe(1);
  const batches: string[][] = [];
  const many = async (ids: readonly string[]) => (batches.push([...ids]), new Map(ids.map((id) => [id, id.toUpperCase()])));
  expect(await Promise.all([loader.byId('k', 'x', ['item_kinds'], many), loader.byId('k', 'y', ['item_kinds'], many)])).toEqual(['X', 'Y']);
  expect(await loader.byId('k', 'x', ['item_kinds'], many)).toBe('X');
  expect(batches).toEqual([['x', 'y']]);
});

test('a write forgets only the asks that read its table; one that names none forgets all', async () => {
  const loader = new Loader();
  let reads = 0;
  const read = async () => ++reads;
  await loader.once('users', ['users'], read);
  await loader.once('kinds', ['item_kinds'], read);
  loader.forget(writtenTables('insert into forecasts (org_id) values ($1) on conflict (org_id) do update set body = $2'));
  expect(await loader.once('users', ['users'], read)).toBe(1);
  loader.forget(writtenTables('with x as (select 1) update users set name = $1'));
  expect(await loader.once('users', ['users'], read)).toBe(3);
  expect(await loader.once('kinds', ['item_kinds'], read)).toBe(2);
  expect(writtenTables('alter table users add column x int')).toBeUndefined();
  loader.forget(undefined);
  expect(await loader.once('kinds', ['item_kinds'], read)).toBe(4);
});

test('a transaction that rolls back forgets what it read after its writes; one that commits keeps it', async () => {
  const fake: Db = {
    query: async <T extends object>() => [] as T[],
    exec: async () => {},
    transaction: (fn) => fn(fake),
    listen: async () => async () => {},
    notify: async () => {},
    tell: () => {},
    close: async () => {},
  };
  const db = measuredDb(fake, new Load(fake, createLogger('error', { write: () => {} })));
  const work = newWork('request', 'people', 'test', 'people');
  work.loader = new Loader();
  let reads = 0;
  const read = async () => ++reads;
  await within(work, async () => {
    await db.transaction(async (tx) => {
      await tx.query('update users set name = $1');
      await once('users', ['users'], read);
    });
    expect(await once('users', ['users'], read)).toBe(1);
    await db
      .transaction(async (tx) => {
        await tx.query('update users set name = $1');
        await once('users', ['users'], read);
        throw new Error('rolled back');
      })
      .catch(() => {});
    expect(await once('users', ['users'], read)).toBe(3);
  });
});
