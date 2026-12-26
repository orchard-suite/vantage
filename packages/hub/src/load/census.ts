/**
 * The census (VAN-3107): what the hub holds, counted once a day by a job and
 * kept in `load_census`, so the Health room reads it without counting a
 * million rows while a person waits, and growth is read from day to day.
 * The census also lets go of what the ledger keeps past its days.
 *
 * What each kind counts, by name:
 * - `database`, `size`: `bytes` the database holds.
 * - `table`, by table: `count` live rows as Postgres estimates them (its statistics, or the planner's count, whichever is higher), `bytes` with its indexes and TOAST, `extra` dead rows.
 * - `items`, `events`, `documents`, `versions`, `files`, by workspace id: `count`, and `bytes` where the hub knows them (event data as text, item files).
 * - `disk`, by workspace id and part (admin-data's DISK_PARTS), a tab between: `bytes` the hub keeps for it.
 * - `event-type`, by event type: `count`, `bytes` of their data; `mirror-event-type` the same for the events of mirrored workspaces.
 * - `events-day` and `items-day`, by day (YYYY-MM-DD) of the last 30: `count` written that day.
 * - `jobs`, by state: `count`, `bytes` of their payloads and logs, `extra` the oldest one's age in days.
 * - `file-store`, `disk`: `bytes` the file store's disk says it uses, `extra` its size, when the store is a disk the hub can ask.
 * - `spread`, by measure and quantile (`events-per-item\tp90`), a tab between: `count` the value at that quantile, so a made-up hub can be as uneven as this one (SPREADS).
 */
import { statfs } from 'node:fs/promises';
import type { AppContext } from '../context.ts';
import { adminFootprint, DISK_PARTS } from '../web/admin-data.ts';
import { tallies } from '../models/event-tallies.ts';
import { HOMES } from '../proving/org.ts';

export interface CensusRow {
  readonly kind: string;
  readonly name: string;
  readonly count?: number;
  readonly bytes?: number;
  readonly extra?: number;
}

/** What the file store's disk says, when it is a disk: bytes used and its size. */
async function storeDisk(ctx: AppContext): Promise<CensusRow[]> {
  if (ctx.blob.driver !== 'fs') return [];
  try {
    const s = await statfs(ctx.config.BLOB_PATH);
    return [{ kind: 'file-store', name: 'disk', bytes: (s.blocks - s.bfree) * s.bsize, extra: s.blocks * s.bsize }];
  } catch (err) {
    ctx.log.warn('load.census.disk.unread', { error: err as Error });
    return [];
  }
}

const n = (v: unknown): number => Number(v ?? 0);

/** Where a measure stands across what it measures: a tenth of them at or below `p10`, and so on to the largest. */
export interface Spread {
  readonly p10: number;
  readonly p50: number;
  readonly p90: number;
  readonly p99: number;
  readonly max: number;
}

/** The quantiles a spread keeps, beside its largest. */
const QUANTILES = ['p10', 'p50', 'p90', 'p99'] as const;

/**
 * How uneven the hub is, each measure as one value per thing it measures:
 * how long items' histories run, how many items each person holds, how
 * many parts a parent item has, how deep an item sits under its parents,
 * and how long items' bodies are. Each counts and reads no text.
 */
export const SPREADS: Readonly<Record<string, string>> = {
  'events-per-item': 'select events as v from items',
  'items-per-owner': "select count(*) as v from items where owner_kind = 'user' and owner_id is not null group by owner_id",
  'parts-per-parent': 'select count(*) as v from items where parent_id is not null group by parent_id',
  depth: 'with recursive d(id, depth) as (select id, 0 from items where parent_id is null union all select i.id, d.depth + 1 from items i join d on i.parent_id = d.id where d.depth < 12) select depth as v from d where depth > 0',
  'body-bytes': 'select pg_column_size(text) as v from item_bodies',
};

async function spreads(ctx: AppContext): Promise<CensusRow[]> {
  const rows: CensusRow[] = [];
  for (const [measure, sql] of Object.entries(SPREADS)) {
    const [r] = await ctx.db.query<{ q: number[] | null; top: unknown }>(`select percentile_disc(array[0.1, 0.5, 0.9, 0.99]) within group (order by v) as q, max(v) as top from (${sql}) s`);
    if (!r?.q) continue;
    QUANTILES.forEach((q, i) => rows.push({ kind: 'spread', name: `${measure}\t${q}`, count: n(r.q![i]) }));
    rows.push({ kind: 'spread', name: `${measure}\tmax`, count: n(r.top) });
  }
  return rows;
}

