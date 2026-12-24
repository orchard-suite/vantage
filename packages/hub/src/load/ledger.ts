/**
 * The load ledger (VAN-3107): what the hub did, by the hour, kind, and name.
 * A metric's labels are fixed sets, so the names a person needs (a caller, a
 * route, a source, a workspace) are kept here instead, in `load_hours`,
 * which this module alone writes. A note is a map update that never waits
 * and never throws; once a minute the process adds what it noted to the
 * rows every other process adds to, so a row is the whole hub's count.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { ownKey } from './db-own.ts';

/**
 * What is counted, and what each number means for it. `ms` is time spent,
 * `calls` how many, `peak` the largest single value, and `buckets` single
 * timings by BOUNDS, then again by FINE past a second, for every kind that
 * times one thing at a time.
 * - `area`, by people, agents, in, jobs, or loops: the hub's time on each kind of work.
 * - `route`, by `METHOD /route`: `bytes` answered, `errors` 5xx answers, `extra` 4xx answers.
 * - `tool`, by agent tool: `bytes` characters answered, `errors` calls that failed.
 * - `refusal`, by agent tool and reason (refusals.ts), a tab between: `calls` refused.
 * - `caller`, by caller (work.ts names them): `bytes` answered, `errors` 5xx, `extra` calls a budget refused.
 * - `caller-route`, by caller and route, a tab between: `calls` and `ms`.
 * - `part`, by the work's name and its part (db, pool, files, render, search, outbound, own; pool is the wait for a free database connection), a tab between: `calls` and `ms`, and `rows` the database answered.
 * - `job`, by job kind: `ms` run time, `errors` failed runs, `extra` runs that were retries.
 * - `wait`, by job kind: `ms` from when a job was due until a worker took it.
 * - `lease`, by `lost` or `reclaimed` and the job kind, a tab between: `calls`.
 * - `outbound`, by host: `errors` failed or 5xx, `extra` throttled (429).
 * - `files`, by file store operation: `bytes` moved.
 * - `write`, by source (work.ts names them): `calls` item events written, `extra` items created.
 * - `loop`, by the loop's work (`loop:<name>` for a timer's or a start-up pass, `listen:<channel>` for a listener's handler): `ms` the time of its passes, `errors` passes that threw.
 * - `stack`, by area, the work's name, its part, and a detail, a tab between each: `calls`, `ms`, and `rows`. The detail is a statement's id under `db` (its text is in `load_statements`), a host under `outbound`, an operation under `files`, a kind under `render`, a named step under `own`, and nothing for the part's time no detail holds. The area is `none` for work with no name.
 * - `pool`, by area: `calls` statements sent, `ms` their wait for a free database connection, `extra` how many waited.
 * - `stopped`, by area: `calls` statements the database stopped at their limit, `extra` waits for a connection refused at theirs (VAN-3123 point 5).
 * - `round-trips`, by the work's name: `calls` pieces that ended, and `rows` the trips to the database they made: what a piece sends side by side, in one turn of the event loop, is one trip. A piece that made none counts too, so `rows / calls` is a piece's trips in any window.
 * - `dbown`, by the id a stack row names a statement by (db-own.ts): `calls` and `ms` the database itself spent on it, from its own counters.
 * - `process`, by role and instance, a tab between: `calls` samples, `ms` CPU time, `rows` the memory of every sample added (so `rows / calls` is the mean), `peak` the most memory, `extra` the container's memory limit.
 */
export type LoadKind = 'area' | 'route' | 'tool' | 'refusal' | 'caller' | 'caller-route' | 'part' | 'job' | 'wait' | 'lease' | 'outbound' | 'files' | 'write' | 'process' | 'loop' | 'stack' | 'pool' | 'stopped' | 'round-trips' | 'dbown';

export interface LoadNote {
  readonly calls?: number;
  readonly ms?: number;
  readonly rows?: number;
  readonly bytes?: number;
  readonly errors?: number;
  readonly extra?: number;
  /** Kept as the largest seen. */
  readonly peak?: number;
  /** One timing, in ms, counted in its bucket. */
  readonly time?: number;
}

/** The upper bound of each timing bucket, in ms; one more bucket holds what is longer. */
export const BOUNDS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000, 30_000, 60_000, 300_000, 1_800_000] as const;
/**
 * Finer bounds past a second, where the bar is judged: a timing over FINE_FROM
 * is counted again in these, kept after BOUNDS's buckets in the same array, so
 * a fix that takes a p99 from 25 s to 12 s reads as that. Every bound of
 * BOUNDS past FINE_FROM is one of these, so each coarse bucket is a run of
 * fine ones; a row a process without them wrote has none, and reads coarse.
 */
