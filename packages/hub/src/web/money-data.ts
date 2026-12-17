/**
 * What the Money room reads (VAN-5048 point 4) beside Agent spend and Model
 * use, each from the store that keeps it: the hub model's cost split from
 * Sprout's (ai_use), what job runs cost (the catalog's meter), every
 * budget an admin or a steward set with what is used of it now (model
 * limits, agent and house caps, install budgets, load budgets, initiative
 * budgets), and the agent runs that ended with no cost, by agent.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels } from '../auth/agents.ts';
import { liveSpent, standings, subjectKey, type Standing, type Subject } from '../tracking/budget.ts';
import { acts } from '../models/agent-acts.ts';
import type { Config } from '../config.ts';
import { addMonths, monthKey, monthStart } from '../day.ts';
import { orgLimits, personLimits, type OrgLimits, type PersonLimits } from '../revise/limits.ts';
import { jobSettings, liveInstalls } from '../jobs/install.ts';
import { metered } from '../jobs/view.ts';
import type { InstallBudget } from '../jobs/budget.ts';
import { findItem } from '../tracking/access.ts';
import { moneyOf } from '../money/outcome.ts';

/** A budget on an agent, a routine, a person's agents, or the house, with its name and what is used of it now. */
export interface CapFacts {
  readonly name: string;
  readonly whose: 'agent' | 'routine' | 'person' | 'house';
  readonly standing: Standing;
}

export interface InstallFacts {
  readonly template: string;
  readonly workspace: string;
  readonly budget: InstallBudget;
  readonly spent: number;
}

export interface OutcomeFacts {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly amount: number;
  readonly currency: string;
  readonly spent: number;
}

/** An agent whose runs this month ended without a cost: how many, the last, and the item it worked last. */
export interface UnpricedAgent {
  readonly agent: string;
  readonly runs: number;
  readonly at: Date;
  readonly key: string;
  readonly href: string;
  readonly people: readonly string[];
}

export interface MoneyFacts {
  /** YYYY-MM. */
  readonly month: string;
  /** What the hub's own model cost this month, in US dollars, without Sprout's turns, and Sprout's turns apart. */
  readonly model: { readonly usd: number; readonly sprout: number };
  /** Job runs this month, in US dollars, from the catalog's meter; null with no catalog. */
  readonly jobs: { readonly usd: number; readonly unpriced: number; readonly cap: number | null; readonly installs: readonly InstallFacts[] } | null;
  readonly caps: readonly CapFacts[];
  /** What every agent run spent in the month, in US dollars, from its own spend reports (VAN-3200), and how many runs. */
  readonly agents: { readonly usd: number; readonly runs: number };
  readonly outcomes: readonly OutcomeFacts[];
  readonly unpriced: readonly UnpricedAgent[];
  /** The model's limits now, and what the whole organization and each person spent of them this month. */
  readonly limits: { readonly org: OrgLimits; readonly own: readonly PersonLimits[]; readonly total: number; readonly people: readonly { readonly id: string; readonly name: string; readonly usd: number }[] };
}

/** The most initiative budgets read, each a forecast of its own. */
const OUTCOMES = 40;

export async function moneyFacts(ctx: AppContext, config: Config, p: Principal, month: Date): Promise<MoneyFacts> {
  const db = ctx.dbRead;
  const end = addMonths(month, 1);
  const key = monthKey(month);
  const now = monthStart(new Date());
  const [model, jobs, caps, outcomes, unpriced, org, own, spentNow, agents] = await Promise.all([
    db.query<{ sprout: boolean; usd: string }>("select kind = 'sprout' as sprout, coalesce(sum(cost_usd), 0)::text as usd from ai_use where org_id = $1 and created_at >= $2 and created_at < $3 group by 1", [p.orgId, month, end]),
    jobsFacts(ctx, p.orgId, key),
    capsFacts(ctx, p.orgId),
    outcomeFacts(ctx, p),
    unpricedFacts(ctx, p.orgId, month, end),
    orgLimits(db, config, p.orgId),
    personLimits(db, p.orgId),
    db.query<{ id: string; name: string; usd: string }>(
      'select r.user_id as id, coalesce(lower(u.email), u.display_name, u.subject) as name, sum(r.cost_usd)::text as usd from ai_use r join users u on u.id = r.user_id where r.org_id = $1 and r.created_at >= $2 group by 1, 2 order by 3 desc',
      [p.orgId, now],
    ),
    liveSpent(db, p.orgId, { house: true }, month, end),
  ]);
  return {
    month: key,
    model: { usd: Number(model.find((r) => !r.sprout)?.usd ?? 0), sprout: Number(model.find((r) => r.sprout)?.usd ?? 0) },
    jobs,
    caps,
    agents,
    outcomes,
    unpriced,
    limits: { org, own, total: spentNow.reduce((s, r) => s + Number(r.usd), 0), people: spentNow.map((r) => ({ id: r.id, name: r.name, usd: Number(r.usd) })) },
  };
}

