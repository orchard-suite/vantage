/**
 * The load over a window (VAN-3107), as the Health room and the `load` text
 * both read it: the hub's time each hour by area, and each kind of work by
 * name with its timings, beside the census (view-census.ts) and the budgets.
 * What this process noted is stored first; another process's last minute
 * may still be on its way.
 */
import type { AppContext } from '../context.ts';
import { NOT_BY_DAY, quantile, type LoadKind, type SlowStatement } from './ledger.ts';
import { AREAS, PARTS, type Part } from './work.ts';
import type { BudgetSet } from './budgets.ts';
import { censusView, type CensusView } from './view-census.ts';
import { labels } from './names.ts';
import type { Check } from './checks.ts';
import { checksOf } from './check-families.ts';
import { loadHistory } from './view-days.ts';
import { dbOwnOf } from './db-own.ts';
import { heaviestOf, type Heaviest } from './heaviest.ts';
import { STACK_WORK } from './load.ts';
import { shareOf, type Share } from '../db/shares.ts';
import { lags, type Lag } from '../models/model.ts';
import { FACTS_MODEL, factsWaiting } from '../tracking/item-facts.ts';

export const WINDOWS = [24, 168, 720] as const;
export type Window = (typeof WINDOWS)[number];
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** How many of the slowest single calls a view keeps. */
const SLOW_SHOWN = 25;

export type AreaName = (typeof AREAS)[number];
export const AREA_WORDS: Record<AreaName, { readonly title: string; readonly short: string; readonly about: string }> = {
  people: { title: 'Answering people', short: 'People', about: 'Pages and the web API' },
  agents: { title: 'Answering agents', short: 'Agents', about: 'Agent tools' },
  in: { title: 'Taking in', short: 'Taking in', about: 'Check-ins, connectors, mirrors, and file uploads' },
  jobs: { title: 'Working out', short: 'Jobs', about: 'Background jobs' },
  loops: { title: 'Keeping up', short: 'Loops', about: 'Timers, listeners, and start-up passes' },
};
/** No time yet in any area. */
export const noTime = (): Record<AreaName, number> => ({ people: 0, agents: 0, in: 0, jobs: 0, loops: 0 });

/** A name's counts over the window, with its timings. */
export interface Timed {
  readonly name: string;
  readonly calls: number;
  readonly ms: number;
  readonly p50: number | null;
  readonly p95: number | null;
  readonly p99: number | null;
  readonly max: number;
  readonly errors: number;
  readonly extra: number;
  readonly bytes: number;
}

export interface CallerLine {
  readonly id: string;
  readonly label: string;
  readonly calls: number;
  readonly ms: number;
  readonly bytes: number;
  readonly errors: number;
  /** Calls a budget refused. */
  readonly refused: number;
  /** Its most called routes. */
  readonly routes: readonly { readonly route: string; readonly calls: number; readonly ms: number }[];
}

/** Where the time of one kind of work went, over all of it in the window. */
export interface SplitLine {
  readonly work: string;
  /** How many pieces of this work ended. */
  readonly count: number;
  readonly ms: number;
  readonly parts: Readonly<Record<Part | 'own', number>>;
  readonly statements: number;
  readonly rows: number;
  /** Trips to the database made by the pieces whose trips were counted. */
  readonly trips: number;
  /** The pieces whose trips were counted: `trips / tripPieces` is one piece's, in any window. */
  readonly tripPieces: number;
  /** The part of its database time the database itself spent (db-own.ts); null where its counters say nothing of it. */
  readonly dbOwn: number | null;
  /** The rest of its time: everything but the database's own. */
  readonly rest: number | null;
}

export interface SlowLine {
  readonly at: string;
  readonly kind: string;
  readonly name: string;
  readonly caller: string;
  readonly ms: number;
  readonly status: number | null;
  readonly parts: Readonly<Record<string, number>>;
  /** Its busiest statements by time, as the code sends them. */
  readonly statements: readonly SlowStatement[];
}

