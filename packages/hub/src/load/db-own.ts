/**
 * The database's own time (VAN-3107): how long Postgres itself spent on
 * each statement the hub sent, from `pg_stat_statements`, beside the
 * hub's clock on the same statement. What the clock holds past it is the
 * trip: the wire, the driver, and the wait for an answer. A worker reads
 * what the counters added since the last read once a minute, under a
 * lock so one process reads at a time, and notes it under the id the
 * ledger keeps the statement by (`dbown`). A hub whose database keeps no counters
 * notes nothing, and its Health room says so.
 */
import type { Db } from '../db/db.ts';
import type { Ledger } from './ledger.ts';
import { took } from './signals.ts';
import type { Area } from './work.ts';

/** How often a worker reads the counters. */
export const DB_OWN_MS = 60_000;
/** The lock one reader holds while it reads and keeps what it saw. */
const LOCK = 7_310_731;
/** A statement a person's or an agent's call sent at least this often in the window can stand for one trip, and the time of one trip is the middle of the cheapest few. */
const TRIP_CALLS = 500;
const TRIP_CHEAPEST = 5;
/** A trip is timed on what people and agents wait on, never on a migration or a loop of the hub's own. */
const TRIP_AREAS = ['people', 'agents'] as const satisfies readonly Area[];

/**
 * A statement's text as both sides can write it: the hub's, with its
 * parameters, and the database's, with every constant made a parameter.
 * Each parameter and constant becomes `?`, and a list of them one. The
 * key is that text's hash, so a long statement keys whole.
 */
export function ownKey(text: string): string {
  return Bun.hash(ownText(text)).toString(36);
}

export function ownText(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/\$(?:\d+|n)\b/g, '?')
    .replace(/(?<![\w$.?])\d+(?:\.\d+)?(?![\w.])/g, '?')
    .replace(/\b(?:true|false)\b/gi, '?')
    .replace(/\?(?:\s*,\s*(?:\?|\.\.\.))+/g, '?')
    .replace(/\(\?\)(?:\s*,\s*(?:\(\?\)|\.\.\.))+/g, '(?)');
}

interface Moved {
  readonly queryid: string;
  readonly query: string;
  readonly calls: number;
  readonly ms: number;
  readonly addCalls: number;
  readonly addMs: number;
}

/**
 * One read: what each of the hub's own statements cost the database since
 * the last read, noted under the id the hub's ledger keeps the statement
 * by, so the Health room reads it beside the hub's clock with no join.
 * Counters that went back (a reset, a restart) count from nothing. A
 * statement the ledger has not kept yet stays unread, and the next read
 * counts it from where it was. Answers how many statements were noted, or
 * null when the database keeps no counters or another process is reading.
 */
export async function readDbOwn(db: Db, ledger: Ledger): Promise<number | null> {
  const [kept] = await db.query<{ on: boolean }>("select to_regclass('pg_stat_statements') is not null as on");
  if (!kept?.on) return null;
  // Whether the library is loaded is asked of the view itself: a managed Postgres lets no ordinary role read shared_preload_libraries.
  return countersOf(db, ledger).catch((err: unknown) => {
    if (err instanceof Error && err.message.includes('shared_preload_libraries')) return null;
    throw err;
  });
}

