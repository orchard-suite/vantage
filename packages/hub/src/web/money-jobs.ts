/**
 * The Money room's Jobs tab as the app draws it: what jobs spent this month,
 * a bar for each day split by job, each day the spend jumped with why (a new
 * version, more runs, or costlier runs), and every job with its runs a day
 * and what each run cost against its usual. A job's own page is
 * money-job.ts. Runs, their cost, and their version come from the catalog's
 * agent_run entries the Jobs room already meters (VAN-3082).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, monthKey } from '../day.ts';
import { jobRuns } from '../jobs/meter.ts';
import { installsByIds, installsOfTemplates, type JobTrigger } from '../jobs/install.ts';
import { viewsOf, type InstallView } from '../jobs/view.ts';
import { dearVersions, movesOf, seriesOf, spentOf, usualOf, versionDays, weekMove, type Cause, type JobSeries, type Move } from '../money/jobs.ts';
import { dayName, fullMonth, monthDays, whole } from './money-days.ts';
import { cell, type Notice } from './money.ts';

/** The jobs a chart gives a color of their own; the rest share one. */
const SERIES = 4;

export interface MoneyJobsFacts {
  readonly month: string;
  readonly today: string;
  /** Undefined when the hub reads no catalog; an error when it did not answer. */
  readonly read?: { readonly error?: string };
  readonly series: readonly JobSeries[];
  /** Each job's installs, by its template; a removed install's runs are a job of their own, named by the install. */
  readonly jobs: ReadonlyMap<string, readonly InstallView[]>;
  readonly now: Date;
}

export async function moneyJobsFacts(ctx: AppContext, p: Principal, month: Date, now = new Date()): Promise<MoneyJobsFacts> {
  const key = monthKey(month);
  const runs = await jobRuns(ctx, p.orgId, now);
  const rows = runs?.rows ?? [];
  // The installs that ran this month name their jobs; a job is every install of its template, run or not.
  const ran = await installsByIds(ctx.dbRead, p.orgId, seriesOf(rows, key).map((s) => s.job));
  const views = await viewsOf(ctx, await installsOfTemplates(ctx.dbRead, p.orgId, [...new Set(ran.map((i) => i.template))]));
  const byId = new Map(views.map((v) => [v.id, v]));
  const series = seriesOf(rows, key, (install) => byId.get(install)?.template ?? install);
  const jobs = new Map<string, InstallView[]>();
  for (const v of views) jobs.set(v.template, [...(jobs.get(v.template) ?? []), v]);
  return { month: key, today: dayOf(now), ...(runs ? { read: runs.error ? { error: runs.error } : {} } : {}), series, jobs, now };
}

/** A part of a line, bold where the page stresses it. */
export interface Bit {
  readonly text: string;
  readonly b?: boolean;
}

/** One job's run costs over the month: each run as a day's place and its cost, its usual, and its versions. */
export interface Spark {
  readonly days: number;
  /** Each priced run: its day (0 first) and its cost. */
  readonly points: readonly { readonly x: number; readonly y: number }[];
  readonly usual: number;
  /** The day each version first ran, and whether its runs cost more than usual. */
  readonly versions: readonly { readonly x: number; readonly dear: boolean }[];
  /** The scale's top: three times the usual, so one dear run does not flatten the rest. */
  readonly top: number;
}

export interface JobRowModel {
  readonly name: string;
  readonly href: string;
  readonly when: string;
  /** Runs each day, from the first of the month to the last day shown. */
  readonly perDay: readonly number[];
  readonly runs: number;
  readonly spent: string;
  readonly spark: Spark;
  readonly usual: string;
  readonly week: { readonly text: string; readonly up: boolean };
  /** Its color in the chart, or none when it shares the rest's. */
  readonly series?: number;
}

export interface MoveModel {
  readonly day: string;
  readonly name: string;
  readonly cause: Cause | 'gap';
  readonly tag: string;
  readonly line: readonly Bit[];
  readonly href?: string;
  readonly spark?: Spark;
  /** Its job's color in the chart, or none when it shares the rest's. */
  readonly series?: number;
}

export interface JobsChart {
  readonly days: number;
  /** Each day shown: its stack, bottom first, each part its series (-1 for the rest) and its height as a share of the scale. */
  readonly stacks: readonly (readonly { readonly s: number; readonly h: number }[])[];
  readonly ticks: readonly { readonly at: number; readonly label: string }[];
  readonly flags: readonly { readonly x: number; readonly cause: Cause }[];
  readonly start: string;
  readonly end: string;
  readonly today?: number;
  readonly legend: readonly { readonly s: number; readonly label: string }[];
  readonly causes: readonly Cause[];
  readonly label: string;
}

