/**
 * What jobs spent in a month, for the Money room's Jobs tab: each job's runs
 * by day and hour in the estate's time zone, with what each cost and the
 * job version it ran. Spend is runs times what each run cost, so a jump in
 * a day's spend has one of three causes: more runs at the usual price, a
 * new version whose runs cost more, or costlier runs on the same version.
 * Pure: the catalog's runs come in, the reading of them goes out.
 */
import { wallOf } from '../day.ts';
import type { JobRun } from '../jobs/meter.ts';

/** One run as the tab reads it. */
export interface RunPoint {
  /** YYYY-MM-DD and 0 to 23, in the estate's time zone. */
  readonly day: string;
  readonly hour: number;
  readonly at: string;
  /** Null while the runtime could not price it. */
  readonly cost: number | null;
  /** The job version it ran, when the runtime said. */
  readonly version: number | null;
  readonly state: string;
  readonly person: string | null;
  readonly model: string | null;
}

/** One job's runs in the month, oldest first: a job is its template, across every space it is installed in. */
export interface JobSeries {
  readonly job: string;
  readonly runs: readonly RunPoint[];
}

export type Cause = 'version' | 'runs' | 'costlier';

/** A day whose spend jumped, and the job and the cause behind it. */
export interface Move {
  readonly day: string;
  readonly job: string;
  readonly cause: Cause;
  /** What the job spent that day, and in how many runs. */
  readonly spent: number;
  readonly runs: number;
  /** The job's usual run cost this month, and its costliest run that day. */
  readonly usual: number;
  readonly top: number;
  /** The runs that cost more than usual that day: how many, and what each cost on the median. */
  readonly dear: number;
  readonly dearEach: number;
  /** A new version: the one that first ran that day. */
  readonly version?: number;
  /** How many versions the job ran that day, and how many people it ran for. */
  readonly versions: number;
  readonly people: number;
  /** The job's next day with runs came back to its usual cost. */
  readonly settled: boolean;
}

/** A day jumps when the jobs spent at least this many times a usual day... */
const JUMP = 3;
/** ...and at least this many dollars more than it. */
const JUMP_USD = 5;
/** A run costs more than usual past this many times the job's usual, or a day's runs do on the median past the second. */
const DEAR_RUN = 5;
const DEAR_DAY = 1.5;

export function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const priced = (runs: readonly RunPoint[]): number[] => runs.flatMap((r) => (r.cost === null ? [] : [r.cost]));
const sum = (values: readonly number[]): number => values.reduce((s, v) => s + v, 0);

/** Each job's runs in the month, from the catalog's rows, by the estate's days and hours; jobOf names the job an install runs. */
export function seriesOf(rows: readonly JobRun[], month: string, jobOf: (install: string) => string = (install) => install): JobSeries[] {
  const by = new Map<string, RunPoint[]>();
  for (const r of rows) {
    const wall = wallOf(new Date(r.at));
    const day = wall.toISOString().slice(0, 10);
    if (!day.startsWith(month)) continue;
    const job = jobOf(r.install);
    const list = by.get(job) ?? [];
    list.push({ day, hour: wall.getUTCHours(), at: r.at, cost: r.cost, version: r.version ?? null, state: r.state, person: r.person, model: r.model ?? null });
    by.set(job, list);
  }
  return [...by].map(([job, runs]) => ({ job, runs: runs.sort((a, b) => a.at.localeCompare(b.at)) }));
}

/** What a job's run usually costs: the median of its priced runs. */
export const usualOf = (s: JobSeries): number => median(priced(s.runs));

export const spentOf = (s: JobSeries, day?: string): number => sum(priced(day ? s.runs.filter((r) => r.day === day) : s.runs));

/** The day each version first ran, oldest first. */
export function versionDays(s: JobSeries): { readonly day: string; readonly version: number }[] {
  const first = new Map<number, string>();
  for (const r of s.runs) if (r.version !== null && !first.has(r.version)) first.set(r.version, r.day);
  const byDay = new Map<string, number>();
  for (const [v, d] of first) byDay.set(d, Math.max(v, byDay.get(d) ?? v));
  return [...byDay].map(([day, version]) => ({ day, version })).sort((a, b) => a.day.localeCompare(b.day));
}

