/**
 * The ledger by day (VAN-3107): what each name cost on each of the four
 * weeks of days before today, which is what a check's normal and its trend
 * are read from (checks.ts). A day that has ended does not change, so a
 * process reads the four weeks once a day and keeps the few numbers a
 * check asks for, never the rows.
 */
import type { AppContext } from '../context.ts';
import { quantile } from './ledger.ts';

/** How many days before today a normal is read from. */
export const HISTORY_DAYS = 28;
const DAY_MS = 86_400_000;
const FIELDS = ['calls', 'ms', 'rows', 'bytes', 'errors', 'extra', 'peak', 'p95', 'p99'] as const;
export type DayField = (typeof FIELDS)[number];
/** One name's counts on one day; `p95` and `p99` are NaN for a kind that keeps no timings. */
export type Day = Readonly<Record<DayField, number>>;
/** One value a day, oldest first, null on a day with none. */
export type Series = readonly (number | null)[];
/** The kinds whose rows keep how long each call took. */
const TIMED_KINDS = ['route', 'tool', 'job', 'wait', 'loop', 'outbound', 'files'];

export class History {
  constructor(
    /** The days, oldest first, as `YYYY-MM-DD` in UTC; the last is yesterday. */
    readonly days: readonly string[],
    private readonly rows: ReadonlyMap<string, Float64Array>,
    /** All database time on each day, in milliseconds. */
    readonly dbMs: readonly number[],
    /** Each table's share of dead rows on each day the census counted it. */
    private readonly dead: ReadonlyMap<string, Series>,
  ) {}

  /** No name was counted on any of the days. */
  get none(): boolean {
    return !this.rows.size && !this.dead.size;
  }

  /** One name's counts on the day at `i`, when it was counted that day. */
  at(kind: string, name: string, i: number): Day | undefined {
    const a = this.rows.get(`${kind}\t${name}`);
    if (!a || Number.isNaN(a[i * FIELDS.length]!)) return undefined;
    return Object.fromEntries(FIELDS.map((f, j) => [f, a[i * FIELDS.length + j]!])) as Day;
  }

  /** One value for each day. */
  each(f: (i: number) => number | null | undefined): Series {
    return this.days.map((_, i) => {
      const n = f(i);
      return n === null || n === undefined || !Number.isFinite(n) ? null : n;
    });
  }

  /** One value a day for one name. */
  series(kind: string, name: string, f: (d: Day) => number | null): Series {
    if (!this.rows.has(`${kind}\t${name}`)) return this.days.map(() => null);
    return this.each((i) => {
      const d = this.at(kind, name, i);
      return d ? f(d) : null;
    });
  }

  deadRows(table: string): Series {
    return this.dead.get(table) ?? this.days.map(() => null);
  }
}

/** A history of nothing: every name has no day. */
export const NO_HISTORY = new History([], new Map(), [], new Map());

const kept = new WeakMap<object, { readonly day: string; readonly read: Promise<History> }>();

/** The four weeks before today, read once a day for each hub. */
export function loadHistory(ctx: AppContext): Promise<History> {
  const today = new Date().toISOString().slice(0, 10);
  const held = kept.get(ctx.load.ledger);
  if (held?.day === today) return held.read;
  const read = readHistory(ctx.dbRead, today);
  kept.set(ctx.load.ledger, { day: today, read });
  // A read that failed, or found no day yet, is not kept: the next page reads again.
  const drop = (): void => void (kept.get(ctx.load.ledger)?.read === read && kept.delete(ctx.load.ledger));
  read.then((h) => h.none && drop(), drop);
  return read;
}

/** The four weeks before `today`, a UTC day as `YYYY-MM-DD`. */
export async function readHistory(db: AppContext['dbRead'], today: string): Promise<History> {
  const end = Date.parse(today);
  const days = Array.from({ length: HISTORY_DAYS }, (_, i) => new Date(end - (HISTORY_DAYS - i) * DAY_MS).toISOString().slice(0, 10));
  const at = new Map(days.map((d, i) => [d, i]));
  const [rows, tables] = await Promise.all([
    db.query<{ day: string; kind: string; name: string; calls: number; ms: number; rows: number; bytes: number; errors: number; extra: number; peak: number; b: readonly (number | string | bigint)[] | null }>(
      `select to_char(day, 'YYYY-MM-DD') as day, kind, name, calls::float8 as calls, ms::float8 as ms, rows::float8 as rows, bytes::float8 as bytes, errors::float8 as errors, extra::float8 as extra, peak::float8 as peak,
              case when kind = any($3::text[]) then buckets end as b
       from load_days where day >= $1::date and day < $2::date and kind <> 'area' and (kind <> 'part' or name like $4 or name like $5)`,
      [days[0], today, TIMED_KINDS, '%\tdb', '%\town'],
    ),
    db.query<{ day: string; name: string; rows: number; dead: number }>("select to_char(day, 'YYYY-MM-DD') as day, name, count::float8 as rows, extra::float8 as dead from load_census where kind = 'table' and day >= $1::date and day < $2::date", [days[0], today]),
  ]);
  const held = new Map<string, Float64Array>();
  const dbMs = days.map(() => 0);
  for (const r of rows) {
    const i = at.get(r.day);
    if (i === undefined) continue;
    const key = `${r.kind}\t${r.name}`;
    let a = held.get(key);
    if (!a) held.set(key, (a = new Float64Array(days.length * FIELDS.length).fill(Number.NaN)));
    const peak = Number(r.peak);
    const buckets = r.b?.map(Number);
    a.set([Number(r.calls), Number(r.ms), Number(r.rows), Number(r.bytes), Number(r.errors), Number(r.extra), peak, (buckets && quantile(buckets, 0.95, peak)) ?? Number.NaN, (buckets && quantile(buckets, 0.99, peak)) ?? Number.NaN], i * FIELDS.length);
    if (r.kind === 'part' && r.name.endsWith('\tdb')) dbMs[i]! += Number(r.ms);
  }
  const dead = new Map<string, (number | null)[]>();
  for (const t of tables) {
    const i = at.get(t.day);
    const all = Number(t.rows) + Number(t.dead);
    if (i === undefined || !all) continue;
    let s = dead.get(t.name);
    if (!s) dead.set(t.name, (s = days.map(() => null)));
    s[i] = Number(t.dead) / all;
  }
  return new History(days, held, dbMs, dead);
}