export interface MoneyJobsModel {
  readonly notice?: Notice;
  readonly hero: { readonly big: string; readonly lede: string; readonly lede2: string };
  readonly chart: JobsChart;
  readonly moves: readonly MoveModel[];
  readonly rows: readonly JobRowModel[];
}

export const CAUSE_TAGS: Readonly<Record<Cause | 'gap', string>> = { version: 'A new version', runs: 'More runs', costlier: 'Costlier runs', gap: 'A gap' };

/** A cost as the tab shows it: cents under ten dollars, whole dollars past it. */
export const amount = (n: number): string => (n < 10 ? `$${n.toFixed(2)}` : whole(n));

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const word = (n: number): string => WORDS[n] ?? String(n);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const runsWord = (n: number): string => `${n} run${n === 1 ? '' : 's'}`;

/** A clock hour as people say it: 2 AM, 12 PM. */
export const hourName = (h: number): string => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

/** The hour most of a job's runs start in, when most of them do. */
export function mostlyAt(s: JobSeries | undefined): number | undefined {
  if (!s || s.runs.length < 3) return undefined;
  const by = new Map<number, number>();
  for (const r of s.runs) by.set(r.hour, (by.get(r.hour) ?? 0) + 1);
  const [hour, n] = [...by].sort((a, b) => b[1] - a[1])[0]!;
  return n / s.runs.length >= 0.6 ? hour : undefined;
}

/** A five-field cron as words: a daily or weekday time, or that it keeps a schedule. */
export function cronWords(cron: string): string {
  const m = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5)$/.exec(cron.trim());
  if (!m) return 'on a schedule';
  const [h, min] = [Number(m[2]), Number(m[1])];
  return `${h % 12 || 12}${min ? `:${String(min).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'} ${m[3] === '*' ? 'daily' : 'on weekdays'}`;
}

/** What starts a job, in a few words. */
function firesWords(t: JobTrigger): string {
  if (t.on === 'journal') return 'when a journal day is saved';
  if (t.on === 'turns') return 'when a conversation goes quiet';
  if (t.on === 'item') return 'when items change';
  if (t.on === 'schedule') return cronWords(t.cron);
  if (t.on === 'nightly') return 'nightly';
  if (t.on === 'times') return 'at times they pick';
  if (t.on === 'stale') return 'when approved work goes out of date';
  if (t.on === 'plan') return 'when a plan gains work or stops moving';
  if (t.on === 'released') return 'when work ships';
  if (t.on === 'intake') return 'when a request comes in from another hub';
  if (t.on === 'showcase') return 'when an item is owed a showcase';
  if (t.on === 'triage') return 'when a request arrives';
  if (t.on === 'review') return "when the hub picks a job's work to grade";
  return 'for Sprout';
}

/** The words for what starts a job's installs, when they all start the same way. */
export function sharedFires(installs: readonly InstallView[]): string | undefined {
  const words = [...new Set(installs.map((i) => firesWords(i.trigger)))];
  return words.length === 1 ? words[0] : undefined;
}

/** When a job runs, for its row: for each person at the hour most runs start, or what starts it. */
export function whenWords(installs: readonly InstallView[] | undefined, s: JobSeries | undefined): string {
  const at = mostlyAt(s);
  if (!installs?.length) return at !== undefined ? `${hourName(at)} daily` : 'A removed job';
  const fires = sharedFires(installs) ?? 'on a schedule in each space';
  const timed = installs.some((i) => ['times', 'nightly'].includes(i.trigger.on));
  if (installs[0]!.mode === 'personal') return `Each person, ${timed && at !== undefined ? `${hourName(at)} daily` : fires}`;
  return cap(fires);
}

/** A job's name: its template, or that its install is gone. */
export const nameOf = (job: string, jobs: ReadonlyMap<string, readonly InstallView[]>): string => (jobs.has(job) ? job : 'A removed job');

export const jobHref = (job: string, month: string): string => `/admin/money/jobs/${encodeURIComponent(job)}?month=${month}`;

const dayIndex = (day: string): number => Number(day.slice(8)) - 1;

export function sparkOf(s: JobSeries, days: number): Spark {
  const usual = usualOf(s);
  const dear = dearVersions(s);
  return {
    days,
    points: s.runs.flatMap((r) => (r.cost === null ? [] : [{ x: dayIndex(r.day), y: r.cost }])),
    usual,
    versions: versionDays(s).map((v) => ({ x: dayIndex(v.day), dear: dear.has(v.version) })),
    top: Math.max(usual * 3, 0.01),
  };
}

