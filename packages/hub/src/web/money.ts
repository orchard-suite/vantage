/**
 * The Money room's own parts (VAN-5048 point 4), above Agent spend and
 * Model use, which it took in: one total for the month across agents,
 * jobs, Sprout, and the hub's model; every budget the hub keeps as a meter
 * of what is used of it now, by the system that keeps it (model limits,
 * agent and house caps, install budgets, load budgets, outcome budgets);
 * and each agent whose runs ended with no cost, as a defect, because a
 * budget cannot hold what is not priced.
 */
import type { LoadBudgetUse } from './admin-load.ts';
import type { MoneyFacts } from './money-data.ts';
import type { SpendView } from './admin-spend-data.ts';
import { amountText, type Standing } from '../tracking/budget.ts';
import { usd } from '../revise/prices.ts';
import { money, monthName } from './spend-words.ts';
import { plural } from './library.ts';
import { whenSaid } from './admin-load-lists.ts';

export type MoneyTone = 'ok' | 'warn' | 'bad';

/** One of the four things the hub pays for, with its share of the month's total. */
export interface MoneySource {
  readonly id: 'agents' | 'jobs' | 'sprout' | 'model';
  readonly title: string;
  readonly amount: string;
  readonly share: number;
  readonly line: string;
  readonly href: string;
}

/** A budget as a meter: what is used of it now against what it allows. */
export interface Meter {
  readonly name: string;
  readonly detail?: string;
  readonly href?: string;
  readonly used: string;
  readonly pct: number;
  readonly tone: MoneyTone;
}

export interface MeterGroup {
  readonly id: 'model' | 'caps' | 'installs' | 'load' | 'outcomes';
  readonly title: string;
  readonly about: string;
  /** Where its budgets are set. */
  readonly set?: { readonly label: string; readonly href: string };
  readonly meters: readonly Meter[];
  readonly none: string;
}

export interface MoneyModel {
  readonly month: string;
  readonly total: string;
  readonly totalLine: string;
  readonly sources: readonly MoneySource[];
  readonly others?: string;
  readonly budgets: readonly MeterGroup[];
  readonly unpriced: {
    readonly line: string;
    readonly agents: readonly { readonly agent: string; readonly runs: string; readonly last: string; readonly key: string; readonly href: string; readonly people: string }[];
  };
}

/** A share of a whole past which a meter warns. */
const NEAR = 0.8;

function meter(used: number, of: number, reached = used >= of): Pick<Meter, 'pct' | 'tone'> {
  const share = of > 0 ? used / of : used > 0 ? 1 : 0;
  return { pct: Math.round(Math.min(1, share) * 1000) / 10, tone: reached ? 'bad' : share >= NEAR ? 'warn' : 'ok' };
}

function capMeter(name: string, s: Standing): Meter {
  const b = s.budget;
  const span = b.span === 'day' ? 'today' : b.span === 'week' ? 'this week' : 'this month';
  return { name, used: `${amountText(b.measure, s.spent, b.currency)} of ${amountText(b.measure, b.amount, b.currency)} ${span}`, ...meter(s.spent, b.amount, s.reached) };
}

function modelGroup(f: MoneyFacts): MeterGroup {
  const { org, own, total, people } = f.limits;
  const ownBy = new Map(own.map((o) => [o.userId, o]));
  const spent = new Map(people.map((x) => [x.id, x]));
  const ids = [...new Set([...people.map((x) => x.id), ...own.map((o) => o.userId)])];
  const meters: Meter[] = [];
  if (org.orgMonthlyUsd !== null) meters.push({ name: 'The whole organization', used: `${usd(total)} of ${usd(org.orgMonthlyUsd)} this month`, ...meter(total, org.orgMonthlyUsd) });
  for (const id of ids) {
    const o = ownBy.get(id);
    const name = spent.get(id)?.name ?? o?.name ?? 'A person';
    const used = spent.get(id)?.usd ?? 0;
    if (o?.blocked) {
      meters.push({ name, detail: 'Blocked', used: `${usd(used)} this month`, pct: 100, tone: 'bad' });
      continue;
    }
    const cap = o?.monthlyUsd !== undefined ? o.monthlyUsd : org.monthlyUsd;
    if (cap === null || cap === undefined) continue;
    meters.push({ name, ...(o?.monthlyUsd !== undefined ? { detail: 'Own limit' } : {}), used: `${usd(used)} of ${usd(cap)} this month`, ...meter(used, cap) });
  }
  return { id: 'model', title: 'Model limits', about: "The hub model's monthly limits, for the organization and each person who used it.", set: { label: 'Set in Model use', href: '#mu' }, meters, none: 'No monthly limit is set on the hub model.' };
}

function installGroup(f: MoneyFacts): MeterGroup {
  const j = f.jobs;
  const meters: Meter[] = [
    ...(j && j.cap !== null ? [{ name: 'Every job together', used: `${usd(j.usd)} of ${usd(j.cap)} this month`, ...meter(j.usd, j.cap) }] : []),
    ...(j?.installs ?? []).map((i) => ({ name: i.template, detail: i.workspace, used: `${usd(i.spent)} of ${usd(i.budget.amount)} in the last ${i.budget.per}`, ...meter(i.spent, i.budget.amount) })),
  ];
  return { id: 'installs', title: 'Job budgets', about: "The cap on every job, and each install's own budget over its window.", set: { label: 'Set in Jobs', href: '/admin/jobs' }, meters, none: j ? 'No job has a budget.' : 'No catalog meters the jobs.' };
}