export interface JobLine extends Timed {
  readonly wait: Pick<Timed, 'p50' | 'p95' | 'max' | 'ms'>;
  readonly lost: number;
  readonly reclaimed: number;
  /** Due now and not taken. */
  readonly due: number;
  /** How long the oldest due one has waited, in seconds. */
  readonly oldestDue: number | null;
}

export interface RunningJob {
  readonly id: string;
  readonly kind: string;
  readonly seconds: number;
  readonly by: string;
}

export interface WriteLine {
  readonly source: string;
  readonly label: string;
  readonly events: number;
  readonly created: number;
}

/** Calls of one tool refused for one reason (refusals.ts), beside every call to the tool. */
export interface RefusalLine {
  readonly tool: string;
  readonly reason: string;
  readonly calls: number;
  readonly toolCalls: number;
}

export interface ProcessLine {
  readonly role: string;
  readonly instance: string;
  readonly samples: number;
  readonly cpuMs: number;
  readonly meanRss: number;
  readonly peakRss: number;
  readonly limit: number | null;
  readonly last: string;
}

export interface LoadView {
  readonly hours: Window;
  readonly since: string;
  /** Milliseconds, unrounded, so time under one still adds up; whatever shows them rounds. */
  readonly hourly: readonly ({ readonly hour: string } & Record<AreaName, number>)[];
  readonly areas: Record<AreaName, number>;
  readonly peak: { readonly hour: string; readonly ms: number; readonly top: readonly { readonly kind: string; readonly name: string; readonly ms: number }[] } | null;
  readonly routes: readonly Timed[];
  readonly tools: readonly Timed[];
  readonly refusals: readonly RefusalLine[];
  readonly callers: readonly CallerLine[];
  /** How hard the heaviest person and their agents worked, as numbers only (heaviest.ts). */
  readonly heaviest: Heaviest | null;
  readonly split: readonly SplitLine[];
  readonly slow: readonly SlowLine[];
  readonly jobs: readonly JobLine[];
  /** Each loop's and each listener's passes, by the work's name (`loop:<name>`, `listen:<channel>`). */
  readonly loops: readonly Timed[];
  /** Each area's statements and their wait for a free database connection; `none` is work with no name. */
  readonly pool: readonly { readonly area: string; readonly statements: number; readonly ms: number; readonly waited: number }[];
  /** By kind of work: statements the database stopped at their limit, and waits for a connection refused at theirs (VAN-3123 point 5). */
  readonly stopped: readonly { readonly area: string; readonly stopped: number; readonly refused: number }[];
  readonly running: readonly RunningJob[];
  /** Each read model's lag behind the feed, read from the primary now; the kept facts add the changes off the feed they have not read (tracking/item-facts.ts). */
  readonly models?: readonly (Lag & { readonly waiting?: number })[];
  readonly outbound: readonly Timed[];
  readonly files: readonly Timed[];
  readonly writes: readonly WriteLine[];
  readonly processes: readonly ProcessLine[];
  /** The most memory each role used each day of the window, by role, oldest day first. */
  readonly memoryByDay: Readonly<Record<string, readonly { readonly day: string; readonly peak: number }[]>>;
  readonly census: CensusView | null;
  readonly budgets: BudgetSet;
  /** What each caller and source used in the hour now running and in its fullest hour of the window. */
  readonly use: Readonly<Record<'calls' | 'changes', Readonly<Record<string, { readonly now: number; readonly peak: number }>>>>;
  /** `statementMs`: how long a statement of each kind of work may run, by area. */
  readonly settings: { readonly historyDays: number; /** Each serving role's share of the hub's connections (db/shares.ts). */ readonly shares: { readonly web: Share; readonly worker: Share }; readonly workerSlots: number; readonly statementMs?: Readonly<Record<string, number>> };
  /** Whether the database's own counters reached the ledger, and the time of one trip with next to no work in it (db-own.ts). */
  readonly database: { readonly counted: boolean; readonly tripMs: number | null };
  /** Every check on the above, judged (checks.ts). */
  readonly checks: readonly Check[];
}