/** The log's tallies (VAN-3123) with each one's kind, so a count by space reads the kind's space. */
const TALLIES = `${tallies()} t join item_kinds k on k.id = t.kind_id`;

export async function countHub(ctx: AppContext): Promise<CensusRow[]> {
  const db = ctx.db;
  const rows: CensusRow[] = [];
  const add = (kind: string, list: readonly { name: string; count?: unknown; bytes?: unknown; extra?: unknown }[]) => {
    for (const r of list) rows.push({ kind, name: r.name, count: n(r.count), bytes: n(r.bytes), extra: n(r.extra) });
  };
  add('database', await db.query('select \'size\' as name, pg_database_size(current_database())::float8 as bytes'));
  add('table', await db.query("select s.relname as name, greatest(s.n_live_tup, c.reltuples, 0)::float8 as count, pg_total_relation_size(s.relid)::float8 as bytes, s.n_dead_tup::float8 as extra from pg_stat_user_tables s join pg_class c on c.oid = s.relid where s.schemaname = 'public'"));
  add('items', await db.query('select workspace_id as name, count(*)::float8 as count from items group by workspace_id'));
  add('events', await db.query(`select k.workspace_id as name, sum(t.n)::float8 as count, sum(t.bytes)::float8 as bytes from ${TALLIES} group by k.workspace_id`));
  add('documents', await db.query('select workspace_id as name, count(*)::float8 as count from documents group by workspace_id'));
  add('versions', await db.query('select d.workspace_id as name, count(*)::float8 as count from versions v join documents d on d.id = v.document_id group by d.workspace_id'));
  add('files', await db.query('select i.workspace_id as name, count(*)::float8 as count, sum(f.size)::float8 as bytes from item_files f join items i on i.id = f.item_id group by i.workspace_id'));
  add('event-type', await db.query(`select t.type as name, sum(t.n)::float8 as count, sum(t.bytes)::float8 as bytes from ${TALLIES} group by t.type`));
  add('mirror-event-type', await db.query(`select t.type as name, sum(t.n)::float8 as count, sum(t.bytes)::float8 as bytes from ${TALLIES} join workspace_mirrors m on m.workspace_id = k.workspace_id group by t.type`));
  add('events-day', await db.query(`select to_char(t.hour, 'YYYY-MM-DD') as name, sum(t.n)::float8 as count from ${TALLIES} where t.hour > now() - interval '30 days' group by 1`));
  add('items-day', await db.query("select to_char(created_at, 'YYYY-MM-DD') as name, count(*)::float8 as count from items where created_at > now() - interval '30 days' group by 1"));
  add('jobs', await db.query("select state as name, count(*)::float8 as count, sum(pg_column_size(payload) + pg_column_size(log))::float8 as bytes, coalesce(extract(epoch from now() - min(updated_at)) / 86400, 0)::float8 as extra from all_jobs group by state"));
  for (const o of await db.query<{ id: string }>(HOMES)) {
    const fp = await adminFootprint(db, o.id);
    for (const w of fp.workspaces) for (const part of DISK_PARTS) if (w.disk[part]) rows.push({ kind: 'disk', name: `${w.id}\t${part}`, bytes: w.disk[part] });
  }
  rows.push(...(await storeDisk(ctx)));
  rows.push(...(await spreads(ctx)));
  return rows;
}

/** Counts the hub, stores today's census in place of any earlier one today, and lets go of what is kept past its days. */
export async function runCensus(ctx: AppContext): Promise<{ rows: number; pruned: { hours: number; slow: number; census: number } }> {
  const started = Date.now();
  const rows = await countHub(ctx);
  await ctx.db.transaction(async (tx) => {
    await tx.query('delete from load_census where day = current_date');
    await tx.query(
      'insert into load_census (day, kind, name, count, bytes, extra) select current_date, k, n, c, b, x from unnest($1::text[], $2::text[], $3::bigint[], $4::bigint[], $5::bigint[]) as t(k, n, c, b, x)',
      [rows.map((r) => r.kind), rows.map((r) => r.name), rows.map((r) => Math.round(r.count ?? 0)), rows.map((r) => Math.round(r.bytes ?? 0)), rows.map((r) => Math.round(r.extra ?? 0))],
    );
  });
  const pruned = await ctx.load.ledger.prune();
  ctx.log.info('load.census', { rows: rows.length, ms: Date.now() - started, pruned });
  return { rows: rows.length, pruned };
}
