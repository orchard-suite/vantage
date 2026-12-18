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
        await tx.exec(m.sql);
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
 * behind a reader would hold every reader after it.
 */
export async function steady(tx: Db): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtext('vantage.migrate'))");
  await tx.exec(`set local lock_timeout = '${LOCK_WAIT}'`);
}

const LOCK_WAIT = '10s';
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