export function windowOf(v: string | undefined): Window {
  const n = Number(v);
  return (WINDOWS as readonly number[]).includes(n) ? (n as Window) : 24;
}

/**
 * The ledger's rows of a window: the day rows the ledger keeps as it
 * writes (VAN-3123 point 2) for each whole day inside it, and the hours
 * only for its ends and the kinds kept by the hour alone. A week reads a
 * row a day of each name, never 168. `$1` is the window's start, `$2` and
 * `$3` the whole days between.
 */
function windowRows(cols: string, where = 'true'): string {
  return `(select ${cols} from load_days where day >= $2::date and day < $3::date and ${where}
     union all
     select ${cols} from load_hours where hour >= $1 and (hour < $2::date or hour >= $3::date or kind = any('{${[...NOT_BY_DAY].join(',')}}'::text[])) and ${where})`;
}

/** The whole days inside a window that starts at `since`, as dates; none for a window shorter than a day. */
function wholeDays(since: Date, now = Date.now()): [string, string] {
  const first = Math.ceil(since.getTime() / DAY_MS) * DAY_MS;
  const last = Math.max(first, Math.floor(now / DAY_MS) * DAY_MS);
  return [new Date(first).toISOString().slice(0, 10), new Date(last).toISOString().slice(0, 10)];
}

interface SumRow {
  kind: LoadKind;
  name: string;
  calls: number;
  ms: number;
  rows: number;
  bytes: number;
  errors: number;
  extra: number;
  peak: number;
}

const timedOf = (r: SumRow, buckets: readonly number[] | undefined): Timed => ({
  name: r.name,
  calls: r.calls,
  ms: Math.round(r.ms),
  p50: quantile(buckets ?? [], 0.5, r.peak),
  p95: quantile(buckets ?? [], 0.95, r.peak),
  p99: quantile(buckets ?? [], 0.99, r.peak),
  max: Math.round(r.peak),
  errors: r.errors,
  extra: r.extra,
  bytes: r.bytes,
});