function countersOf(db: Db, ledger: Ledger): Promise<number | null> {
  return db.transaction(async (tx) => {
    const [held] = await tx.query<{ held: boolean }>('select pg_try_advisory_xact_lock($1) as held', [LOCK]);
    if (!held?.held) return null;
    const moved = await tx.query<Moved>(
      `with now as (
         select queryid, min(query) as query, sum(calls)::float8 as calls, sum(total_exec_time)::float8 as ms
         from pg_stat_statements
         where dbid = (select oid from pg_database where datname = current_database()) and userid = (select oid from pg_roles where rolname = current_user) and toplevel and queryid is not null
         group by queryid
       )
       select n.queryid::text as queryid, n.query, n.calls, n.ms,
         case when n.calls >= coalesce(s.calls, 0) then n.calls - coalesce(s.calls, 0) else n.calls end as "addCalls",
         greatest(case when n.calls >= coalesce(s.calls, 0) then n.ms - coalesce(s.ms, 0) else n.ms end, 0) as "addMs"
       from now n left join load_db_seen s on s.queryid = n.queryid
       where s.calls is distinct from n.calls`,
    );
    if (!moved.length) return 0;
    const keyed = moved.map((m) => ({ ...m, own: ownKey(m.query) }));
    const ids = await tx.query<{ id: string; own: string }>('select id, own from load_statements where own = any($1::text[])', [[...new Set(keyed.map((k) => k.own))]]);
    const byOwn = new Map<string, string[]>();
    for (const r of ids) byOwn.set(r.own, [...(byOwn.get(r.own) ?? []), r.id]);
    const read = keyed.filter((k) => byOwn.has(k.own));
    if (!read.length) return 0;
    await tx.query(
      `insert into load_db_seen (queryid, calls, ms) select * from unnest($1::bigint[], $2::float8[], $3::float8[])
       on conflict (queryid) do update set calls = excluded.calls, ms = excluded.ms`,
      [read.map((r) => r.queryid), read.map((r) => Number(r.calls)), read.map((r) => Number(r.ms))],
    );
    let noted = 0;
    for (const r of read) {
      if (Number(r.addCalls) <= 0) continue;
      for (const id of byOwn.get(r.own)!) ledger.note('dbown', id, { calls: Number(r.addCalls), ms: Number(r.addMs) });
      noted++;
    }
    return noted;
  });
}

/** Each kind of work's database time as the hub's clock had it, and the part of it the database itself spent. */
export interface OwnOf {
  readonly clock: number;
  /** Null when no statement of this work was matched to the database's counters. */
  readonly own: number | null;
}

export interface DbOwn {
  /** By the work's name, as a stack row names it. */
  readonly works: ReadonlyMap<string, OwnOf>;
  /** Whether the database's own counters reached the ledger in the window. */
  readonly kept: boolean;
  /** The hub's clock on the cheapest statements people and agents sent often, the middle of the five: the time of one trip with next to no work in it, in ms. */
  readonly tripMs: number | null;
}

/** A ledger row summed over a window. */
export interface Summed {
  readonly kind: string;
  readonly name: string;
  readonly calls: number;
  readonly ms: number;
}

/**
 * The database's own time of each kind of work, from the window's summed
 * rows: each of its statements' calls times what the database spent on
 * one, and the time of statements it could not match scaled by the part
 * it could.
 */
export function dbOwnOf(rows: readonly Summed[]): DbOwn {
  const mean = new Map<string, number>();
  for (const r of rows) if (r.kind === 'dbown' && r.calls > 0) mean.set(r.name, r.ms / r.calls);
  const works = new Map<string, { clock: number; own: number; matched: number }>();
  const clockOf = new Map<string, { calls: number; ms: number }>();
  for (const r of rows) {
    if (r.kind !== 'stack') continue;
    const [area = '', work = '', part, id = ''] = r.name.split('\t');
    if (part !== 'db') continue;
    const w = works.get(work) ?? { clock: 0, own: 0, matched: 0 };
    w.clock += r.ms;
    const m = id ? mean.get(id) : undefined;
    if (m !== undefined) {
      w.own += r.calls * m;
      w.matched += r.ms;
    }
    works.set(work, w);
    if (id && (TRIP_AREAS as readonly string[]).includes(area)) {
      const c = clockOf.get(id) ?? { calls: 0, ms: 0 };
      c.calls += r.calls;
      c.ms += r.ms;
      clockOf.set(id, c);
    }
  }
  const out = new Map<string, OwnOf>();
  for (const [work, w] of works) out.set(work, { clock: w.clock, own: w.matched ? Math.min(w.clock, (w.own * w.clock) / w.matched) : null });
  const cheapest = [...clockOf.values()].filter((c) => c.calls >= TRIP_CALLS).map((c) => c.ms / c.calls).sort((a, b) => a - b).slice(0, TRIP_CHEAPEST);
  return { works: out, kept: mean.size > 0, tripMs: cheapest.length ? cheapest[Math.floor(cheapest.length / 2)]! : null };
}

/** What one trip to the database takes, and whether the database's own time is counted. */
export function databaseWords(v: { readonly database: { readonly counted: boolean; readonly tripMs: number | null } }): string {
  const trip = v.database.tripMs === null ? '' : `One trip to the database with next to no work in it takes ${took(v.database.tripMs)}. `;
  return `${trip}${v.database.counted ? "The database's own time is counted from its own statistics." : "The database keeps no statistics of its own here, so the database's own time is not counted."}`;
}
