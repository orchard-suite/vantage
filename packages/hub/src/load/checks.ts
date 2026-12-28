/**
 * One judge for every number in the Health room (VAN-3107). A check is one
 * thing the hub does or holds (a route, a loop, a table) with its measures,
 * and each measure is a number now, what it is held to, its own normal,
 * and one value a day for its trend. A measure at or past its budget is
 * over; one that passed its own last four weeks by a clear margin is
 * outside its normal; one with too few calls behind it is not judged; one
 * about a thing too small to cost anything is fine, whatever it says; the
 * rest are fine. A check stands as its worst measure, and as not judged
 * when nothing is wrong but its leading number has too few calls. Needs a look, the boxes, the tables, and the `load` text all
 * read these, so nothing is judged twice or by another rule.
 */
import type { Budget, BudgetKind } from './budgets.ts';
import type { Series } from './view-days.ts';

/** Fine, too little behind it to judge, outside its own normal, or at or past its budget. */
export type CheckState = 'ok' | 'few' | 'off' | 'over';
export const STATE_ORDER: Record<CheckState, number> = { over: 0, off: 1, few: 2, ok: 3 };
/** Whether a state is one to act on: Needs a look holds these and no other. */
export const isWrong = (s: CheckState): s is 'off' | 'over' => s === 'over' || s === 'off';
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
  { id: 'database', title: 'Database', one: 'Database', many: 'database checks', about: 'Its size and growth, and each table: dead rows, rows, and size.', primary: 'Dead rows', extra: 'Size', head: 'Table' },
  { id: 'data', title: 'Data', one: 'Data', many: 'data checks', about: 'What each space holds, and what is written each day.', primary: 'Items', extra: 'Events in a week' },
  { id: 'cleanup', title: 'Cleanup', one: 'Cleanup', many: 'cleanup checks', about: 'What could go, and what it would free.', primary: 'How many', extra: 'Would free' },
  { id: 'budgets', title: 'Budgets', one: 'Budget', many: 'budgets', about: 'Each budget an admin set, and what is used of it now.', primary: 'Used', extra: '' },
] as const;
export type FamilyId = (typeof FAMILIES)[number]['id'];

/** What a table of checks is headed by: what a row is, its leading number, and its second. */
export interface Shape {
  readonly one: string;
  /** What its table calls a row, where that is not `one`. */
  readonly head?: string;
  readonly primary: string;
  readonly extra: string;
}
/** Checks held to other numbers than the rest of their family: each kind is a table of its own, so a column holds one number and no other. */
export const KINDS = {
  whole: { one: 'Whole database', many: 'databases', primary: 'Growth in a week', extra: 'Size' },
  model: { one: 'Read model', many: 'read models', primary: 'Behind the feed', extra: 'Changes off the feed waiting' },
  memory: { one: 'Memory by day', many: 'kinds of process', primary: 'Growth', extra: '' },
  day: { one: 'All item events', many: 'days', primary: 'Events that day', extra: '' },
} as const satisfies Record<string, Shape & { readonly many: string }>;
export type KindId = keyof typeof KINDS;

/** How much a number needs behind it before it is judged, and how much it has. */
export interface Needs {
  readonly have: number;
  readonly of: number;
  /** What is counted, for one and for many: `call`, `calls`. */
  readonly noun: readonly [string, string];
}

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
  /** Why it is not judged, when it has too little behind it. */
  readonly few?: Needs;
  /** Why it is fine whatever it says, when what it is about is too small to cost anything. */
  readonly small?: Needs;
  /** What it says when it is outside its normal or over. */
  readonly advice?: Advice;
}