export async function loadView(ctx: AppContext, orgId: string, hours: Window): Promise<LoadView> {
  // It reads what the ledger has stored, a minute behind at most: a page never waits on its own process's store.
  const db = ctx.dbRead;
  const since = new Date((Math.floor(Date.now() / HOUR_MS) - hours + 1) * HOUR_MS);
  const days = wholeDays(since);
  const [sums, buckets, byHour, slow, queue, running, procDays, budgets, census, history, models, waiting, heaviest] = await Promise.all([
    db.query<SumRow>(
      `select kind, name, sum(calls)::float8 as calls, sum(ms)::float8 as ms, sum(rows)::float8 as rows, sum(bytes)::float8 as bytes, sum(errors)::float8 as errors, sum(extra)::float8 as extra, max(peak)::float8 as peak
         from ${windowRows('kind, name, calls, ms, rows, bytes, errors, extra, peak')} w group by kind, name order by sum(ms) desc, name`,
      [since, ...days],
    ),
    db.query<{ kind: string; name: string; b: number[] }>(
      `with u as (select kind, name, i, sum(v)::float8 as v from ${windowRows('kind, name, buckets', "kind in ('route', 'tool', 'job', 'wait', 'outbound', 'files', 'loop')")} w, unnest(buckets) with ordinality as x(v, i) group by kind, name, i)
       select kind, name, array_agg(v order by i) as b from u group by kind, name`,
      [since, ...days],
    ),
    db.query<{ hour: Date; name: string; ms: number }>("select hour, name, ms::float8 as ms from load_hours where hour >= $1 and kind = 'area'", [since]),
    db.query<{ at: Date; kind: string; name: string; caller: string; ms: number; status: number | null; parts: Record<string, number>; statements: SlowStatement[] }>('select at, kind, name, caller, ms, status, parts, statements from load_slow where at >= $1 order by ms desc limit $2', [since, SLOW_SHOWN]),
    db.query<{ kind: string; due: number; oldest: number | null }>("select kind, count(*)::int as due, extract(epoch from now() - min(run_at))::float8 as oldest from jobs where state = 'queued' and run_at <= now() group by kind"),
    db.query<{ id: string; kind: string; seconds: number; by: string | null }>("select id, kind, extract(epoch from now() - coalesce(locked_at, updated_at))::float8 as seconds, locked_by as by from jobs where state = 'running' order by 3 desc limit 20"),
    db.query<{ day: string; name: string; peak: number }>("select to_char(day, 'YYYY-MM-DD') as day, name, peak::float8 as peak from load_days where kind = 'process' and day >= $1::date and name not like '%\tlimit' order by 1", [new Date(Date.now() - Math.max(hours * HOUR_MS, 14 * DAY_MS)).toISOString().slice(0, 10)]),
    ctx.load.budgets.load(orgId),
    censusView(ctx, orgId),
    loadHistory(ctx),
    // Where a model stands is the primary's: a copy behind it would say the model is behind too.
    // Loaded when asked: the models reach the Inbox, whose own reads reach this view.
    import('../models/models.ts').then(({ MODELS }) => lags(ctx.db, MODELS)),
    factsWaiting(ctx.db),
    heaviestOf(db, since),
  ]);
  const b = new Map(buckets.map((r) => [`${r.kind}\t${r.name}`, r.b.map(Number)]));
  const rows = sums.map((r) => ({ ...r, calls: Number(r.calls), ms: Number(r.ms), rows: Number(r.rows), bytes: Number(r.bytes), errors: Number(r.errors), extra: Number(r.extra), peak: Number(r.peak) }));
  const of = (kind: LoadKind) => rows.filter((r) => r.kind === kind);
  const owned = dbOwnOf(rows);
  const timed = (kind: LoadKind) => of(kind).map((r) => timedOf(r, b.get(`${kind}\t${r.name}`)));

  const hourly: ({ hour: string } & Record<AreaName, number>)[] = [];
  const at = new Map<number, (typeof hourly)[number]>();
  for (let h = since.getTime(); h <= Date.now(); h += HOUR_MS) {
    const line = { hour: new Date(h).toISOString(), ...noTime() };
    hourly.push(line);
    at.set(h, line);
  }
  for (const r of byHour) {
    const line = at.get(new Date(r.hour).getTime());
    if (line && (AREAS as readonly string[]).includes(r.name)) line[r.name as AreaName] += Number(r.ms);
  }
  const areas = noTime();
  for (const h of hourly) for (const a of AREAS) areas[a] += h[a];
  const fullest = hourly.reduce<(typeof hourly)[number] | null>((best, h) => (AREAS.reduce((s, a) => s + h[a], 0) > (best ? AREAS.reduce((s, a) => s + best[a], 0) : 0) ? h : best), null);
  const peakTop = fullest
    ? await db.query<{ kind: string; name: string; ms: number }>("select kind, name, ms::float8 as ms from load_hours where hour = $1 and kind in ('route', 'tool', 'job') order by ms desc limit 5", [new Date(fullest.hour)])
    : [];

  const names = await labels(ctx, [...of('caller').map((r) => r.name), ...of('write').map((r) => r.name), ...slow.map((s) => s.caller)]);
  const routesOf = new Map<string, { route: string; calls: number; ms: number }[]>();
  for (const r of of('caller-route')) {
    const tab = r.name.indexOf('\t');
    const list = routesOf.get(r.name.slice(0, tab)) ?? [];
    list.push({ route: r.name.slice(tab + 1), calls: r.calls, ms: Math.round(r.ms) });
    routesOf.set(r.name.slice(0, tab), list);
  }
  const callers = of('caller')
    .map((r) => ({ id: r.name, label: names.of(r.name), calls: r.calls, ms: Math.round(r.ms), bytes: r.bytes, errors: r.errors, refused: r.extra, routes: (routesOf.get(r.name) ?? []).sort((x, y) => y.calls - x.calls).slice(0, 3) }))
    .sort((x, y) => y.calls - x.calls);

  const splits = new Map<string, { count: number; ms: number; parts: Record<Part | 'own', number>; statements: number; rows: number }>();
  for (const r of of('part')) {
    const tab = r.name.lastIndexOf('\t');
    const work = r.name.slice(0, tab);
    const part = r.name.slice(tab + 1) as Part | 'own';
    const s = splits.get(work) ?? { count: 0, ms: 0, parts: Object.fromEntries([...PARTS, 'own'].map((p) => [p, 0])) as Record<Part | 'own', number>, statements: 0, rows: 0 };
    s.parts[part] = (s.parts[part] ?? 0) + r.ms;
    s.ms += r.ms;
    if (part === 'own') s.count += r.calls;
    if (part === 'db') {
      s.statements += r.calls;
      s.rows += r.rows;
    }
    splits.set(work, s);
  }
  const tripsOf = new Map(of('round-trips').map((r) => [r.name, { trips: r.rows, pieces: r.calls }]));
  const split = [...splits]
    .map(([work, s]) => {
      const own = owned.works.get(work.slice(0, STACK_WORK))?.own ?? null;
      return { work, count: s.count, ms: s.ms, parts: s.parts, statements: s.statements, rows: s.rows, trips: tripsOf.get(work)?.trips ?? 0, tripPieces: tripsOf.get(work)?.pieces ?? 0, dbOwn: own, rest: own === null ? null : Math.max(0, s.ms - own) };
    })
    .sort((x, y) => y.ms - x.ms);

  const leases = new Map<string, { lost: number; reclaimed: number }>();
  for (const r of of('lease')) {
    const [what, kind = ''] = r.name.split('\t');
    const l = leases.get(kind) ?? { lost: 0, reclaimed: 0 };
    if (what === 'lost') l.lost += r.calls;
    else l.reclaimed += r.calls;
    leases.set(kind, l);
  }
  const waits = new Map(timed('wait').map((w) => [w.name, w]));
  const dueOf = new Map(queue.map((q) => [q.kind, q]));
  const jobKinds = new Set([...of('job').map((r) => r.name), ...queue.map((q) => q.kind)]);
  const jobRows = new Map(timed('job').map((j) => [j.name, j]));
  const jobs: JobLine[] = [...jobKinds]
    .map((kind) => {
      const j = jobRows.get(kind) ?? { name: kind, calls: 0, ms: 0, p50: null, p95: null, p99: null, max: 0, errors: 0, extra: 0, bytes: 0 };
      const w = waits.get(kind);
      const q = dueOf.get(kind);
      return { ...j, wait: { p50: w?.p50 ?? null, p95: w?.p95 ?? null, max: w?.max ?? 0, ms: w?.ms ?? 0 }, lost: leases.get(kind)?.lost ?? 0, reclaimed: leases.get(kind)?.reclaimed ?? 0, due: Number(q?.due ?? 0), oldestDue: q?.oldest === null || q?.oldest === undefined ? null : Math.max(0, Math.round(Number(q.oldest))) };
    })
    .sort((x, y) => y.ms - x.ms || y.due - x.due);

  const limitsOf = new Map(of('process').filter((r) => r.name.endsWith('\tlimit')).map((r) => [r.name.slice(0, -'\tlimit'.length), r.peak]));
  const lastSeen = new Map((await db.query<{ name: string; last: Date }>("select name, max(hour) as last from load_hours where kind = 'process' and hour >= $1 group by name", [since])).map((r) => [r.name, r.last]));
  const processes = of('process')
    .filter((r) => !r.name.endsWith('\tlimit'))
    .map((r) => {
      const [role = '', instance = ''] = r.name.split('\t');
      return { role, instance, samples: r.calls, cpuMs: Math.round(r.ms), meanRss: r.calls ? Math.round(r.rows / r.calls) : 0, peakRss: Math.round(r.peak), limit: limitsOf.get(r.name) ?? null, last: new Date(lastSeen.get(r.name) ?? since).toISOString() };
    })
    .sort((x, y) => x.role.localeCompare(y.role) || y.last.localeCompare(x.last));
  const memoryByDay: Record<string, { day: string; peak: number }[]> = {};
  for (const r of procDays) {
    const role = r.name.split('\t')[0] ?? '';
    const list = (memoryByDay[role] ??= []);
    const day = list.find((d) => d.day === r.day);
    if (day) day.peak = Math.max(day.peak, Number(r.peak));
    else list.push({ day: r.day, peak: Number(r.peak) });
  }

  const use = await budgetUse(ctx, since);
  const view = {
    hours,
    since: since.toISOString(),
    hourly,
    areas,
    peak: fullest ? { hour: fullest.hour, ms: AREAS.reduce((s, a) => s + fullest[a], 0), top: peakTop.map((t) => ({ kind: t.kind, name: t.name, ms: Math.round(Number(t.ms)) })) } : null,
    routes: timed('route'),
    tools: timed('tool'),
    refusals: refusalsOf(of('tool'), of('refusal')),
    callers,
    heaviest,
    split,
    slow: slow.map((s) => ({ at: new Date(s.at).toISOString(), kind: s.kind, name: s.name, caller: names.of(s.caller), ms: Math.round(Number(s.ms)), status: s.status, parts: s.parts, statements: s.statements })),
    jobs,
    loops: timed('loop'),
    pool: of('pool').map((r) => ({ area: r.name, statements: r.calls, ms: r.ms, waited: r.extra })),
    stopped: of('stopped').map((r) => ({ area: r.name, stopped: r.calls, refused: r.extra })),
    running: running.map((r) => ({ id: r.id, kind: r.kind, seconds: Math.round(Number(r.seconds)), by: r.by ?? '' })),
    models: models.map((l) => (l.model === FACTS_MODEL ? { ...l, waiting: waiting.marks + waiting.overdue } : l)),
    outbound: timed('outbound'),
    files: timed('files'),
    writes: of('write').map((r) => ({ source: r.name, label: names.of(r.name), events: r.calls, created: r.extra })).sort((x, y) => y.events - x.events),
    processes,
    memoryByDay,
    census,
    budgets,
    use,
    settings: { historyDays: ctx.config.HISTORY_DAYS, shares: { web: shareOf(ctx.config.DB_CORES, ctx.config.DB_PROCESSES, ['web']), worker: shareOf(ctx.config.DB_CORES, ctx.config.DB_PROCESSES, ['worker']) }, workerSlots: ctx.config.WORKER_CONCURRENCY, statementMs: ctx.config.DB_STATEMENT_LIMITS },
    database: { counted: owned.kept, tripMs: owned.tripMs },
  };
  return { ...view, checks: checksOf(view, history) };
}

