/**
 * One job's page under the Money room's Jobs tab: what it spent this month,
 * every run's cost with a line where each version first ran, how many runs
 * each day, the hours it starts in, its latest runs, and how it runs, which
 * whoever acts in the Jobs room changes in place: what it does, its model,
 * its budget, what this hub adds to its instructions, and a fixed schedule.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { can } from '../roles.ts';
import { wallOf } from '../day.ts';
import { notFound } from '../http.ts';
import { jobSettings, pickable } from '../jobs/install.ts';
import { dearVersions, spentOf, usualOf, versionDays, type JobSeries } from '../money/jobs.ts';
import { dayName, fullMonth, monthDays } from './money-days.ts';
import { amount, cronWords, hourName, mostlyAt, nameOf, sharedFires, type Bit, type MoneyJobsFacts } from './money-jobs.ts';
import type { Notice } from './money.ts';
import type { InstallView } from '../jobs/view.ts';

/** How a job runs, as the panel edits it: what its first install holds, saved to every install of the job. */
export interface JobSettingsModel {
  readonly ids: readonly string[];
  readonly acts: 'suggest' | 'do';
  readonly model: string | null;
  /** The model its runs used last, as people say it, for the template's own choice. */
  readonly own?: string;
  readonly models: readonly string[];
  readonly budget: number | null;
  readonly per: string;
  readonly guidance: string;
  /** A fixed schedule to change, or how the job is started, in words. */
  readonly schedule: { readonly cron: string; readonly words: string } | { readonly words: string };
}

export interface JobChart {
  readonly days: number;
  /** Each run: its place in the month in days (0 first, an hour a 24th) and its cost, or null with no price. */
  readonly runs: readonly { readonly x: number; readonly y: number | null }[];
  /** The cost the chart's height holds; a run past it sits on top with its cost. */
  readonly top: number;
  readonly ticks: readonly { readonly at: number; readonly label: string }[];
  readonly usual: number;
  /** The day each version first ran; a dear one carries its name. */
  readonly versions: readonly { readonly x: number; readonly label?: string }[];
  readonly perDay: readonly number[];
  readonly start: string;
  readonly end: string;
  readonly today?: number;
}

export interface JobPageModel {
  readonly back: string;
  readonly name: string;
  readonly line: string;
  readonly summary: readonly Bit[];
  readonly notice?: Notice;
  readonly chart: JobChart;
  /** Runs that started in each hour of the day, midnight first. */
  readonly hours: readonly number[];
  readonly latest: readonly { readonly started: string; readonly version: string; readonly ended: string; readonly cost: string }[];
  readonly settings?: JobSettingsModel;
}

