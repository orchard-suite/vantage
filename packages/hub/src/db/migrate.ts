/**
 * Numbered SQL migrations from packages/hub/migrations, applied in order
 * and recorded in schema_migrations. Idempotent: a second run applies
 * nothing and says so.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.ts';
import type { Logger } from '../log.ts';

export const MIGRATIONS_DIR = join(import.meta.dir, '..', '..', 'migrations');

export interface Migration {
  readonly name: string;
  readonly sql: string;
}

export function readMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

export async function migrate(db: Db, log: Logger, dir: string = MIGRATIONS_DIR): Promise<{ applied: string[]; skipped: number }> {
  log.info('migrate.start', { dir });
  await settling(log, 'schema_migrations', () =>
    db.transaction(async (tx) => {
      await steady(tx);
      await tx.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
    }),
  );
  const applied: string[] = [];
  let skipped = 0;
  for (const m of readMigrations(dir)) {
    const ran = await settling(log, m.name, () =>
      db.transaction(async (tx) => {
        await steady(tx);
        if ((await tx.query('select 1 as x from schema_migrations where name = $1', [m.name])).length) return false;
        const named = m.name >= NAMED_FROM;
        const before = named ? await relations(tx) : new Set<string>();
        await hold(tx, locksOf(m.sql));
        const held = named ? await strong(tx) : new Set<string>();
        await tx.exec(m.sql);
        if (named) {
          const live = [...(await strong(tx))].filter((r) => before.has(r));
          const unnamed = live.filter((r) => !held.has(r));
          if (live.length > 1 && unnamed.length) throw new Error(`${m.name} locks ${unnamed.join(', ')} without naming it on its "-- locks:" line`);
        }
        await tx.query('insert into schema_migrations (name) values ($1)', [m.name]);
        return true;
      }),
    );
    if (!ran) {
      skipped++;
      log.debug('migrate.skip', { name: m.name });
      continue;
    }
    applied.push(m.name);
    log.info('migrate.applied', { name: m.name });
  }
  log.info('migrate.end', { applied: applied.length, skipped });
  return { applied, skipped };
}

/**
 * Starts a migration's transaction: every step takes the same transaction
 * lock, so processes migrating at once (each pod's init container, a
 * release job) apply each migration exactly once, one after another. Once
 * it holds that lock a step waits for no table lock longer than
 * `LOCK_WAIT`: the hub keeps serving while it migrates, and a step queued
 * behind a reader would hold every reader after it. A step that changes
 * several tables takes them all first (`hold`).
 */
export async function steady(tx: Db): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtext('vantage.migrate'))");
  await tx.exec(`set local lock_timeout = '${LOCK_WAIT}'`);
}

const LOCK_WAIT_MS = 10_000;
const LOCK_WAIT = `${LOCK_WAIT_MS}ms`;

/**
 * A migration from this one on that locks more than one table a live hub
 * writes names every one on a `-- locks:` line, in the order a write
 * takes them, and the step fails when it locks one it did not name.
 */
const NAMED_FROM = '0296_catalog_marks.sql';

/** The tables a migration names on its `-- locks:` line, in the order it takes them. */
export function locksOf(sql: string): string[] {
  const line = /^-- locks: (.+)$/m.exec(sql);
  const names = (line?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const n of names) if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error(`a migration's "-- locks:" line names "${n}", which is not a table`);
  return names;
}

/**
 * Takes every lock a migration names before it changes anything, so it
 * never waits on one table while it holds another. Each try waits on each
 * table so briefly that the whole try ends well inside the database's
 * deadlock check: a live write that queued behind a lock the try holds is
 * never the one the database gives up, the migration is. A try that
 * cannot have them all lets every one go and starts again; after
 * `LOCK_WAIT` the step is the caller's to run again.
 */
async function hold(tx: Db, tables: readonly string[]): Promise<void> {
  if (!tables.length) return;
  const [check] = await tx.query<{ ms: number }>("select (extract(epoch from current_setting('deadlock_timeout')::interval) * 1000)::float8 as ms");
  const each = Math.max(1, Math.floor(check!.ms / (2 * tables.length)));
  const until = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    await tx.exec('savepoint migrate_locks');
    try {
      await tx.exec(`set local lock_timeout = '${each}ms'`);
      await tx.exec(`lock table ${tables.join(', ')} in access exclusive mode`);
      await tx.exec('release savepoint migrate_locks');
      await tx.exec(`set local lock_timeout = '${LOCK_WAIT}'`);
      return;
    } catch (err) {
      if (!contended(err) || Date.now() > until) throw err;
      await tx.exec('rollback to savepoint migrate_locks');
      await new Promise((r) => setTimeout(r, 5 + Math.random() * 45));
    }
  }
}

/** The tables and views the hub can see. */
async function relations(tx: Db): Promise<Set<string>> {
  const rows = await tx.query<{ name: string }>("select relname as name from pg_class where relkind in ('r', 'p', 'v', 'm') and pg_table_is_visible(oid)");
  return new Set(rows.map((r) => r.name));
}

/** The tables and views this transaction holds in a mode a live write waits on. */
async function strong(tx: Db): Promise<Set<string>> {
  const rows = await tx.query<{ name: string }>(
    `select distinct c.relname as name from pg_locks l join pg_class c on c.oid = l.relation
      where l.pid = pg_backend_pid() and l.granted and c.relkind in ('r', 'p', 'v', 'm') and pg_table_is_visible(c.oid)
        and l.mode in ('ShareLock', 'ShareRowExclusiveLock', 'ExclusiveLock', 'AccessExclusiveLock')`,
  );
  return new Set(rows.map((r) => r.name));
}
const TRIES = 20;

/**
 * Runs one step of a migration again, after a pause that grows, when the
 * database gave it up to the hub at work: it lost a deadlock, waited too
 * long for a lock, or could not be serialized. Any other failure, and the
 * last try's, is the caller's.
 */
export async function settling<T>(log: Logger, step: string, fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= TRIES || !contended(err)) throw err;
      const ms = Math.min(30_000, 250 * 2 ** (attempt - 1)) * (0.5 + Math.random() / 2);
      log.warn('migrate.retry', { step, attempt, code: (err as { code?: string }).code ?? null, waitMs: Math.round(ms), error: (err as Error).message });
      await new Promise((r) => setTimeout(r, ms));
    }
  }
}

/** A deadlock lost, a lock not had in time, or a serialization failure: the same step may pass on another try. */
export function contended(err: unknown): boolean {
  const { code } = err as { code?: string };
  return code === '40P01' || code === '55P03' || code === '40001';
}
