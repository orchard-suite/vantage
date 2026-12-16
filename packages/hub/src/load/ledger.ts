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

/**
 * What is counted, and what each number means for it. `ms` is time spent,
 * `calls` how many, `peak` the largest single value, and `buckets` single
 * timings by BOUNDS, for every kind that times one thing at a time.
 * - `area`, by people, agents, in, or jobs: the hub's time on each kind of work.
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
 * - `process`, by role and instance, a tab between: `calls` samples, `ms` CPU time, `rows` the memory of every sample added (so `rows / calls` is the mean), `peak` the most memory, `extra` the container's memory limit.
 */
export type LoadKind = 'area' | 'route' | 'tool' | 'refusal' | 'caller' | 'caller-route' | 'part' | 'job' | 'wait' | 'lease' | 'outbound' | 'files' | 'write' | 'process';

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
  readonly kind: 'route' | 'tool' | 'job';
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

/** How long a process notes before what it noted is stored. */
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
export const KEEP_DAYS = { hours: 90, slow: 30, census: 400 } as const;

const empty = (): Sum => ({ calls: 0, ms: 0, rows: 0, bytes: 0, errors: 0, extra: 0, peak: 0, buckets: [] });

/** The bucket a timing falls in. */
export function bucketOf(ms: number): number {
  const i = BOUNDS.findIndex((b) => ms <= b);
  return i < 0 ? BOUNDS.length : i;
}

/**
 * The timing below which a share `q` of the counted timings fell, as the
 * upper bound of its bucket, never past the longest seen. Null when none
 * was counted.
 */
export function quantile(buckets: readonly number[], q: number, peak: number): number | null {
  const n = buckets.reduce((s, b) => s + b, 0);
  if (!n) return null;
  const rank = Math.ceil(q * n);
  let seen = 0;
  for (let i = 0; i < buckets.length; i++) {
    seen += buckets[i] ?? 0;
    if (seen >= rank) return Math.min(BOUNDS[i] ?? peak, peak);
  }
  return peak;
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
    const i = bucketOf(add.time);
    while (into.buckets.length <= i) into.buckets.push(0);
    into.buckets[i]! += 1;
  }
}

export class Ledger {
  private pending = new Map<string, Sum>();
  private slowest: SlowCall[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private storing: Promise<void> = Promise.resolve();
  /** How many times this process stored what it noted. */
  flushes = 0;

  constructor(
    private readonly db: Db,
    private readonly log: Logger,
  ) {}

  /** Adds to what the hub did this hour. */
  note(kind: LoadKind, name: string, add: LoadNote): void {
    const key = `${Math.floor(Date.now() / HOUR_MS)}\t${kind}\t${name.length > NAME_MAX ? name.slice(0, NAME_MAX) : name}`;
    let sum = this.pending.get(key);
    if (!sum) this.pending.set(key, (sum = empty()));
    addInto(sum, add);
    this.arm();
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
    this.timer = setTimeout(() => void this.flush(), STORE_EVERY);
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
    this.pending = new Map();
    this.slowest = [];
    if (!taken.size && !slow.length) return;
    const rows = [...taken].map(([key, sum]) => {
      const [hour, kind, ...name] = key.split('\t');
      return { hour: new Date(Number(hour) * HOUR_MS), kind: kind!, name: name.join('\t'), sum };
    });
    try {
      if (rows.length)
        await this.db.query(
          `insert into load_hours (hour, kind, name, calls, ms, rows, bytes, errors, extra, peak, buckets)
           select h, k, n, c, m, r, b, e, x, p, bk::bigint[] from unnest($1::timestamptz[], $2::text[], $3::text[], $4::bigint[], $5::float8[], $6::bigint[], $7::bigint[], $8::bigint[], $9::bigint[], $10::float8[], $11::text[]) as t(h, k, n, c, m, r, b, e, x, p, bk)
           on conflict (hour, kind, name) do update set calls = load_hours.calls + excluded.calls, ms = load_hours.ms + excluded.ms, rows = load_hours.rows + excluded.rows,
             bytes = load_hours.bytes + excluded.bytes, errors = load_hours.errors + excluded.errors, extra = load_hours.extra + excluded.extra, peak = greatest(load_hours.peak, excluded.peak),
             buckets = (select coalesce(array_agg(coalesce(a, 0) + coalesce(b, 0) order by i), '{}') from unnest(load_hours.buckets, excluded.buckets) with ordinality as u(a, b, i))`,
          [
            rows.map((r) => r.hour),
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
          ],
        );
      if (slow.length)
        await this.db.query(
          `insert into load_slow (at, kind, name, caller, ms, status, parts, statements) select * from unnest($1::timestamptz[], $2::text[], $3::text[], $4::text[], $5::float8[], $6::int[], $7::jsonb[], $8::jsonb[])`,
          [slow.map((s) => s.at), slow.map((s) => s.kind), slow.map((s) => s.name.slice(0, NAME_MAX)), slow.map((s) => s.caller), slow.map((s) => s.ms), slow.map((s) => s.status ?? null), slow.map((s) => JSON.stringify(s.parts)), slow.map((s) => JSON.stringify(s.statements ?? []))],
        );
      this.flushes++;
    } catch (error) {
      // Kept for the next try, added to whatever was noted meanwhile.
      for (const [key, sum] of taken) {
        const now = this.pending.get(key);
        if (now) addInto(now, sum);
        else this.pending.set(key, sum);
      }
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
  async prune(): Promise<{ hours: number; slow: number; census: number }> {
    const count = async (sql: string, days: number): Promise<number> => Number((await this.db.query<{ n: number }>(`with d as (${sql} returning 1) select count(*)::int as n from d`, [days]))[0]?.n ?? 0);
    return {
      hours: await count(`delete from load_hours where hour < now() - make_interval(days => $1)`, KEEP_DAYS.hours),
      slow: await count(`delete from load_slow where at < now() - make_interval(days => $1)`, KEEP_DAYS.slow),
      census: await count(`delete from load_census where day < current_date - $1::int`, KEEP_DAYS.census),
    };
  }
}