/** A move as the page says it. */
function moveLine(m: Move): Bit[] {
  // A move's line keeps the cents: it is read against the usual, which has them.
  const amount = (n: number): string => `$${n.toFixed(2)}`;
  const times = (v: number): string => `about ${m.usual > 0 ? Math.round(v / m.usual) : 0} times its usual ${amount(m.usual)}`;
  if (m.cause === 'version' || m.cause === 'costlier') {
    // One run far past its usual leads; otherwise the day's costlier runs, on their median.
    const far = m.dear <= 1 || m.top > m.dearEach * 1.5;
    const head: Bit[] = far ? [{ text: 'One run cost ' }, { text: amount(m.top), b: true }, { text: `, ${times(m.top)}` }] : [{ text: 'Its ' }, { text: runsWord(m.dear), b: true }, { text: ` cost ${amount(m.dearEach)} each, ${times(m.dearEach)}` }];
    const why = m.cause === 'version' ? `. It was the first day on version ${m.version}.` : ', on the same version as the day before.';
    const more = far && m.dear > 1 ? ` ${cap(word(m.dear - 1))} more cost above usual.` : '';
    return [...head, { text: `${why}${more}${m.settled ? " The next day's runs were back to normal." : ''}` }];
  }
  const who = m.people > 1 ? ` It ran for ${m.people} people.` : '';
  const versions = m.versions > 1 ? ` It moved through ${m.versions} versions that day.` : '';
  return [{ text: runsWord(m.runs), b: true }, { text: ` in one day (${amount(m.spent)}), at its usual ${amount(m.usual)} each time.${who}${versions}` }];
}

