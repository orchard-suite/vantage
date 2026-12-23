/**
 * One judge for every number in the Health room (VAN-3107). A check is one
 * thing the hub does or holds (a route, a loop, a table) with its measures,
 * and each measure is a number now, what it is held to, its own normal,
 * and one value a day for its trend. A measure at or past its budget is
 * over; one that passed its own last four weeks by a clear margin is
 * outside its normal; the rest are fine. A check stands as its worst
 * measure. Needs a look, the boxes, the tables, and the `load` text all
 * read these, so nothing is judged twice or by another rule.
 */
import type { Budget, BudgetKind } from './budgets.ts';
import type { Series } from './view-days.ts';

/** Fine, outside its own normal, or at or past its budget. */
export type CheckState = 'ok' | 'off' | 'over';
export const STATE_ORDER: Record<CheckState, number> = { over: 0, off: 1, ok: 2 };
export type Unit = 'ms' | 'percent' | 'count' | 'bytes' | 'chars';

/** How many days of a number make a normal. */
export const NORMAL_DAYS = 7;
/** How many days a trend shows, before the number now. */
export const TREND_DAYS = 7;
/** A number passes its normal only by more than this, whatever its range: a jump smaller than this is no news. */
const FLOOR: Record<Unit, number> = { ms: 25, percent: 0.02, count: 5, bytes: 64 * 1024, chars: 2_000 };

/** The families of checks, in the order the room shows them; `many` is what the rest of one are called. */
export const FAMILIES = [
  { id: 'routes', title: 'Routes', one: 'Route', many: 'routes', about: 'Each page and API route: how long 99 in 100 answers take, how many statements a call sends, how often it fails, and how much it sends.', primary: 'p99', extra: 'Statements a call' },
  { id: 'tools', title: 'Agent tools', one: 'Agent tool', many: 'agent tools', about: 'Each tool agents call: how long it takes, how often it fails, and how many characters an answer holds.', primary: 'p99', extra: 'Answer each' },
  { id: 'refusals', title: 'Refusals', one: 'Refusal', many: 'refusals', about: 'Why agent calls were refused, by tool and reason.', primary: 'Refused a day', extra: 'Of its calls' },
  { id: 'callers', title: 'Callers', one: 'Caller', many: 'callers', about: 'Who calls: people, agents, tokens, connector clients, and the connector pool.', primary: 'Calls in its fullest hour', extra: 'Share of all calls' },
  { id: 'jobs', title: 'Jobs', one: 'Job', many: 'jobs', about: 'Each kind of background job: how long it runs and waits, how often it fails, and what waits now.', primary: 'p95', extra: 'Wait p95' },
  { id: 'loops', title: 'Loops', one: 'Loop', many: 'loops', about: 'Each pass the hub runs on its own clock, and work that ran under no name.', primary: 'Share of database time', extra: 'Statements a pass' },
  { id: 'listeners', title: 'Listeners', one: 'Listener', many: 'listeners', about: 'What the hub does when the database tells it something changed, by channel.', primary: 'Share of database time', extra: 'Statements a pass' },
  { id: 'outbound', title: 'Calls out', one: 'Call out', many: 'hosts', about: 'Each host the hub calls, and how often it is told to slow down.', primary: 'p95', extra: 'Throttled' },
  { id: 'files', title: 'File store', one: 'File store', many: 'file store checks', about: 'Each kind of file store operation and how long it takes.', primary: 'p99', extra: 'Slowest' },
  { id: 'writes', title: 'Item changes by source', one: 'Source', many: 'sources', about: 'Who writes item events: people, agents, the hub, and each connector.', primary: 'Events in its fullest hour', extra: 'Events a day' },
  { id: 'processes', title: 'Processes', one: 'Process', many: 'processes', about: 'Each web pod, worker, and connector pool: its memory against its limit, and memory day by day.', primary: 'Memory of its limit', extra: 'CPU of a core' },
  { id: 'connections', title: 'Connections', one: 'Connections', many: 'connection checks', about: 'How long each kind of work waits for a free database connection.', primary: 'Wait a statement', extra: 'Statements that waited' },
  { id: 'database', title: 'Database', one: 'Database', many: 'database checks', about: 'Its size and growth, and each table: dead rows, rows, and size.', primary: 'Dead rows', extra: 'Size' },
  { id: 'data', title: 'Data', one: 'Data', many: 'data checks', about: 'What each space holds, and what is written each day.', primary: 'Items', extra: 'Events in a week' },
  { id: 'cleanup', title: 'Cleanup', one: 'Cleanup', many: 'cleanup checks', about: 'What could go, and what it would free.', primary: 'How many', extra: 'Would free' },
  { id: 'budgets', title: 'Budgets', one: 'Budget', many: 'budgets', about: 'Each budget an admin set, and what is used of it now.', primary: 'Used', extra: '' },
] as const;
export type FamilyId = (typeof FAMILIES)[number]['id'];

