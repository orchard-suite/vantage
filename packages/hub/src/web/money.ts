/**
 * Every limit on AI money with what it counts (VAN-5074), the head a page
 * about a month of money wears, and the month's days as CSV: what the
 * gateway counted, what computers sent Tally, and what agents reported,
 * three counts side by side, never added (ORC-4016). The month itself is
 * read on the Control room (VAN-5048).
 */
import type { MoneyFacts } from './money-data.ts';
import { spaceTable, type SpaceTable } from './builder-limits.ts';
import { addMonths, monthKey, monthStart } from '../day.ts';
import { fullMonth, linesOf, monthDays, whole } from './money-days.ts';

export interface Notice {
  readonly bold: string;
  readonly line: string;
  readonly link?: { readonly label: string; readonly href: string };
}

export type LimitId = 'house' | 'spaces' | 'people' | 'ai-person' | 'ai-org' | 'builders';

export interface LimitRow {
  readonly id: LimitId;
  readonly name: string;
  readonly value: string;
  readonly warn?: boolean;
  readonly sub: string;
  readonly act: string;
}

/** What the limit editors start from and save to. */
export interface LimitsModel {
  readonly rows: readonly LimitRow[];
  readonly house: { readonly amount: number | null; readonly currency: string };
  readonly spaces: SpaceTable;
  readonly people: readonly { readonly id: string; readonly name: string; readonly amount: number; readonly currency: string }[];
  readonly ai: {
    readonly dailyUsd: number | null;
    readonly monthlyUsd: number | null;
    readonly orgMonthlyUsd: number | null;
    readonly own: readonly { readonly id: string; readonly name: string; readonly dailyUsd: number | null | undefined; readonly monthlyUsd: number | null | undefined; readonly blocked: boolean; readonly line: string }[];
  };
  readonly builders?: { readonly scope: string; readonly value: number | null };
  readonly everyone: readonly { readonly id: string; readonly name: string }[];
}

/** The month shown, the months to pick from, and the page's CSV. */
export interface MoneyHead {
  readonly month: string;
  readonly months: readonly { readonly key: string; readonly label: string }[];
  readonly csv: string;
}

const per = (span: string): string => (span === 'day' ? 'a day' : span === 'week' ? 'a week' : 'a month');

export function limitsOf(f: MoneyFacts): LimitsModel {
  const name = new Map(f.members.map((m) => [m.id, m.name]));
  const a = f.ai.org;
  const lines = [a.dailyUsd !== null ? `${whole(a.dailyUsd)} a day` : '', a.monthlyUsd !== null ? `${whole(a.monthlyUsd)} a month` : ''].filter(Boolean);
  const caps = f.personCaps.map((c) => ({ ...c, name: name.get(c.id) ?? 'A person' })).sort((x, y) => x.name.localeCompare(y.name));
  const rows: LimitRow[] = [
    { id: 'house', name: 'Agent spend, whole company', value: f.house ? `${whole(f.house.amount)} ${per(f.house.span)}` : 'No cap', ...(f.house ? {} : { warn: true }), sub: `Counts agent work that reports a cost: ${whole(f.reported)} this month.`, act: f.house ? 'Change' : 'Set a cap' },
    { id: 'spaces', name: 'Builder spend, each space', value: spacesValue(f), sub: 'Counts builders on any computer. A space with no limit of its own gets the first line.', act: 'Change' },
    { id: 'people', name: 'Agent spend, each person', value: caps.length ? `${caps.length} ${caps.length === 1 ? 'person has' : 'people have'} a line` : 'No limit', sub: 'One person can be given a lower line.', act: caps.length ? 'Change' : 'Add a person' },
    { id: 'ai-person', name: 'Hub AI, each person', value: lines.length ? lines.join(', ') : 'No limit', sub: `Counts Sprout on any computer, and small helpers: ${whole(f.ai.usd)} this month.`, act: 'Change' },
    { id: 'ai-org', name: 'Hub AI, whole company', value: a.orgMonthlyUsd !== null ? `${whole(a.orgMonthlyUsd)} a month` : 'No limit', sub: a.orgMonthlyUsd !== null ? `Same count, everyone together: ${whole(f.ai.usd)} of ${whole(a.orgMonthlyUsd)}.` : `Same count, everyone together: ${whole(f.ai.usd)} this month.`, act: 'Change' },
    ...(f.builders ? [{ id: 'builders' as const, name: 'Builders at once', value: f.builders.value === null ? 'No limit' : String(f.builders.value), sub: 'Agents building at the same time.', act: 'Change' }] : []),
  ];
  return {
    rows,
    house: { amount: f.house?.amount ?? null, currency: f.house?.currency ?? 'USD' },
    spaces: spaceTable({ ...f.spaces, spaces: f.spaces.all }),
    people: caps,
    ai: {
      dailyUsd: a.dailyUsd,
      monthlyUsd: a.monthlyUsd,
      orgMonthlyUsd: a.orgMonthlyUsd,
      own: f.ai.own.map((o) => ({ id: o.userId, name: name.get(o.userId) ?? o.name, dailyUsd: o.dailyUsd, monthlyUsd: o.monthlyUsd, blocked: o.blocked, line: o.blocked ? 'Blocked' : ownLine(o.dailyUsd, o.monthlyUsd) })),
    },
    ...(f.builders ? { builders: f.builders } : {}),
    everyone: f.members.map((m) => ({ id: m.id, name: m.name })),
  };
}