function loadGroup(load: readonly LoadBudgetUse[]): MeterGroup {
  const unit = (k: LoadBudgetUse['kind']): string => (k === 'calls' ? 'calls this hour' : k === 'changes' ? 'changes this hour' : 'items');
  const word = (k: LoadBudgetUse['kind']): string => (k === 'calls' ? 'Calls' : k === 'changes' ? 'Changes' : 'Items');
  const meters = load.map((b): Meter => {
    const of = b.limit ?? b.warn ?? 0;
    const used = b.used ?? 0;
    return { name: `${word(b.kind)}: ${b.label}`, used: b.used === null ? 'Not counted yet' : `${used.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} ${unit(b.kind)}${b.limit === null ? ', a warning only' : ''}`, pct: meter(used, of).pct, tone: b.limit !== null && used >= b.limit ? 'bad' : b.warn !== null && used >= b.warn ? 'warn' : 'ok' };
  });
  return { id: 'load', title: 'Load budgets', about: 'What a caller, a source, or a space may use of the hub before it warns or refuses.', set: { label: 'Set in Health', href: '/admin/health#budgets' }, meters, none: 'No load budget is set.' };
}

function outcomeGroup(f: MoneyFacts): MeterGroup {
  const meters = f.outcomes.map((o): Meter => ({ name: o.key, detail: o.title, href: o.href, used: `${money({ currency: o.currency, amount: o.spent })} of ${money({ currency: o.currency, amount: o.amount })}`, ...meter(o.spent, o.amount) }));
  return { id: 'outcomes', title: 'Initiative budgets', about: "Each initiative against what its hours and runs spent so far. Each is set on its initiative's page.", meters, none: 'No initiative has a budget.' };
}

export function moneyModel(f: MoneyFacts, spend: SpendView, load: readonly LoadBudgetUse[], zone: string): MoneyModel {
  const agents = spend.months.find((m) => m.month === f.month);
  const agentUsd = agents?.spent.find((s) => s.currency === 'USD')?.amount ?? 0;
  const others = (agents?.spent ?? []).filter((s) => s.currency !== 'USD');
  const parts: readonly (Omit<MoneySource, 'amount' | 'share'> & { readonly n: number })[] = [
    { id: 'agents', title: 'Agents', n: agentUsd, line: `${plural(agents?.runs ?? 0, 'priced piece', 'priced pieces')} of work on items`, href: '#spend' },
    { id: 'jobs', title: 'Jobs', n: f.jobs?.usd ?? 0, line: f.jobs ? 'Runs of installed jobs, as the catalog meters them' : 'No catalog meters the jobs', href: '/admin/jobs' },
    { id: 'sprout', title: 'Sprout', n: f.model.sprout, line: "Sprout's turns, on the hub's key", href: '/admin/sprout' },
    { id: 'model', title: 'The hub model', n: f.model.usd, line: 'Revisions, drawings, and small asks', href: '#mu' },
  ];
  const total = parts.reduce((s, x) => s + x.n, 0);
  const unpricedRuns = f.unpriced.reduce((s, a) => s + a.runs, 0);
  return {
    month: monthName(f.month, true),
    total: usd(total),
    totalLine: `Spent in ${monthName(f.month, true)}, in US dollars, across agents, jobs, Sprout, and the hub model.${unpricedRuns ? ` ${plural(unpricedRuns, 'piece', 'pieces')} of agent work reported no cost, so the total is short.` : ''}`,
    sources: parts.map(({ n, ...x }) => ({ ...x, amount: usd(n), share: total ? Math.round((n / total) * 1000) / 10 : 0 })),
    ...(others.length ? { others: `Agents also reported ${others.map((m) => money(m)).join(' and ')}, which the total leaves out.` } : {}),
    budgets: [
      modelGroup(f),
      { id: 'caps', title: 'Agent and house caps', about: "The house's cap on every agent, each person's on their agents, and each agent's own.", set: { label: 'Set under Limits', href: '#limits' }, meters: f.caps.map((c) => capMeter(c.name, c.standing)), none: 'No agent, person, or house cap is set.' },
      installGroup(f),
      loadGroup(load),
      outcomeGroup(f),
    ],
    unpriced: {
      line: unpricedRuns ? `${plural(unpricedRuns, 'piece', 'pieces')} of work by ${plural(f.unpriced.length, 'agent')} ended in ${monthName(f.month, true)} without saying what they cost. Each agent should report a cost when it finishes a piece of work.` : `All agent work in ${monthName(f.month, true)} reported its cost.`,
      agents: f.unpriced.map((a) => ({ agent: a.agent, runs: plural(a.runs, 'piece of work', 'pieces of work'), last: whenSaid(a.at.toISOString(), zone, 'minute'), key: a.key, href: a.href, people: a.people.join(', ') })),
    },
  };
}