/** What a measure not fine says: what it is, what we see, why it costs, and what can be done. */
export interface Advice {
  readonly title: string;
  readonly seen: string;
  readonly why: string;
  readonly fixes: readonly string[];
}

export interface Measure {
  readonly label: string;
  readonly unit: Unit;
  readonly value: number;
  readonly state: CheckState;
  /** What it is held to; `set` names the budget an admin set, absent for one the hub ships. */
  readonly budget?: { readonly at: number; readonly set?: { readonly kind: BudgetKind; readonly name: string; readonly held: Budget } };
  /** The range most of its last four weeks of days fell in. */
  readonly normal?: readonly [number, number];
  /** One value a day for the last week, oldest first, null on a day with none. */
  readonly days: Series;
}

export interface Check {
  readonly family: FamilyId;
  /** What it is about, as the ledger names it. */
  readonly name: string;
  /** Its name as a person reads it, where that differs. */
  readonly label?: string;
  readonly state: CheckState;
  readonly measures: readonly Measure[];
  /** Its worst measure, which is what Needs a look shows. */
  readonly lead: number;
  /** How often it ran in the window. */
  readonly calls: number;
  /** The time it cost in the window, which orders checks of one state. */
  readonly ms: number;
  /** The work whose time split is its own (view.ts `split`). */
  readonly work?: string;
  /** What its worst measure says, when the check is not fine. */
  readonly advice?: Advice;
}

/** The range a number's days fell in, leaving out the lowest and the highest tenth; none until a week of days has it. */
export function normalOf(series: Series): readonly [number, number] | undefined {
  const seen = series.filter((n): n is number => n !== null).sort((a, b) => a - b);
  if (seen.length < NORMAL_DAYS) return undefined;
  const at = (q: number): number => seen[Math.round(q * (seen.length - 1))]!;
  return [at(0.1), at(0.9)];
}

/** How a number stands. A time is over only past its budget, since a time is counted to the top of its bucket; any other number is over at it. */
export function judge(value: number, unit: Unit, budget: number | undefined, normal: readonly [number, number] | undefined): CheckState {
  if (budget !== undefined && (unit === 'ms' ? value > budget : value >= budget)) return 'over';
  if (!normal) return 'ok';
  const [lo, hi] = normal;
  return value > hi + Math.max(hi - lo, 0.25 * hi, FLOOR[unit]) ? 'off' : 'ok';
}

/** A normal as words: `300 ms to 480 ms`, or the one number when both ends read the same. */
export function rangeSaid(normal: readonly [number, number], unit: Unit, said: (value: number, unit: Unit) => string): string {
  const [lo, hi] = [said(normal[0], unit), said(normal[1], unit)];
  return lo === hi ? hi : `${lo} to ${hi}`;
}