/** A model's name as people say it: Opus 5.5 for claude-opus-5-5. */
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(id);
  return m ? `${m[1]!.charAt(0).toUpperCase()}${m[1]!.slice(1)} ${m[2]}.${m[3]}` : id;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function startedText(at: string): string {
  const w = wallOf(new Date(at));
  const h = w.getUTCHours();
  return `${MONTHS[w.getUTCMonth()]} ${w.getUTCDate()}, ${h % 12 || 12}:${String(w.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function chartOf(s: JobSeries, all: readonly string[], shown: readonly string[], now: boolean): JobChart {
  const usual = usualOf(s);
  const costs = s.runs.flatMap((r) => (r.cost === null ? [] : [r.cost])).sort((a, b) => a - b);
  const high = costs[Math.floor(costs.length * 0.9)] ?? usual;
  const step = high > 0 || usual > 0 ? stepOf(Math.max(usual * 2, high)) : 1;
  const top = step * Math.max(1, Math.ceil(Math.max(usual * 2, high) / step));
  const dear = dearVersions(s);
  const index = (day: string): number => Number(day.slice(8)) - 1;
  return {
    days: all.length,
    runs: s.runs.map((r) => ({ x: index(r.day) + (r.hour + 0.5) / 24, y: r.cost })),
    top,
    ticks: Array.from({ length: Math.round(top / step) }, (_, i) => ({ at: (((i + 1) * step) / top) * 100, label: step >= 1 ? `$${(i + 1) * step}` : `$${((i + 1) * step).toFixed(2)}` })),
    usual,
    versions: versionDays(s).map((v) => ({ x: index(v.day), ...(dear.has(v.version) ? { label: `v${v.version}` } : {}) })),
    perDay: shown.map((d) => s.runs.filter((r) => r.day === d).length),
    start: dayName(all[0]!),
    end: dayName(all.at(-1)!),
    ...(now ? { today: shown.length } : {}),
  };
}

/** A step for the cost lines: 1, 2, or 5 times a power of ten, about three to a chart. */
function stepOf(max: number): number {
  const raw = max / 3;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw) ?? p * 10;
}

/** Whom and when a job runs for, in its page's first line. */
function whoLine(installs: readonly InstallView[], at: number | undefined): string {
  if (!installs.length) return 'A removed job.';
  const fires = sharedFires(installs) ?? 'on a schedule of its own in each space';
  if (installs[0]!.mode === 'personal') return `Runs for each person ${at !== undefined && installs.some((i) => ['times', 'nightly'].includes(i.trigger.on)) ? `at ${hourName(at)}` : fires}.`;
  const spaces = [...new Set(installs.map((i) => i.workspace))];
  return `Runs in ${spaces.length === 1 ? spaces[0] : `${spaces.length} spaces`}, ${fires}.`;
}

/** Its budget in words, when its installs share one. */
function budgetLine(installs: readonly InstallView[]): string {
  const said = [...new Set(installs.map((i) => (i.budget ? `Budget ${amount(i.budget.amount)} per ${i.budget.per}.` : 'No budget of its own.')))];
  return said.length === 1 ? said[0]! : 'Its budget differs by space.';
}

export async function jobPageModel(ctx: AppContext, p: Principal, f: MoneyJobsFacts, job: string): Promise<JobPageModel> {
  const s = f.series.find((x) => x.job === job);
  const installs = f.jobs.get(job) ?? [];
  if (!s && !installs.length) throw notFound(`job ${job}`);
  const series: JobSeries = s ?? { job, runs: [] };
  const { all, shown } = monthDays(f.month, f.today);
  const now = f.today.startsWith(f.month);
  const latest = [...series.runs].reverse();
  const version = latest.find((r) => r.version !== null)?.version;
  const named = latest.find((r) => r.model)?.model;
  const at = mostlyAt(series);
  const line = [whoLine(installs, at), ...(named ? [`${modelName(named)}.`] : []), ...(version != null ? [`Version ${version} now.`] : []), ...(installs.length ? [budgetLine(installs)] : [])].join(' ');
  const unpriced = series.runs.filter((r) => r.cost === null).length;
  const settings = installs.length && can(p, 'jobs', 'act') ? await settingsOf(ctx, p, installs, at, named) : undefined;
  const notice: Notice | undefined = !f.read ? { bold: 'This hub reads no catalog.', line: 'Job runs and their cost live there, so this page has nothing to show.' } : f.read.error ? { bold: 'Job runs cannot be read right now.', line: 'The catalog did not answer; this page shows them once it does.' } : undefined;
  return {
    back: `/admin/money?tab=jobs&month=${f.month}`,
    name: nameOf(job, f.jobs),
    line,
    summary: [{ text: amount(spentOf(series)), b: true }, { text: ` in ${series.runs.length} run${series.runs.length === 1 ? '' : 's'} ${now ? 'this month' : `in ${fullMonth(f.month)}`}.${series.runs.length ? ` It usually costs ${amount(usualOf(series))} each time.` : ''}${unpriced ? ` ${unpriced} run${unpriced === 1 ? ' has' : 's have'} no price.` : ''}` }],
    ...(notice ? { notice } : {}),
    chart: chartOf(series, all, shown, now),
    hours: Array.from({ length: 24 }, (_, h) => series.runs.filter((r) => r.hour === h).length),
    latest: latest.slice(0, 8).map((r) => ({ started: startedText(r.at), version: r.version === null ? '' : `v${r.version}`, ended: r.state, cost: r.cost === null ? 'no price' : `$${r.cost.toFixed(2)}` })),
    ...(settings ? { settings } : {}),
  };
}

async function settingsOf(ctx: AppContext, p: Principal, installs: readonly InstallView[], at: number | undefined, named: string | null | undefined): Promise<JobSettingsModel> {
  const i = installs[0]!;
  const crons = [...new Set(installs.map((x) => (x.trigger.on === 'schedule' ? x.trigger.cron : '')))];
  const cron = crons.length === 1 ? crons[0] : '';
  const schedule: JobSettingsModel['schedule'] = cron
    ? { cron, words: `Runs ${cronWords(cron)}, in the estate's time zone.` }
    : { words: i.trigger.on === 'times' ? `Runs at the time each person picks${at !== undefined ? `, ${hourName(at)} for most` : ''}.` : `Runs ${sharedFires(installs) ?? 'on a schedule of its own in each space'}.` };
  return { ids: installs.map((x) => x.id), acts: i.acts, model: i.model, ...(named ? { own: modelName(named) } : {}), models: pickable(await jobSettings(ctx.dbRead, p.orgId)), budget: i.budget?.amount ?? null, per: i.budget?.per ?? '30d', guidance: i.guidance, schedule };
}