/** What each caller and source used in the hour now running, and in its fullest hour since `since`. */
async function budgetUse(ctx: AppContext, since: Date): Promise<LoadView['use']> {
  const hour = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
  const rows = await ctx.dbRead.query<{ kind: string; name: string; now: number; peak: number }>(
    "select kind, name, coalesce(max(calls) filter (where hour = $2), 0)::float8 as now, max(calls)::float8 as peak from load_hours where hour >= $1 and kind in ('caller', 'write') group by kind, name",
    [since, hour],
  );
  const out: Record<'calls' | 'changes', Record<string, { now: number; peak: number }>> = { calls: {}, changes: {} };
  for (const r of rows) out[r.kind === 'caller' ? 'calls' : 'changes'][r.name] = { now: Number(r.now), peak: Number(r.peak) };
  return out;
}

/** Each tool's refusals by reason, the most first, beside every call to the tool. */
function refusalsOf(tools: readonly { name: string; calls: number }[], refused: readonly { name: string; calls: number }[]): RefusalLine[] {
  const calls = new Map(tools.map((t) => [t.name, t.calls]));
  return refused
    .map((r) => {
      const tab = r.name.indexOf('\t');
      const tool = r.name.slice(0, tab);
      return { tool, reason: r.name.slice(tab + 1), calls: r.calls, toolCalls: calls.get(tool) ?? 0 };
    })
    .sort((x, y) => y.calls - x.calls);
}
