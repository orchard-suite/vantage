/**
 * What agents spent, from what the hub records: each run that reports its
 * cost when it ends (an item's `ran` event, VAN-3074) names its agent, the
 * person it acted for, and the item, so its space. Summed by month for the
 * trend, and by agent, by space, and by person for one month. Months are
 * the estate's, in TIME_ZONE. Costs keep their currency; nothing converts.
 * An agent with budgets (VAN-3054) shows each, with what is used of it in
 * its window now.
 */
import type { Db } from '../db/db.ts';
import { agentLabels } from '../auth/agents.ts';
import { reachedText, standings, type Standing } from '../tracking/budget.ts';
import { addMonths, monthKey, monthStart, timeZone } from '../day.ts';

export interface Money {
  readonly currency: string;
  readonly amount: number;
}

export interface SpendLine {
  /** The agent's id, the workspace's slug, or the person's id. */
  readonly id: string;
  readonly name: string;
  /** Who an agent's runs were for, by address; the space a person's runs were in is not kept here. */
  readonly detail: string;
  readonly currency: string;
  readonly amount: number;
  readonly runs: number;
  /** An agent's budgets now, each in words (`20 USD this month, and 4.99 USD is used`), and whether it is reached. */
  readonly budgets?: readonly { readonly text: string; readonly reached: boolean }[];
}

export interface SpendView {
  /** The month the lines read, YYYY-MM. */
  readonly month: string;
  /** Every month of the range, oldest first, YYYY-MM, with what was spent in each currency. */
  readonly months: readonly { readonly month: string; readonly spent: readonly Money[]; readonly runs: number }[];
  readonly byAgent: readonly SpendLine[];
  readonly bySpace: readonly SpendLine[];
  readonly byPerson: readonly SpendLine[];
  /** Runs that ended this month without saying what they cost. */
  readonly unpriced: number;
  /** The house's cap on every agent together and each person's limit on all their agents, a month each, with what is used of it now. */
  readonly limits: Limits;
}

/** One money limit a month, and what is used of it in this month. */
export interface LimitNow {
  readonly amount: number;
  readonly currency: string;
  readonly used: number;
  readonly reached: boolean;
}

export interface Limits {
  readonly house?: LimitNow;
  /** Everyone whose agents ran this month or who has a limit, by name: their limit when they have one. */
  readonly people: readonly { readonly id: string; readonly name: string; readonly limit?: LimitNow }[];
}