/** Runs the runtime could not price, as one row: which jobs, and about what they would have cost. */
function gapMove(f: MoneyJobsFacts): MoveModel | undefined {
  const lost = f.series.map((s) => ({ s, n: s.runs.filter((r) => r.cost === null).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const n = lost.reduce((t, x) => t + x.n, 0);
  if (!n) return undefined;
  const named = lost.slice(0, 2).map((x) => `${runsWord(x.n).replace(/runs?$/, '')}${nameOf(x.s.job, f.jobs)} run${x.n === 1 ? '' : 's'}`);
  const rest = lost.length > 2 ? ` and ${lost.length - 2} more job${lost.length === 3 ? '' : 's'}` : '';
  const low = lost.reduce((t, x) => t + x.n * usualOf(x.s), 0);
  return { day: 'All month', name: `${runsWord(n)} ${n === 1 ? 'has' : 'have'} no price`, cause: 'gap', tag: CAUSE_TAGS.gap, line: [{ text: `${named.join(' and ')}${rest} ended without a cost.${low >= 1 ? ` Spend here is low by about ${whole(low)}.` : ''}` }] };
}

const HEROES: Readonly<Record<Cause, readonly [string, string]>> = { version: ['a new version', 'new versions'], runs: ['more runs', 'more runs'], costlier: ['costlier runs', 'costlier runs'] };

function jumpsLine(moves: readonly Move[]): string {
  if (!moves.length) return 'No day stood out this month.';
  const parts = (['version', 'costlier', 'runs'] as const).flatMap((c) => {
    const k = moves.filter((m) => m.cause === c).length;
    return k ? [`${cap(word(k))} ${k === 1 ? 'was' : 'were'} ${HEROES[c][k === 1 ? 0 : 1]}.`] : [];
  });
  return `Spend jumped on ${moves.length === 1 ? 'one day' : `${moves.length} days`}. ${parts.join(' ')}`;
}

function chartOf(f: MoneyJobsFacts, order: readonly JobSeries[], all: readonly string[], shown: readonly string[], moves: readonly Move[], now: boolean): JobsChart {
  const color = new Map(order.slice(0, SERIES).map((s, i) => [s.job, i]));
  const totals = shown.map((d) => order.reduce((t, s) => t + spentOf(s, d), 0));
  const step = niceStep(Math.max(...totals, 1));
  const top = step * Math.ceil(Math.max(...totals, 1) / step);
  const stacks = shown.map((d) => {
    const parts: { s: number; h: number }[] = [];
    let rest = 0;
    for (const s of order) {
      const v = spentOf(s, d);
      if (v <= 0) continue;
      const c = color.get(s.job);
      if (c === undefined) rest += v;
      else parts.push({ s: c, h: (v / top) * 100 });
    }
    return rest > 0 ? [{ s: -1, h: (rest / top) * 100 }, ...parts] : parts;
  });
  const legend = [...order.slice(0, SERIES).map((s, i) => ({ s: i, label: nameOf(s.job, f.jobs) })), ...(order.length > SERIES ? [{ s: -1, label: 'other jobs' }] : [])];
  return {
    days: all.length,
    stacks,
    ticks: Array.from({ length: Math.floor(top / step) }, (_, i) => ({ at: (((i + 1) * step) / top) * 100, label: whole((i + 1) * step) })),
    flags: moves.map((m) => ({ x: dayIndex(m.day), cause: m.cause })),
    start: dayName(all[0]!),
    end: dayName(all.at(-1)!),
    ...(now ? { today: (shown.length / all.length) * 100 } : {}),
    legend,
    causes: (['runs', 'version', 'costlier'] as const).filter((c) => moves.some((m) => m.cause === c)),
    label: `What jobs spent each day of ${fullMonth(f.month)}, split by job`,
  };
}

/** A step for the chart's lines: 1, 2, or 5 times a power of ten, about three to a chart. */
function niceStep(max: number): number {
  const raw = max / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? p * 10;
}

export function moneyJobsModel(f: MoneyJobsFacts): MoneyJobsModel {
  const name = fullMonth(f.month);
  const { all, shown } = monthDays(f.month, f.today);
  const now = f.today.startsWith(f.month);
  const order = [...f.series].sort((a, b) => spentOf(b) - spentOf(a));
  const moves = movesOf(order, shown);
  const total = order.reduce((t, s) => t + spentOf(s), 0);
  const runs = order.reduce((t, s) => t + s.runs.length, 0);
  const pace = now ? (total / shown.length) * all.length : 0;
  const color = new Map(order.slice(0, SERIES).map((s, i) => [s.job, i]));
  const notice: Notice | undefined = !f.read ? { bold: 'This hub reads no catalog.', line: 'Job runs and their cost live there, so this tab has nothing to show.' } : f.read.error ? { bold: 'Job runs cannot be read right now.', line: 'The catalog did not answer; this tab shows them once it does.' } : undefined;
  const gap = gapMove(f);
  return {
    ...(notice ? { notice } : {}),
    hero: {
      big: amount(total),
      lede: `spent by jobs ${now ? 'so far ' : ''}in ${name}, in ${runsWord(runs)}.${now && total > 0 ? ` About ${whole(pace)} by ${name.slice(0, 3)} ${all.length} at this pace.` : ''}`,
      lede2: jumpsLine(moves),
    },
    chart: chartOf(f, order, all, shown, moves, now),
    moves: [
      ...moves.map((m): MoveModel => {
        const s = order.find((x) => x.job === m.job)!;
        const c = color.get(m.job);
        return { day: dayName(m.day), name: nameOf(m.job, f.jobs), cause: m.cause, tag: CAUSE_TAGS[m.cause], line: moveLine(m), href: jobHref(m.job, f.month), spark: sparkOf(s, all.length), ...(c !== undefined ? { series: c } : {}) };
      }),
      ...(gap ? [gap] : []),
    ],
    rows: order.map((s): JobRowModel => {
      const w = weekMove(s, f.today);
      const c = color.get(s.job);
      return {
        name: nameOf(s.job, f.jobs),
        href: jobHref(s.job, f.month),
        when: whenWords(f.jobs.get(s.job), s),
        perDay: shown.map((d) => s.runs.filter((r) => r.day === d).length),
        runs: s.runs.length,
        spent: amount(spentOf(s)),
        spark: sparkOf(s, all.length),
        usual: amount(usualOf(s)),
        week: typeof w === 'number' ? (Math.abs(w) < 0.1 ? { text: 'flat', up: false } : { text: `${w > 0 ? '+' : ''}${Math.round(w * 100)}%`, up: w > 0 }) : { text: w === 'new' ? 'new' : 'none', up: false },
        ...(c !== undefined ? { series: c } : {}),
      };
    }),
  };
}


/** Every job run of the month as CSV: its job, day and hour in the estate's zone, version, model, how it ended, and its cost (empty with no price). */
export function moneyJobsCsv(f: MoneyJobsFacts): string {
  const out = ['job,day,hour,version,model,state,cost_usd'];
  for (const s of f.series) for (const r of s.runs) out.push([cell(nameOf(s.job, f.jobs)), r.day, String(r.hour), r.version === null ? '' : String(r.version), cell(r.model ?? ''), cell(r.state), r.cost === null ? '' : r.cost.toFixed(2)].join(','));
  return `${out.join('\n')}\n`;
}