export interface Check {
  readonly family: FamilyId;
  /** Set when it is held to other numbers than the rest of its family. */
  readonly kind?: KindId;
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

/** Past its budget: a time only over it, any other number at it. */
export const isPast = (value: number, unit: Unit, budget: number | undefined): boolean => budget !== undefined && (unit === 'ms' ? value > budget : value >= budget);

/** Where a number leaves its normal: past the range by a clear margin. */
export const edgeOf = ([lo, hi]: readonly [number, number], unit: Unit): number => hi + Math.max(hi - lo, 0.25 * hi, FLOOR[unit]);

/** How a number stands. A time is over only past its budget, since a time is counted to the top of its bucket; any other number is over at it. */
export function judge(value: number, unit: Unit, budget: number | undefined, normal: readonly [number, number] | undefined): CheckState {
  if (isPast(value, unit, budget)) return 'over';
  return normal && value > edgeOf(normal, unit) ? 'off' : 'ok';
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
  /** What it needs behind it to say anything: short of that it is shown, never judged. */
  readonly needs?: Needs;
  /** How big what it is about must be to cost anything: short of that it is fine, since more time would not change the answer. */
  readonly matters?: Needs;
  /** Another check judges this number: here it is counted, and past its budget it stands as not judged. */
  readonly elsewhere?: boolean;
  /** What it says when it is not fine. */
  readonly say?: () => Advice;
}

const WHY_OFF = 'Nothing passed a budget. It costs more than it did over its own last four weeks, so something about it changed.';
const FIXES_OFF = ['Open its row under Every check to read each number beside its normal.', 'Open its block under Where the time goes to see what it runs now.', 'If this is the new normal, give it a budget so it is held to a number.'];

/** One check from its measures: each judged, the worst leading, else the first. */
export function check(family: FamilyId, name: string, about: { readonly kind?: KindId; readonly label?: string; readonly calls?: number; readonly ms?: number; readonly work?: string }, specs: readonly MeasureSpec[], said: (value: number, unit: Unit) => string): Check {
  const measures: Measure[] = [];
  for (const s of specs) {
    if (s.value === null || s.value === undefined || !Number.isFinite(s.value)) continue;
    const normal = s.series ? normalOf(s.series) : undefined;
    const few = s.needs && s.needs.have < s.needs.of ? s.needs : undefined;
    const small = s.matters && s.matters.have < s.matters.of ? s.matters : undefined;
    const past = isPast(s.value, s.unit, s.budget);
    const state: CheckState = small ? 'ok' : few ? 'few' : s.elsewhere ? (past ? 'few' : 'ok') : judge(s.value, s.unit, s.budget, normal);
    const m: Measure = {
      label: s.label,
      unit: s.unit,
      value: s.value,
      state,
      ...(s.budget !== undefined ? { budget: { at: s.budget, ...(s.set ? { set: s.set } : {}) } } : {}),
      ...(normal ? { normal } : {}),
      days: (s.series ?? []).slice(-TREND_DAYS),
      ...(few ? { few } : {}),
      ...(small ? { small } : {}),
    };
    measures.push(isWrong(state) ? { ...m, advice: adviceOf(m, about.label ?? name, s.say?.(), said) } : m);
  }
  let lead = 0;
  measures.forEach((m, i) => {
    if (isWrong(m.state) && STATE_ORDER[m.state] < STATE_ORDER[measures[lead]!.state]) lead = i;
  });
  const { state = 'ok', advice } = measures[lead] ?? {};
  return { family, ...(about.kind ? { kind: about.kind } : {}), name, ...(about.label && about.label !== name ? { label: about.label } : {}), state, measures, lead, calls: about.calls ?? 0, ms: about.ms ?? 0, ...(about.work ? { work: about.work } : {}), ...(advice ? { advice } : {}) };
}

/** What a measure that is wrong says: its own words, or the plain ones. */
function adviceOf(m: Measure, name: string, own: Advice | undefined, said: (value: number, unit: Unit) => string): Advice {
  const now = `${name}: ${m.label.toLowerCase()} is ${said(m.value, m.unit)}`;
  if (m.state === 'over') return own ?? { title: m.label, seen: `${now}, and it is held to ${said(m.budget?.at ?? 0, m.unit)}.`, why: 'It is at or past the number it is held to.', fixes: FIXES_OFF.slice(0, 2) };
  const range = m.normal ? ` Its normal over four weeks is ${rangeSaid(m.normal, m.unit, said)}.` : '';
  return { title: own?.title ?? m.label, seen: `${own?.seen ?? `${now}.`}${range}`, why: own ? `${WHY_OFF} ${own.why}` : WHY_OFF, fixes: own ? [...own.fixes, FIXES_OFF[2]!] : FIXES_OFF };
}

/** How many checks stand each way. */
export function tally(checks: readonly { readonly state: CheckState }[]): Record<CheckState, number> {
  const n = { ok: 0, few: 0, off: 0, over: 0 };
  for (const c of checks) n[c.state]++;
  return n;
}

/** Checks worst first, then by what they cost. */
export function worstFirst<T extends { readonly state: CheckState; readonly ms: number }>(checks: readonly T[]): T[] {
  return [...checks].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || b.ms - a.ms);
}
