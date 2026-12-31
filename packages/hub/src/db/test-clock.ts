/**
 * A test database at another moment than the machine's: what the guide's
 * pictures are taken on, so that they look the same on any day. The server
 * is one for the whole machine and keeps the true time, so the time is
 * moved inside the one database: a `now()` and a `clock_timestamp()` of its
 * own stand in front of the server's, for the hub's statements, its
 * triggers, and the value a new row gets by itself.
 */
import type { Clock } from '../../../film/src/clock.ts';
import type { Db } from './db.ts';

/** Names the clock a process and its test databases stand on, as JSON. */
export const CLOCK = 'VANTAGE_CLOCK';

export const ownClock = (): Clock | undefined => (process.env[CLOCK] ? (JSON.parse(process.env[CLOCK]) as Clock) : undefined);

/** Puts the database on this clock. */
export const setClock = (db: Db, c: Clock): Promise<void> =>
  db.exec((['now', 'clock_timestamp'] as const).map((f) => `create or replace function moved.${f}() returns timestamptz language sql ${f === 'now' ? 'stable' : 'volatile'} as $f$ select to_timestamp(${c.at / 1000}) + (pg_catalog.${f}() - to_timestamp(${c.from / 1000})) / ${c.slow} $f$`).join('; '));

/** Gives the database this connection is on a clock of its own, for every connection made after it. */
export async function moveClock(db: Db, c: Clock): Promise<void> {
  await db.exec('create schema moved');
  await setClock(db, c);
  await db.exec(`do $$ declare d record; begin
    execute format('alter database %I set search_path = public, moved, pg_catalog', current_database());
    for d in select c.oid::regclass as tab, a.attname as col, pg_get_expr(f.adbin, f.adrelid) as expr
      from pg_attrdef f join pg_class c on c.oid = f.adrelid join pg_attribute a on a.attrelid = f.adrelid and a.attnum = f.adnum
      where c.relnamespace = 'public'::regnamespace and a.attgenerated = '' and pg_get_expr(f.adbin, f.adrelid) ~ '\\m(now|clock_timestamp)\\(\\)'
    loop
      execute format('alter table only %s alter column %I set default %s', d.tab, d.col, regexp_replace(d.expr, '(pg_catalog\\.)?\\m(now|clock_timestamp)\\(\\)', 'moved.\\2()', 'g'));
    end loop;
  end $$`);
}

/** The database read on its own clock: `current_date` is a word of the language, which no function can stand in front of. */
export function onOwnClock(db: Db): Db {
  const text = (sql: string): string => sql.replace(/\bcurrent_date\b/gi, 'now()::date');
  return { ...db, query: (sql, params) => db.query(text(sql), params), exec: (sql) => db.exec(text(sql)), transaction: (fn) => db.transaction((tx) => fn(onOwnClock(tx))) };
}
