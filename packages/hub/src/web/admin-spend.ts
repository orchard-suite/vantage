/**
 * Agent spend, in the Money room at /admin/money, as a model the app draws: what agent runs
 * cost, month by month, then one month by agent, by space, and by person,
 * from the costs runs report (admin-spend-data.ts), with each agent's
 * budgets and what is used of them, and the limits an admin keeps: the
 * house's cap and each person's. The hub model's own tokens and limits are
 * Model use.
 */
import type { LimitNow, SpendLine, SpendView } from './admin-spend-data.ts';
import { money, monthName, type Money } from './spend-words.ts';
import { plural } from './library.ts';

/** A month's bar: its amount, its height against the fullest month, and where it leads. */
export interface MonthBar {
  readonly month: string;
  readonly label: string;
  readonly value: string;
  readonly pct: number;
  readonly href: string;
  readonly aria: string;
  readonly current: boolean;
}

/** One line of a spend table; `id` is the agent's id, the space's slug, or the person's id. */
export interface SpendRow {
  readonly id: string;
  readonly name: string;
  readonly detail?: string;
  readonly budgets: readonly { readonly text: string; readonly reached: boolean }[];
  readonly spent: string;
  readonly pct: number;
  readonly runs: string;
}

/** A limit to read and change: what is used of it this month, and its amount, empty for none. */
export interface LimitLine {
  readonly used: string;
  readonly over: boolean;
  readonly amount: number | null;
  readonly currency: string;
}

export interface AdminSpendModel {
  readonly range: number;
  readonly month: string;
  readonly months: { readonly bars: readonly MonthBar[]; readonly total: string; readonly others?: string };
  readonly note: string;
  readonly none: string;
  readonly byAgent: readonly SpendRow[];
  readonly bySpace: readonly SpendRow[];
  readonly byPerson: readonly SpendRow[];
  readonly limits: { readonly house: LimitLine; readonly people: readonly ({ readonly id: string; readonly name: string } & LimitLine)[] };
}

/** The currency most of the money was spent in; the bars draw it, and the rest are named under them. */
function mainCurrency(v: SpendView): string | undefined {
  const sum = new Map<string, number>();
  for (const m of v.months) for (const s of m.spent) sum.set(s.currency, (sum.get(s.currency) ?? 0) + s.amount);
  return [...sum].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function months(v: SpendView, range: number, currency: string | undefined): AdminSpendModel['months'] {
  const amount = (x: (typeof v.months)[number]): number => x.spent.find((s) => s.currency === currency)?.amount ?? 0;
  const top = Math.max(0, ...v.months.map(amount));
  const others = [...new Set(v.months.flatMap((x) => x.spent.map((s) => s.currency)))].filter((c) => c !== currency);
  const total = currency ? v.months.reduce((s, x) => s + amount(x), 0) : 0;
  return {
    bars: v.months.map((x) => {
      const a = amount(x);
      return {
        month: x.month,
        label: monthName(x.month),
        value: currency && a ? money({ currency, amount: a }) : '',
        pct: top ? Number(((a / top) * 100).toFixed(1)) : 0,
        href: `?months=${range}&month=${x.month}`,
        aria: `${monthName(x.month, true)}: ${currency ? money({ currency, amount: a }) : 'nothing'}, ${plural(x.runs, 'priced run')}`,
        current: x.month === v.month,
      };
    }),
    total: currency ? `${money({ currency, amount: total })} in ${plural(v.months.length, 'month')}` : 'No agent has reported a cost yet',
    ...(others.length ? { others: `Runs also reported costs in ${others.join(', ')}, listed in the tables below.` } : {}),
  };
}

function rows(lines: readonly SpendLine[]): SpendRow[] {
  const top = Math.max(0, ...lines.map((l) => l.amount));
  return lines.map((l) => ({ id: l.id, name: l.name, ...(l.detail ? { detail: l.detail } : {}), budgets: (l.budgets ?? []).map((b) => ({ text: `Budget ${b.text}`, reached: b.reached })), spent: money(l), pct: top ? Number(((l.amount / top) * 100).toFixed(1)) : 0, runs: plural(l.runs, 'run') }));
}

/** What is used of a limit this month, in words. */
function limitLine(l: LimitNow | undefined, spentNow: Money | undefined, currency: string): LimitLine {
  if (!l) return { used: spentNow ? `${money(spentNow)} this month, no limit` : 'No limit', over: false, amount: null, currency };
  return { used: `${money({ currency: l.currency, amount: l.used })} of ${money({ currency: l.currency, amount: l.amount })} this month${l.reached ? ', reached' : ''}`, over: l.reached, amount: l.amount, currency: l.currency };
}

export function adminSpendModel(v: SpendView, range: number): AdminSpendModel {
  const currency = mainCurrency(v);
  const cur = currency ?? 'USD';
  const spentBy = new Map(v.byPerson.map((x) => [x.id, x] as const));
  const houseNow = currency ? v.months.find((x) => x.month === v.month)?.spent.find((s) => s.currency === currency) : undefined;
  return {
    range,
    month: monthName(v.month, true),
    months: months(v, range, currency),
    note: v.unpriced ? `: ${plural(v.unpriced, 'run')} ended without reporting a cost, so they are not counted.` : '.',
    none: `No agent work in ${monthName(v.month, true)} reported what it cost.`,
    byAgent: rows(v.byAgent),
    bySpace: rows(v.bySpace),
    byPerson: rows(v.byPerson),
    limits: {
      house: limitLine(v.limits.house, houseNow, cur),
      people: v.limits.people.map((x) => {
        const own = spentBy.get(x.id);
        return { id: x.id, name: x.name, ...limitLine(x.limit, own ? { currency: own.currency, amount: own.amount } : undefined, cur) };
      }),
    },
  };
}