/** The limits every workspace gets, or how many have their own. */
function spacesValue(f: MoneyFacts): string {
  const { every, own } = f.spaces.limits;
  if (own.size) return `${own.size} ${own.size === 1 ? 'space has its' : 'spaces have their'} own`;
  const all = [every.day !== undefined ? `${whole(every.day)} a day` : '', every.month !== undefined ? `${whole(every.month)} a month` : ''].filter(Boolean);
  return all.length ? all.join(', ') : 'No limit';
}

function ownLine(day: number | null | undefined, month: number | null | undefined): string {
  const say = (v: number | null | undefined, unit: 'day' | 'month'): string => (v == null ? `the usual ${unit === 'day' ? 'daily' : 'monthly'} limit` : `${whole(v)} a ${unit}`);
  return `${say(day, 'day')}, ${say(month, 'month')}`;
}

/** A money page's head: the month, the twelve months to pick from, and its CSV. */
export function moneyHead(month: string, now: Date, csv: string): MoneyHead {
  return { month, months: Array.from({ length: 12 }, (_, i) => monthKey(addMonths(monthStart(now), -i))).map((key) => ({ key, label: fullMonth(key, true) })), csv };
}

/** A cell as CSV: quoted when it must be, and never read as a formula. */
export const cell = (s: string): string => {
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

/**
 * Each person's and app's days as CSV: what the gateway counted (empty with
 * no gateway), what their machines sent Tally (empty when Tally's machine
 * counts are not read, and for an app), what was reported, and their runs.
 */
export function moneyCsv(f: MoneyFacts): string {
  const { shown } = monthDays(f.month, f.today);
  const g = f.gateway;
  const mc = f.machines;
  const lines = linesOf(f, g.state === 'read' ? g.keys : [], mc.state === 'read' ? mc.value : []);
  const out = ['who,kind,day,used_usd,machines_usd,reported_usd,runs,runs_with_cost,runs_without_instructions'];
  for (const l of lines)
    for (const d of shown) {
      const used = l.used.get(d) ?? 0;
      const mach = l.mach.get(d) ?? 0;
      const rep = l.rep.get(d) ?? 0;
      const r = l.runs.get(d);
      if (!used && !mach && !rep && !r) continue;
      out.push([cell(l.name), l.app ? 'app' : 'person', d, g.state === 'read' ? used.toFixed(2) : '', mc.state === 'read' && !l.app ? mach.toFixed(2) : '', rep.toFixed(2), String(r?.runs ?? 0), String(r?.priced ?? 0), String(r?.unstacked ?? 0)].join(','));
    }
  return `${out.join('\n')}\n`;
}