export const FINE = [1250, 1500, 1750, 2000, 2500, 3000, 3500, 4000, 5000, 6000, 7000, 8000, 10_000, 12_500, 15_000, 20_000, 25_000, 30_000, 40_000, 50_000, 60_000, 90_000, 120_000, 180_000, 300_000, 600_000, 1_800_000] as const;
const FINE_FROM = 1000;
/** Where the fine buckets start in a row's array: after BOUNDS's, and the one for what is longer. */
export const FINE_AT = BOUNDS.length + 1;

export interface Sum {
  calls: number;
  ms: number;
  rows: number;
  bytes: number;
  errors: number;
  extra: number;
  peak: number;
  buckets: number[];
}

/** One piece of work slow enough to keep whole: what it was, who asked, and where its time went. */
export interface SlowCall {
  readonly at: Date;
  readonly kind: 'route' | 'tool' | 'job' | 'loop';
  readonly name: string;
  readonly caller: string;
  readonly ms: number;
  readonly status?: number;
  readonly parts: Readonly<Record<string, number>>;
  /** Its busiest statements by time, as the code sends them: their values are parameters, never written in. */
  readonly statements?: readonly SlowStatement[];
}

export interface SlowStatement {
  readonly sql: string;
  readonly calls: number;
  readonly ms: number;
}

/** How long a process notes before what it noted is stored, unless its hub says otherwise (LOAD_STORE_MS). */
const STORE_EVERY = 60_000;
export const HOUR_MS = 3_600_000;
/** A name is cut to this, so one caller cannot store an endless key. */
const NAME_MAX = 200;
/** A piece of work this slow is kept whole. */
export const SLOW_MS = 2_000;
/** The slowest kept from one minute of one process. */
const SLOW_KEEP = 5;
/** The most rows a process holds unstored; past it, a store that keeps failing lets go of the oldest hours first. */
export const PENDING_MAX = 5_000;
/** How long each table keeps what it holds (VAN-3107). */
export const KEEP_DAYS = { hours: 90, slow: 30, census: 400, days: 400 } as const;
/** The details of one piece of work's part a minute's store keeps, the largest by time; the rest are added to the part's row with no detail. */
export const STACK_KEEP = 20;
/** The most statements a process knows by id before it forgets them and learns again. */
const STATEMENTS_MAX = 5_000;
/** How much of a statement's text is kept. */
const SQL_KEPT = 2_000;
/** Kinds the day table leaves out: a stack is read by the hour, and a caller's routes only in the window. */
export const NOT_BY_DAY: ReadonlySet<string> = new Set(['stack', 'caller-route', 'dbown']);
const DAY_MS = 86_400_000;

/** A statement's text with its spaces folded and each list of parameters as one, so one statement sent with two list lengths is one statement. */
export function shapeOf(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\$\d+(?:\s*,\s*\$\d+)+/g, '$n, ...')
    .replace(/(\(\$n, \.\.\.\))(?:\s*,\s*\(\$n, \.\.\.\))+/g, '$1, ...')
    .slice(0, SQL_KEPT);
}

/** A statement the process knows: its id, its text as kept, and its key beside the database's counters (db-own.ts), from its whole text. */
interface Known {
  readonly id: string;
  readonly shape: string;
  readonly own: string;
}

interface Stored {
  readonly at: Date;
  readonly kind: string;
  readonly name: string;
  readonly sum: Sum;
}

/** Keeps each part's largest details by time and adds the rest to its row with no detail, so a minute stores a bounded number of rows. */
export function capStacks(rows: readonly Stored[]): Stored[] {
  const out: Stored[] = [];
  const parts = new Map<string, Stored[]>();
  for (const r of rows) {
    if (r.kind !== 'stack') out.push(r);
    else {
      const key = `${r.at.getTime()}\t${r.name.slice(0, r.name.lastIndexOf('\t'))}`;
      const list = parts.get(key);
      if (list) list.push(r);
      else parts.set(key, [r]);
    }
  }
  for (const list of parts.values()) {
    const named = list.filter((r) => !r.name.endsWith('\t')).sort((a, b) => b.sum.ms - a.sum.ms);
    const rest = list.find((r) => r.name.endsWith('\t'));
    const over = named.slice(STACK_KEEP);
    out.push(...named.slice(0, STACK_KEEP));
    if (!rest && !over.length) continue;
    const first = list[0]!;
    const sum = empty();
    if (rest) addInto(sum, rest.sum);
    for (const r of over) addInto(sum, r.sum);
    out.push({ at: first.at, kind: 'stack', name: `${first.name.slice(0, first.name.lastIndexOf('\t'))}\t`, sum });
  }
  return out;
}