async function jobsFacts(ctx: AppContext, orgId: string, month: string): Promise<MoneyFacts['jobs']> {
  const [read, settings] = await Promise.all([metered(ctx, orgId, (await liveInstalls(ctx.db, orgId)).filter((i) => i.mode !== 'live')), jobSettings(ctx.db, orgId)]);
  if (!read.catalog) return null;
  const now = monthKey(new Date()) === month;
  const of = (m: (typeof read.installs)[number]['meter']): number => m?.months.find((x) => x.month === month)?.spent ?? (now ? (m?.month ?? 0) : 0);
  return {
    usd: read.installs.reduce((s, i) => s + of(i.meter), 0),
    unpriced: read.installs.reduce((s, i) => s + (i.meter?.unpriced ?? 0), 0),
    cap: settings.cap,
    installs: read.installs.filter((i) => i.budget).map((i) => ({ template: i.template, workspace: i.workspace, budget: i.budget!, spent: i.spent ?? 0 })),
  };
}

async function capsFacts(ctx: AppContext, orgId: string): Promise<CapFacts[]> {
  const rows = await ctx.dbRead.query<{ subject: string }>('select distinct subject from budgets where org_id = $1', [orgId]);
  const subjects: Subject[] = rows.map((r) => (r.subject.startsWith('agent:') ? { agent: r.subject.slice(6) } : r.subject.startsWith('routine:') ? { routine: r.subject.slice(8) } : r.subject.startsWith('person:') ? { person: r.subject.slice(7) } : { house: true }));
  const people = subjects.flatMap((s) => ('person' in s ? [s.person] : []));
  const [held, agents, names] = await Promise.all([
    standings(ctx.dbRead, orgId, subjects),
    agentLabels(ctx.dbRead, subjects.flatMap((s) => ('agent' in s ? [s.agent] : []))),
    people.length ? ctx.dbRead.query<{ id: string; name: string }>('select id, coalesce(lower(email), display_name, subject) as name from users where id = any($1::text[])', [people]) : Promise.resolve([]),
  ]);
  const person = new Map(names.map((n) => [n.id, n.name]));
  const order = { house: 0, person: 1, agent: 2, routine: 3 } as const;
  return held
    .map((s): CapFacts => {
      const sub = s.budget.subject;
      return 'house' in sub ? { name: 'Every agent in the house', whose: 'house', standing: s } : 'person' in sub ? { name: `${person.get(sub.person) ?? 'A person'}'s agents`, whose: 'person', standing: s } : 'agent' in sub ? { name: agents.get(sub.agent) ?? 'An agent', whose: 'agent', standing: s } : { name: `Routine ${subjectKey(sub).slice(8)}`, whose: 'routine', standing: s };
    })
    .sort((a, b) => order[a.whose] - order[b.whose] || a.name.localeCompare(b.name));
}

async function outcomeFacts(ctx: AppContext, p: Principal): Promise<OutcomeFacts[]> {
  const rows = await ctx.dbRead.query<{ key: string; title: string; slug: string; amount: string; currency: string }>(
    `select i.key, i.title, w.slug, b.amount::text, b.currency from outcome_budgets b join items i on i.id = b.item_id join workspaces w on w.id = i.workspace_id and w.disabled_at is null
      where b.org_id = $1 order by i.key limit ${OUTCOMES}`,
    [p.orgId],
  );
  const out: OutcomeFacts[] = [];
  for (const r of rows) {
    const f = await findItem(ctx, p, r.key);
    const v = await moneyOf(ctx, p, f.item, f.kind.definition);
    out.push({ key: r.key, title: r.title, href: `/w/${encodeURIComponent(r.slug)}/work/${encodeURIComponent(r.key)}`, amount: Number(r.amount), currency: r.currency, spent: v?.spent ?? 0 });
  }
  return out;
}

async function unpricedFacts(ctx: AppContext, orgId: string, from: Date, to: Date): Promise<UnpricedAgent[]> {
  const rows = await ctx.dbRead.query<{ agent_id: string | null; n: number; at: Date; key: string; slug: string; people: string[] | null }>(
    `select a.agent_id, count(*)::int as n, max(a.at) as at,
            (array_agg(i.key order by a.at desc))[1] as key, (array_agg(w.slug order by a.at desc))[1] as slug,
            array_agg(distinct coalesce(lower(u.email), u.display_name, u.subject)) filter (where u.id is not null) as people
       from ${acts('$1')} a join items i on i.id = a.item_id join workspaces w on w.id = i.workspace_id left join users u on u.id = a.actor_id
      where a.type = 'ran' and not a.priced and a.at >= $2 and a.at < $3 and not exists (select 1 from run_spend x where x.org_id = $1 and x.run = a.run)
      group by 1 order by 2 desc, 3 desc limit 50`,
    [orgId, from, to],
  );
  const labels = await agentLabels(ctx.dbRead, rows.map((r) => r.agent_id));
  return rows.map((r) => ({ agent: r.agent_id ? (labels.get(r.agent_id) ?? 'An agent') : 'Work with no agent named', runs: r.n, at: new Date(r.at), key: r.key, href: `/w/${encodeURIComponent(r.slug)}/work/${encodeURIComponent(r.key)}`, people: r.people ?? [] }));
}