/** A measure as a family states it, before it is judged. */
export interface MeasureSpec {
  readonly label: string;
  readonly unit: Unit;
  /** Null when there is nothing to measure, and the measure is left out. */
  readonly value: number | null | undefined;
  readonly budget?: number | undefined;
  readonly set?: { readonly kind: BudgetKind; readonly name: string; readonly held: Budget } | undefined;
  /** One value a day over the four weeks before today. */
  readonly series?: Series | undefined;
  /** Too few calls to say anything: shown, never judged. */
  readonly quiet?: boolean;
  /** What it says when it is not fine. */
  readonly say?: () => Advice;
}

const WHY_OFF = 'Nothing passed a budget. It costs more than it did over its own last four weeks, so something about it changed.';
const FIXES_OFF = ['Open its row under Every check to read each number beside its normal.', 'Open its block under Where the time goes to see what it runs now.', 'If this is the new normal, give it a budget so it is held to a number.'];

/** One check from its measures: each judged, the worst leading. */
export function check(family: FamilyId, name: string, about: { readonly label?: string; readonly calls?: number; readonly ms?: number; readonly work?: string }, specs: readonly MeasureSpec[], said: (value: number, unit: Unit) => string): Check {
  const measures: Measure[] = [];
  const says: ((() => Advice) | undefined)[] = [];
  for (const s of specs) {
    if (s.value === null || s.value === undefined || !Number.isFinite(s.value)) continue;
    const normal = s.series ? normalOf(s.series) : undefined;
    measures.push({
      label: s.label,
      unit: s.unit,
      value: s.value,
      state: s.quiet ? 'ok' : judge(s.value, s.unit, s.budget, normal),
      ...(s.budget !== undefined ? { budget: { at: s.budget, ...(s.set ? { set: s.set } : {}) } } : {}),
      ...(normal ? { normal } : {}),
      days: (s.series ?? []).slice(-TREND_DAYS),
    });
    says.push(s.say);
  }
  let lead = 0;
  measures.forEach((m, i) => {
    if (STATE_ORDER[m.state] < STATE_ORDER[measures[lead]!.state]) lead = i;
  });
  const worst = measures[lead];
  const state = worst?.state ?? 'ok';
  let advice: Advice | undefined;
  if (worst && state !== 'ok') {
    const own = says[lead]?.();
    const range = worst.normal ? ` Its normal over four weeks is ${rangeSaid(worst.normal, worst.unit, said)}.` : '';
    advice =
      state === 'over'
        ? (own ?? { title: worst.label, seen: `${about.label ?? name}: ${worst.label.toLowerCase()} is ${said(worst.value, worst.unit)}, and it is held to ${said(worst.budget?.at ?? 0, worst.unit)}.`, why: 'It is at or past the number it is held to.', fixes: FIXES_OFF.slice(0, 2) })
        : { title: own?.title ?? worst.label, seen: `${own?.seen ?? `${about.label ?? name}: ${worst.label.toLowerCase()} is ${said(worst.value, worst.unit)}.`}${range}`, why: own ? `${WHY_OFF} ${own.why}` : WHY_OFF, fixes: own ? [...own.fixes, FIXES_OFF[2]!] : FIXES_OFF };
  }
  return { family, name, ...(about.label && about.label !== name ? { label: about.label } : {}), state, measures, lead, calls: about.calls ?? 0, ms: about.ms ?? 0, ...(about.work ? { work: about.work } : {}), ...(advice ? { advice } : {}) };
}

/** How many checks stand each way. */
export function tally(checks: readonly { readonly state: CheckState }[]): Record<CheckState, number> {
  const n = { ok: 0, off: 0, over: 0 };
  for (const c of checks) n[c.state]++;
  return n;
}

/** Checks worst first, then by what they cost. */
export function worstFirst<T extends { readonly state: CheckState; readonly ms: number }>(checks: readonly T[]): T[] {
  return [...checks].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.ms - a.ms);
}