/** One insert that adds rows to a ledger table, element by element for the buckets. */
const addSql = (table: 'load_hours' | 'load_days', at: 'hour' | 'day', type: 'timestamptz' | 'date'): string =>
  `insert into ${table} (${at}, kind, name, calls, ms, rows, bytes, errors, extra, peak, buckets)
   select h, k, n, c, m, r, b, e, x, p, bk::bigint[] from unnest($1::${type}[], $2::text[], $3::text[], $4::bigint[], $5::float8[], $6::bigint[], $7::bigint[], $8::bigint[], $9::bigint[], $10::float8[], $11::text[]) as t(h, k, n, c, m, r, b, e, x, p, bk)
   on conflict (${at}, kind, name) do update set calls = ${table}.calls + excluded.calls, ms = ${table}.ms + excluded.ms, rows = ${table}.rows + excluded.rows,
     bytes = ${table}.bytes + excluded.bytes, errors = ${table}.errors + excluded.errors, extra = ${table}.extra + excluded.extra, peak = greatest(${table}.peak, excluded.peak),
     buckets = (select coalesce(array_agg(coalesce(a, 0) + coalesce(b, 0) order by i), '{}') from unnest(${table}.buckets, excluded.buckets) with ordinality as u(a, b, i))`;

const addParams = (rows: readonly Stored[], at: (d: Date) => Date | string): unknown[] => [
  rows.map((r) => at(r.at)),
  rows.map((r) => r.kind),
  rows.map((r) => r.name),
  rows.map((r) => Math.round(r.sum.calls)),
  rows.map((r) => r.sum.ms),
  rows.map((r) => Math.round(r.sum.rows)),
  rows.map((r) => Math.round(r.sum.bytes)),
  rows.map((r) => Math.round(r.sum.errors)),
  rows.map((r) => Math.round(r.sum.extra)),
  rows.map((r) => r.sum.peak),
  rows.map((r) => `{${r.sum.buckets.join(',')}}`),
];

