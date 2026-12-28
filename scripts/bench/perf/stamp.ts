/**
 * How the speed bench knows a run's copy of the kept hub is still a copy
 * of it: a stamp that says what the kept hub is, kept on the copy.
 */
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import { dayNow } from './ready.ts';

/**
 * What the kept hub is, as one line: what it was built from, the
 * day its people were last readied, the migrations it ran, and where each follower of the feed stands at its
 * version. A start of the hub on it, a model built again, or a new fill
 * moves it.
 */
export async function stampOf(server: string, kept: string, key: string): Promise<string> {
  const db = connectPostgres(Object.assign(new URL(server), { pathname: `/${kept}` }).toString(), silentLogger, { max: 1 });
  try {
    const [row] = await db.query<{ s: string }>("select (select count(*) from schema_migrations) || ':' || coalesce((select string_agg(name || '@' || version || '@' || position, ',' order by name) from feed_bookmarks), '') as s");
    return `${key}:${dayNow()}:${row!.s}`;
  } finally {
    await db.close();
  }
}

/**
 * The stamp the run's copy carries while no hub has written to it: a
 * comment on the database itself, so it goes when the copy does, whichever
 * kept hub or checkout replaces it.
 */
export async function copyStamp(server: string, copy: string): Promise<string | null> {
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  try {
    return (await admin.query<{ s: string | null }>("select shobj_description(oid, 'pg_database') as s from pg_database where datname = $1", [copy]))[0]?.s ?? null;
  } finally {
    await admin.close();
  }
}

/** Stamps the run's copy, or takes its stamp away. */
export async function setCopyStamp(server: string, copy: string, stamp: string | null): Promise<void> {
  const admin = connectPostgres(server, silentLogger, { max: 1 });
  try {
    await admin.exec(`comment on database ${copy} is ${stamp === null ? 'null' : `'${stamp.replaceAll("'", "''")}'`}`);
  } finally {
    await admin.close();
  }
}