/** The limits an admin keeps on agents, read with what each used this month. */
export async function limitsNow(db: Db, orgId: string, alsoPeople: readonly { readonly id: string; readonly name: string }[], now = new Date()): Promise<Limits> {
  const limited = await db.query<{ id: string; name: string }>("select u.id, coalesce(lower(u.email), u.display_name, u.subject) as name from budgets b join users u on u.id = substr(b.subject, 8) where b.org_id = $1 and b.subject like 'person:%' and b.measure = 'money'", [orgId]);
  const people = new Map([...alsoPeople, ...limited].map((x) => [x.id, x.name]));
  const held = await standings(db, orgId, [{ house: true }, ...[...people.keys()].map((person) => ({ person }))], now);
  const of = (s: Standing | undefined): LimitNow | undefined => (s && s.budget.measure === 'money' && s.budget.span === 'month' ? { amount: s.budget.amount, currency: s.budget.currency ?? 'USD', used: s.spent, reached: s.reached } : undefined);
  const house = of(held.find((s) => 'house' in s.budget.subject && s.budget.measure === 'money'));
  return {
    ...(house ? { house } : {}),
    people: [...people].map(([id, name]) => {
      const limit = of(held.find((s) => 'person' in s.budget.subject && s.budget.subject.person === id && s.budget.measure === 'money'));
      return { id, name, ...(limit ? { limit } : {}) };
    }).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

interface Row {
  month: string;
  currency: string;
  amount: string;
  runs: number;
  agent_id: string | null;
  actor_id: string | null;
  workspace: string;
  workspace_name: string;
  person: string | null;
}

/** The spend of `months` months up to and with `month` (the current one when absent). */
export async function spendView(db: Db, orgId: string, months: number, month?: Date, now = new Date()): Promise<SpendView> {
  const last = month ?? monthStart(now);
  const first = addMonths(last, -(months - 1));
  const end = addMonths(last, 1);
  const rows = await db.query<Row>(
    `select to_char(e.at at time zone $2, 'YYYY-MM') as month, e.data -> 'run' -> 'cost' ->> 'currency' as currency,
            sum((e.data -> 'run' -> 'cost' ->> 'amount')::numeric)::text as amount, count(*)::int as runs,
            e.agent_id, e.actor_id, w.slug as workspace, w.name as workspace_name, coalesce(lower(u.email), u.display_name, u.subject) as person
       from item_events e join item_kinds k on k.id = e.kind_id join workspaces w on w.id = k.workspace_id left join users u on u.id = e.actor_id
      where e.org_id = $1 and e.type = 'ran' and e.data -> 'run' ? 'cost' and e.at >= $3 and e.at < $4
      group by 1, 2, 5, 6, 7, 8, 9`,
    [orgId, timeZone(), first, end],
  );
  const key = monthKey(last);
  const unpriced = await db.query<{ n: number }>("select count(*)::int as n from item_events where org_id = $1 and type = 'ran' and not (data -> 'run' ? 'cost') and at >= $2 and at < $3", [orgId, last, end]);
  const keys = Array.from({ length: months }, (_, i) => monthKey(addMonths(first, i)));
  const monthsOut = keys.map((m) => {
    const here = rows.filter((r) => r.month === m);
    const spent = new Map<string, number>();
    for (const r of here) spent.set(r.currency, (spent.get(r.currency) ?? 0) + Number(r.amount));
    return { month: m, spent: [...spent].map(([currency, amount]) => ({ currency, amount })), runs: here.reduce((s, r) => s + r.runs, 0) };
  });
  const now$ = rows.filter((r) => r.month === key);
  const labels = await agentLabels(db, now$.map((r) => r.agent_id));
  const group = (id: (r: Row) => string | null, name: (r: Row) => string, detail: (r: Row) => string): SpendLine[] => {
    const out = new Map<string, { name: string; details: Set<string>; currency: string; amount: number; runs: number }>();
    for (const r of now$) {
      const k = id(r);
      if (!k) continue;
      const at = `${k}\n${r.currency}`;
      const g = out.get(at) ?? out.set(at, { name: name(r), details: new Set(), currency: r.currency, amount: 0, runs: 0 }).get(at)!;
      g.amount += Number(r.amount);
      g.runs += r.runs;
      const d = detail(r);
      if (d) g.details.add(d);
    }
    return [...out].map(([at, g]) => ({ id: at.split('\n')[0]!, name: g.name, detail: [...g.details].join(', '), currency: g.currency, amount: g.amount, runs: g.runs })).sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  };
  const agents = group((r) => r.agent_id, (r) => labels.get(r.agent_id ?? '') ?? 'An agent', (r) => r.person ?? '');
  const held = await standings(db, orgId, [...new Set(agents.map((a) => a.id))].map((agent) => ({ agent })), now);
  const budgetsOf = (id: string): Standing[] => held.filter((s) => 'agent' in s.budget.subject && s.budget.subject.agent === id);
  const byPerson = group((r) => r.actor_id, (r) => r.person ?? 'A person', () => '');
  return {
    month: key,
    months: monthsOut,
    byAgent: agents.map((a) => {
      const own = budgetsOf(a.id);
      return own.length ? { ...a, budgets: own.map((s) => ({ text: reachedText(s), reached: s.reached })) } : a;
    }),
    bySpace: group((r) => r.workspace, (r) => r.workspace_name, () => ''),
    byPerson,
    unpriced: unpriced[0]?.n ?? 0,
    limits: await limitsNow(db, orgId, byPerson.map((x) => ({ id: x.id, name: x.name })), now),
  };
}