/** Rows in one order in every process, so two stores at once take their row locks in the same order. */
const inOrder = (rows: Stored[]): Stored[] => rows.sort((a, b) => a.at.getTime() - b.at.getTime() || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

/** The same rows added up by the day, in UTC. */
function byDay(rows: readonly Stored[]): Stored[] {
  const days = new Map<string, Stored>();
  for (const r of rows) {
    if (NOT_BY_DAY.has(r.kind)) continue;
    const day = Math.floor(r.at.getTime() / DAY_MS) * DAY_MS;
    const key = `${day}\t${r.kind}\t${r.name}`;
    let d = days.get(key);
    if (!d) days.set(key, (d = { at: new Date(day), kind: r.kind, name: r.name, sum: empty() }));
    addInto(d.sum, r.sum);
  }
  return [...days.values()];
}

const empty = (): Sum => ({ calls: 0, ms: 0, rows: 0, bytes: 0, errors: 0, extra: 0, peak: 0, buckets: [] });

/** The bucket a timing falls in. */
export function bucketOf(ms: number): number {
  const i = BOUNDS.findIndex((b) => ms <= b);
  return i < 0 ? BOUNDS.length : i;
}

/** The fine bucket a timing past a second falls in, as its place in a row's array; null for a timing inside a second. */
export function fineOf(ms: number): number | null {
  if (ms <= FINE_FROM) return null;
  const i = FINE.findIndex((b) => ms <= b);
  return FINE_AT + (i < 0 ? FINE.length : i);
}

/**
 * The timing below which a share `q` of the counted timings fell, as the
 * upper bound of its bucket, never past the longest seen. Past a second it
 * is the fine bucket's bound, when the fine buckets hold every timing of the
 * coarse bucket it falls in. Null when none was counted.
 */
export function quantile(buckets: readonly number[], q: number, peak: number): number | null {
  const coarse = buckets.slice(0, FINE_AT);
  const n = coarse.reduce((s, b) => s + b, 0);
  if (!n) return null;
  const rank = Math.ceil(q * n);
  let seen = 0;
  for (let i = 0; i < coarse.length; i++) {
    const here = coarse[i] ?? 0;
    if (seen + here < rank) {
      seen += here;
      continue;
    }
    return Math.min(fineWithin(buckets, i, rank - seen) ?? BOUNDS[i] ?? peak, peak);
  }
  return peak;
}

/** The fine bound the `nth` timing of coarse bucket `i` falls under, or null when the fine buckets do not hold all of that bucket. */
function fineWithin(buckets: readonly number[], i: number, nth: number): number | null {
  const lower = BOUNDS[i - 1] ?? 0;
  if (lower < FINE_FROM) return null;
  const upper = BOUNDS[i] ?? Infinity;
  const places = [...FINE.keys()].filter((j) => FINE[j]! > lower && FINE[j]! <= upper);
  if (upper === Infinity) places.push(FINE.length);
  if (places.reduce((s, j) => s + (buckets[FINE_AT + j] ?? 0), 0) !== (buckets[i] ?? 0)) return null;
  let seen = 0;
  for (const j of places) {
    seen += buckets[FINE_AT + j] ?? 0;
    if (seen >= nth) return FINE[j] ?? null;
  }
  return null;
}

export function addInto(into: Sum, add: LoadNote | Sum): void {
  into.calls += add.calls ?? 0;
  into.ms += add.ms ?? 0;
  into.rows += add.rows ?? 0;
  into.bytes += add.bytes ?? 0;
  into.errors += add.errors ?? 0;
  into.extra += add.extra ?? 0;
  into.peak = Math.max(into.peak, add.peak ?? 0);
  if ('buckets' in add) add.buckets.forEach((b, i) => (into.buckets[i] = (into.buckets[i] ?? 0) + b));
  if ('time' in add && add.time !== undefined) {
    const fine = fineOf(add.time);
    for (const i of fine === null ? [bucketOf(add.time)] : [bucketOf(add.time), fine]) {
      while (into.buckets.length <= i) into.buckets.push(0);
      into.buckets[i]! += 1;
    }
  }
}

export class Ledger {
  private pending = new Map<string, Sum>();
  private slowest: SlowCall[] = [];
  /** Each statement this process has seen, by its text as sent: its id and its shape. */
  private known = new Map<string, Known>();
  /** The day each id's text was last stored, and the texts not stored yet today. */
  private kept = new Map<string, number>();
  private texts = new Map<string, Known>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private storing: Promise<void> = Promise.resolve();
  /** How many times this process stored what it noted. */
  flushes = 0;

  constructor(
    private readonly db: Db,
    private readonly log: Logger,
    private readonly storeEvery = STORE_EVERY,
  ) {}

  /** Adds to what the hub did this hour. */
  note(kind: LoadKind, name: string, add: LoadNote): void {
    const key = `${Math.floor(Date.now() / HOUR_MS)}\t${kind}\t${name.length > NAME_MAX ? name.slice(0, NAME_MAX) : name}`;
    let sum = this.pending.get(key);
    if (!sum) this.pending.set(key, (sum = empty()));
    addInto(sum, add);
    this.arm();
  }

  /** The id a statement's time is kept under in a stack, and its text kept once a day for whoever reads the stack. */
  statement(text: string): string {
    let k = this.known.get(text);
    if (!k) {
      const shape = shapeOf(text);
      k = { id: Bun.hash(shape).toString(36), shape, own: ownKey(text) };
      if (this.known.size >= STATEMENTS_MAX) this.known.clear();
      this.known.set(text, k);
    }
    const day = Math.floor(Date.now() / DAY_MS);
    if (this.kept.get(k.id) !== day && !this.texts.has(k.id)) {
      this.texts.set(k.id, k);
      this.arm();
    }
    return k.id;
  }

  /** What this process noted of the hour now running and has not stored yet. */
  noted(kind: LoadKind, name: string): Readonly<Sum> | undefined {
    return this.pending.get(`${Math.floor(Date.now() / HOUR_MS)}\t${kind}\t${name.slice(0, NAME_MAX)}`);
  }

  /** Keeps a piece of work whole when it is among the slowest of this minute. */
  slow(call: SlowCall): void {
    if (call.ms < SLOW_MS) return;
    this.slowest.push(call);
    this.slowest.sort((a, b) => b.ms - a.ms);
    this.slowest.length = Math.min(this.slowest.length, SLOW_KEEP);
    this.arm();
  }

  private arm(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => void this.flush(), this.storeEvery);
    (this.timer as { unref?: () => void }).unref?.();
  }

  /** Stores everything noted; one store runs at a time, so a flush answers once the table holds all this process noted. */
  flush(): Promise<void> {
    const run = this.storing.then(() => this.store());
    this.storing = run;
    return run;
  }

  private async store(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const taken = this.pending;
    const slow = this.slowest;
    const texts = this.texts;
    this.pending = new Map();
    this.slowest = [];
    this.texts = new Map();
    if (!taken.size && !slow.length && !texts.size) return;
    const rows = inOrder(
      capStacks(
        [...taken].map(([key, sum]) => {
          const [hour, kind, ...name] = key.split('\t');
          return { at: new Date(Number(hour) * HOUR_MS), kind: kind!, name: name.join('\t'), sum };
        }),
      ),
    );
    const days = inOrder(byDay(rows));
    const ids = [...texts.keys()].sort();
    try {
      // One transaction, so a store that fails part way adds nothing, and what it held is added once on the next try.
      await this.db.transaction(async (tx) => {
        if (rows.length) await tx.query(addSql('load_hours', 'hour', 'timestamptz'), addParams(rows, (d) => d));
        if (days.length) await tx.query(addSql('load_days', 'day', 'date'), addParams(days, (d) => d.toISOString().slice(0, 10)));
        if (ids.length)
          await tx.query(
            'insert into load_statements (id, sql, own, seen) select i, s, o, current_date from unnest($1::text[], $2::text[], $3::text[]) as t(i, s, o) on conflict (id) do update set seen = excluded.seen, own = excluded.own where load_statements.seen < excluded.seen or load_statements.own is null',
            [ids, ids.map((id) => texts.get(id)!.shape), ids.map((id) => texts.get(id)!.own)],
          );
        if (slow.length)
          await tx.query(
            `insert into load_slow (at, kind, name, caller, ms, status, parts, statements) select * from unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::int[], $7::jsonb[], $8::jsonb[])`,
            [slow.map((s) => s.at), slow.map((s) => s.kind), slow.map((s) => s.name.slice(0, NAME_MAX)), slow.map((s) => s.caller), slow.map((s) => s.ms), slow.map((s) => s.status ?? null), slow.map((s) => JSON.stringify(s.parts)), slow.map((s) => JSON.stringify(s.statements ?? []))],
          );
      });
      const day = Math.floor(Date.now() / DAY_MS);
      if (this.kept.size >= STATEMENTS_MAX) this.kept.clear();
      for (const id of ids) this.kept.set(id, day);
      this.flushes++;
    } catch (error) {
      // Kept for the next try, added to whatever was noted meanwhile.
      for (const [key, sum] of taken) {
        const now = this.pending.get(key);
        if (now) addInto(now, sum);
        else this.pending.set(key, sum);
      }
      for (const [id, text] of texts) this.texts.set(id, text);
      this.slowest = [...this.slowest, ...slow].sort((a, b) => b.ms - a.ms).slice(0, SLOW_KEEP);
      const dropped = this.trim();
      this.arm();
      this.log.warn('load.store.failed', { rows: rows.length, dropped, error: error as Error });
    }
  }

  /** Lets go of the oldest hours' rows past PENDING_MAX; answers how many it let go. */
  private trim(): number {
    const over = this.pending.size - PENDING_MAX;
    if (over <= 0) return 0;
    const oldest = [...this.pending.keys()].sort((a, b) => Number(a.slice(0, a.indexOf('\t'))) - Number(b.slice(0, b.indexOf('\t')))).slice(0, over);
    for (const key of oldest) this.pending.delete(key);
    return over;
  }

  /** How many rows this process holds unstored. */
  get held(): number {
    return this.pending.size;
  }

  /** Lets go of what is older than each table keeps. */
  async prune(): Promise<{ hours: number; slow: number; census: number; days: number; statements: number }> {
    const count = async (sql: string, days: number): Promise<number> => Number((await this.db.query<{ n: number }>(`with d as (${sql} returning 1) select count(*)::int as n from d`, [days]))[0]?.n ?? 0);
    return {
      hours: await count(`delete from load_hours where hour < now() - make_interval(days => $1)`, KEEP_DAYS.hours),
      slow: await count(`delete from load_slow where at < now() - make_interval(days => $1)`, KEEP_DAYS.slow),
      census: await count(`delete from load_census where day < current_date - $1::int`, KEEP_DAYS.census),
      days: await count(`delete from load_days where day < current_date - $1::int`, KEEP_DAYS.days),
      // A statement no stack kept in an hour still held names nothing.
      statements: await count(`delete from load_statements where seen < current_date - $1::int`, KEEP_DAYS.hours),
    };
  }
}
