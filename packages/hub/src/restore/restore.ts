/**
 * Restores a hub's database from its backup, the nightly `pg_dump`, into
 * an empty database, and counts it (VAN-0001: a restore is proven and
 * counted). The rows of every table are counted as they are read from the
 * dump and counted again in the database once it has committed; the two
 * must match. The migrations then bring the restored schema to this
 * release, and the restore is recorded in the restored hub's own
 * `restores` table, matched or not, so the hub keeps every restore it has
 * been through.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { basename } from 'node:path';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import postgres from 'postgres';
import type { Db } from '../db/db.ts';
import type { PasswordSource } from '../db/postgres.ts';
import type { Logger } from '../log.ts';
import { ulid } from '../decisions/ulid.ts';
import { dumpLines, dumpParts } from './dump.ts';

export interface Mismatch {
  readonly table: string;
  readonly dump: number;
  readonly database: number;
}

export interface Loaded {
  readonly source: string;
  readonly sha256: string;
  /** Rows per table, as the dump holds them. */
  readonly counts: ReadonlyMap<string, number>;
  readonly mismatches: readonly Mismatch[];
  readonly seconds: number;
}

export interface Restore {
  readonly id: string;
  readonly at: string;
  readonly source: string;
  readonly sha256: string;
  readonly tables: number;
  readonly rows: number;
  readonly matched: boolean;
  readonly mismatches: readonly Mismatch[];
  readonly migrations: readonly string[];
  readonly seconds: number;
}

async function sha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * Loads the dump into an empty database in one transaction, then counts
 * each table it filled. Refuses a database that already holds a table, so
 * a restore never lands on a hub in use.
 */
export async function loadDump(url: string, path: string, log: Logger, password?: PasswordSource): Promise<Loaded> {
  const started = performance.now();
  const sql = postgres(url, { max: 1, infer: true, onnotice: () => undefined, ...(password ? { password } : {}) });
  try {
    const held = (await sql<{ n: number }[]>`select count(*)::int as n from information_schema.tables where table_schema = 'public'`)[0]!.n;
    if (held) throw new Error(`the database already holds ${held} tables; a restore goes into an empty database`);
    const counts = new Map<string, number>();
    log.info('restore.load.start', { source: basename(path) });
    await sql.begin(async (tx) => {
      for await (const part of dumpParts(dumpLines(path))) {
        if (part.kind === 'sql') {
          await tx.unsafe(part.text).simple();
          continue;
        }
        const into = await tx.unsafe(part.statement).writable();
        let n = 0;
        for await (const row of part.rows) {
          n++;
          if (!into.write(`${row}\n`)) await once(into, 'drain');
        }
        into.end();
        await finished(into);
        counts.set(part.table, n);
      }
    });
    // Counted after the commit, in a session of its own: what the restored hub will read.
    const mismatches: Mismatch[] = [];
    for (const [table, dump] of counts) {
      const database = (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${table}`))[0]!.n;
      if (database !== dump) mismatches.push({ table, dump, database });
    }
    const loaded = { source: basename(path), sha256: await sha256(path), counts, mismatches, seconds: (performance.now() - started) / 1000 };
    log.info('restore.load.end', { source: loaded.source, tables: counts.size, rows: total(counts), mismatches: mismatches.length, seconds: Math.round(loaded.seconds) });
    return loaded;
  } finally {
    await sql.end();
  }
}

const total = (counts: ReadonlyMap<string, number>): number => [...counts.values()].reduce((a, b) => a + b, 0);

/** Records a restore in the hub it restored, once the migrations have made its table. */
export async function recordRestore(db: Db, loaded: Loaded, migrations: readonly string[], log: Logger): Promise<Restore> {
  const id = ulid();
  const rows = total(loaded.counts);
  const matched = loaded.mismatches.length === 0;
  const at = (
    await db.query<{ at: Date }>('insert into restores (id, source, sha256, tables, rows, matched, mismatches, migrations, seconds) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning at', [
      id,
      loaded.source,
      loaded.sha256,
      loaded.counts.size,
      rows,
      matched,
      JSON.stringify(loaded.mismatches),
      migrations,
      loaded.seconds,
    ])
  )[0]!.at;
  log.info('restore.counted', { id, source: loaded.source, tables: loaded.counts.size, rows, matched, mismatches: loaded.mismatches, migrations: migrations.length });
  return { id, at: at.toISOString(), source: loaded.source, sha256: loaded.sha256, tables: loaded.counts.size, rows, matched, mismatches: loaded.mismatches, migrations, seconds: loaded.seconds };
}

interface RestoreRow {
  readonly id: string;
  readonly at: Date;
  readonly source: string;
  readonly sha256: string;
  readonly tables: number;
  readonly rows: string | number;
  readonly matched: boolean;
  readonly mismatches: Mismatch[];
  readonly migrations: string[];
  readonly seconds: number;
}

/** Every restore this hub has been through, newest first. */
export async function listRestores(db: Db): Promise<{ restores: Restore[]; total: number; matched: number }> {
  const rows = await db.query<RestoreRow>('select id, at, source, sha256, tables, rows, matched, mismatches, migrations, seconds from restores order by at desc');
  const restores = rows.map((r) => ({ id: r.id, at: r.at.toISOString(), source: r.source, sha256: r.sha256, tables: r.tables, rows: Number(r.rows), matched: r.matched, mismatches: r.mismatches, migrations: r.migrations, seconds: r.seconds }));
  return { restores, total: restores.length, matched: restores.filter((r) => r.matched).length };
}
