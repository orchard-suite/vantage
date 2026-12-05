import { expect, test } from 'bun:test';
import { Loader, writtenTables } from './loader.ts';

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
