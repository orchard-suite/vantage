/**
 * What the detectors read from the counted facts (VAN-3081): run spend per
 * scope and week, items that came back after they shipped, and how long
 * asks and approvals waited per scope and week. The analytics view and the
 * dataset tables read the same rows, so an insight and a chart never
 * disagree. Only workspaces in service count.
 */
import type { Db } from '../db/db.ts';
import { addDays } from '../tracking/due.ts';
import { agentLabels } from '../auth/agents.ts';
import { inService } from '../in-service.ts';
import type { CameBack, JobGrades, ScopeSpend, ScopeWaits } from './detector.ts';

/** How many weeks a detector compares, the week under way last. */
export const FACT_WEEKS = 5;
/** How far back an item that came back counts. */
export const CAME_BACK_DAYS = 14;

/** The Monday a day's week starts on. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((d + 6) % 7));
}

/** The first days of the weeks a detector compares, oldest first. */
export const weeksTo = (today: string): string[] => Array.from({ length: FACT_WEEKS }, (_, i) => addDays(weekStart(today), -7 * (FACT_WEEKS - 1 - i)));

const LIVE = inService('f.workspace_id');

export async function spendFacts(db: Db, orgId: string, today: string): Promise<ScopeSpend[]> {
  const weeks = weeksTo(today);
  const rows = await db.query<{ key: string; scope: string | null; day: string; amount: number; currency: string }>(
    `select i.key, f.scope, to_char(f.day, 'YYYY-MM-DD') as day, f.value as amount, f.unit as currency from work_facts f join items i on i.id = f.item_id
      where f.org_id = $1 and f.fact = 'spend' and f.day >= $2::date and ${LIVE}`,
    [orgId, weeks[0]],
  );
  const out = new Map<string, { scope: string | null; currency: string; amounts: number[]; top: Map<string, number> }>();
  for (const r of rows) {
    const week = weeks.indexOf(weekStart(r.day));
    if (week < 0) continue;
    const k = `${r.scope ?? ''}\n${r.currency}`;
    const s = out.get(k) ?? out.set(k, { scope: r.scope, currency: r.currency, amounts: weeks.map(() => 0), top: new Map() }).get(k)!;
    s.amounts[week]! += Number(r.amount);
    if (week === weeks.length - 1) s.top.set(r.key, (s.top.get(r.key) ?? 0) + Number(r.amount));
  }
  return [...out.values()].map((s) => ({ scope: s.scope, currency: s.currency, weeks, amounts: s.amounts, top: [...s.top].sort((a, b) => b[1] - a[1]).map(([key, amount]) => ({ key, amount })) }));
}

export async function cameBackFacts(db: Db, orgId: string, today: string): Promise<CameBack[]> {
  const rows = await db.query<{ key: string; scope: string | null; times: string; last: string; agent_id: string | null }>(
    `select i.key, f.scope, count(*) as times, to_char(max(f.day), 'YYYY-MM-DD') as last, (array_agg(f.agent_id order by f.day desc))[1] as agent_id from work_facts f join items i on i.id = f.item_id
      where f.org_id = $1 and f.fact = 'came-back' and f.day > $2::date and ${LIVE} group by i.key, f.scope order by i.key`,
    [orgId, addDays(today, -CAME_BACK_DAYS)],
  );
  const labels = await agentLabels(db, rows.map((r) => r.agent_id));
  return rows.map((r) => ({ item: r.key, scope: r.scope, times: Number(r.times), last: r.last, agent: r.agent_id ? (labels.get(r.agent_id) ?? 'an agent') : null }));
}

export async function waitFacts(db: Db, orgId: string, today: string): Promise<ScopeWaits[]> {
  const weeks = weeksTo(today);
  const rows = await db.query<{ scope: string | null; recent: boolean; n: string; median: number | null }>(
    `select f.scope, f.day >= $3::date as recent, count(*) as n, percentile_cont(0.5) within group (order by f.value) as median from work_facts f
      where f.org_id = $1 and f.fact in ('ask', 'approval') and f.day >= $2::date and ${LIVE} group by 1, 2`,
    [orgId, weeks[0], weeks[weeks.length - 1]],
  );
  const out = new Map<string | null, { now?: { n: number; median: number }; before?: { n: number; median: number } }>();
  for (const r of rows) {
    const s = out.get(r.scope) ?? out.set(r.scope, {}).get(r.scope)!;
    s[r.recent ? 'now' : 'before'] = { n: Number(r.n), median: Number(r.median ?? 0) };
  }
  return [...out].flatMap(([scope, s]) => (s.now && s.before ? [{ scope, week: weeks[weeks.length - 1]!, now: s.now.median, waits: s.now.n, before: s.before.median, waitsBefore: s.before.n }] : []));
}

/** How many days of grades a detector reads as now, and how many weeks before them it compares with. */
export const GRADE_DAYS = 7;
export const GRADE_WEEKS_BEFORE = 8;

/** Each job Vantage ships that a reviewer graded in the last GRADE_DAYS, with its mean then and over the weeks before. */
export async function gradeFacts(db: Db, orgId: string, today: string): Promise<JobGrades[]> {
  const since = addDays(today, -(GRADE_DAYS - 1));
  const from = addDays(since, -7 * GRADE_WEEKS_BEFORE);
  const rows = await db.query<{ template: string; graded: number; grade: number; before_graded: number; before: number | null }>(
    `select template, count(*) filter (where at >= $2::date)::int as graded, avg(score) filter (where at >= $2::date)::float8 as grade,
            count(*) filter (where at < $2::date)::int as before_graded, avg(score) filter (where at < $2::date)::float8 as before
       from job_grades where org_id = $1 and at >= $3::date group by template having count(*) filter (where at >= $2::date) > 0 order by template`,
    [orgId, since, from],
  );
  return rows.map((r) => ({ template: r.template, since, graded: r.graded, grade: r.grade, before: r.before, beforeGraded: r.before_graded }));
}
