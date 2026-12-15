/**
 * Rows written in bulk (DEV-3004): one statement per table per batch, each
 * row a JSON object read back by the table's own column types, so a
 * migration that changes a column is met at once. A json column's value
 * is passed as text, as the hub passes it.
 */
import type { Db } from '../../packages/hub/src/db/db.ts';

export type Row = Readonly<Record<string, unknown>>;

/** How many rows one statement carries: large enough to cost little per row, small enough to stay a few megabytes. */
export const BATCH = 5_000;

const types = new Map<string, Map<string, string>>();

/** Each column of a table and its type, read once. */
async function columnsOf(db: Db, table: string): Promise<Map<string, string>> {
  const kept = types.get(table);
  if (kept) return kept;
  const rows = await db.query<{ name: string; type: string }>(
    `select a.attname as name, format_type(a.atttypid, a.atttypmod) as type from pg_attribute a
      where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`,
    [table],
  );
  if (!rows.length) throw new Error(`no table ${table}`);
  const out = new Map(rows.map((r) => [r.name, r.type]));
  types.set(table, out);
  return out;
}

/**
 * Inserts rows into a table in one statement; `computed` adds columns
 * worked out in SQL from the row (`r`).
 */
export async function insert(db: Db, table: string, rows: readonly Row[], computed: Readonly<Record<string, string>> = {}): Promise<void> {
  if (!rows.length) return;
  const all = await columnsOf(db, table);
  // A column some rows leave out is null in those rows.
  const names = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const missing = names.filter((n) => !all.has(n));
  if (missing.length) throw new Error(`${table} has no column ${missing.join(', ')}`);
  // A json column is read as text and cast, so a value the hub encoded stays one value.
  const shape = names.map((n) => `${n} ${all.get(n) === 'jsonb' || all.get(n) === 'tsvector' ? 'text' : all.get(n)}`).join(', ');
  const values = names.map((n) => (all.get(n) === 'jsonb' ? `r.${n}::jsonb` : all.get(n) === 'tsvector' ? `r.${n}::tsvector` : `r.${n}`));
  const extra = Object.keys(computed);
  await db.query(
    `insert into ${table} (${[...names, ...extra].join(', ')}) select ${[...values, ...extra.map((c) => computed[c]!)].join(', ')} from jsonb_to_recordset($1::jsonb) as r(${shape})`,
    [JSON.stringify(rows)],
  );
}

/** Inserts rows in batches, `at` statements at once. */
export async function insertAll(db: Db, table: string, rows: readonly Row[], at = 4, computed: Readonly<Record<string, string>> = {}): Promise<void> {
  await inTurn(chunks(rows, BATCH), at, (batch) => insert(db, table, batch, computed));
}

/** Runs `work` on every one of `xs`, at most `n` at a time, and answers in their order. */
export async function inTurn<T, R>(xs: readonly T[], n: number, work: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length) }, async () => {
      while (next < xs.length) {
        const i = next++;
        out[i] = await work(xs[i]!, i);
      }
    }),
  );
  return out;
}

/** `xs` in runs of `n`. */
export const chunks = <T>(xs: readonly T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