/** The versions whose runs cost more than the job's usual: their runs on the median, or one of them by far. */
export function dearVersions(s: JobSeries): Set<number> {
  const u = usualOf(s);
  const out = new Set<number>();
  if (u <= 0) return out;
  const by = new Map<number, number[]>();
  for (const r of s.runs) if (r.version !== null && r.cost !== null) by.set(r.version, [...(by.get(r.version) ?? []), r.cost]);
  for (const [v, costs] of by) if (median(costs) > DEAR_DAY * u || Math.max(...costs) > DEAR_RUN * u) out.add(v);
  return out;
}

/** Why one job's day cost what it did, against its own month. */
function causeOf(s: JobSeries, day: string, u: number): Omit<Move, 'day' | 'job'> {
  const runs = s.runs.filter((r) => r.day === day);
  const costs = priced(runs);
  const top = Math.max(0, ...costs);
  const dear = costs.filter((c) => c > DEAR_DAY * u);
  const costlier = u > 0 && (top > DEAR_RUN * u || median(costs) > DEAR_DAY * u);
  const fresh = versionDays(s).find((v) => v.day === day);
  const before = s.runs.filter((r) => r.day < day && r.version !== null).at(-1)?.version ?? null;
  const dearVersion = runs.find((r) => r.cost === top)?.version ?? null;
  const isNew = fresh !== undefined && dearVersion !== null && dearVersion !== before;
  const next = s.runs.find((r) => r.day > day && r.cost !== null)?.day;
  const nextCosts = next ? priced(s.runs.filter((r) => r.day === next)) : [];
  return {
    cause: costlier ? (isNew ? 'version' : 'costlier') : 'runs',
    spent: sum(costs),
    runs: runs.length,
    usual: u,
    top,
    dear: dear.length,
    dearEach: median(dear),
    ...(costlier && isNew ? { version: dearVersion } : {}),
    versions: new Set(runs.flatMap((r) => (r.version === null ? [] : [r.version]))).size,
    people: new Set(runs.flatMap((r) => (r.person ? [r.person] : []))).size,
    settled: nextCosts.length > 0 && median(nextCosts) <= DEAR_DAY * u,
  };
}

/**
 * The days the jobs' spend jumped, newest first: a day at least three times
 * a usual day of the month so far, and five dollars over it. Each names the
 * job that spent the most past its own usual day, and why.
 */
export function movesOf(series: readonly JobSeries[], days: readonly string[]): Move[] {
  const total = (d: string): number => sum(series.map((s) => spentOf(s, d)));
  const spent = days.map(total).filter((v) => v > 0);
  const usual = median(spent);
  const moves: Move[] = [];
  for (const day of days) {
    const t = total(day);
    if (t < JUMP * usual || t < usual + JUMP_USD) continue;
    let pick: { s: JobSeries; over: number } | undefined;
    for (const s of series) {
      const own = median([...new Set(s.runs.map((r) => r.day))].map((d) => spentOf(s, d)));
      const over = spentOf(s, day) - own;
      if (over > 0 && (!pick || over > pick.over)) pick = { s, over };
    }
    if (pick) moves.push({ day, job: pick.s.job, ...causeOf(pick.s, day, usualOf(pick.s)) });
  }
  return moves.reverse();
}

/** How a job's run cost moved this week against the week before, on the median: a share, or why there is none. */
export function weekMove(s: JobSeries, today: string): number | 'new' | 'none' {
  const at = (n: number): string => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const cut = at(6);
  const from = at(13);
  const now = priced(s.runs.filter((r) => r.day >= cut && r.day <= today));
  const was = priced(s.runs.filter((r) => r.day >= from && r.day < cut));
  if (!now.length) return 'none';
  if (!was.length) return 'new';
  return median(now) / median(was) - 1;
}
