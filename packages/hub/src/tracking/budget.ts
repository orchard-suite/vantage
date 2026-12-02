/**
 * Budgets (VAN-3054): a limit on an agent or a routine, in money, tokens,
 * runs, or items, over a day, a week, or a month in the estate's time zone.
 * An admin also sets a limit for all of one person's agents together, and a
 * cap for the house (every agent in the organization), held the same way.
 * What was spent is read from what runs reported: each run record's cost
 * and tokens, the runs an agent or a routine started, and the items they
 * took. The queue gives no work past a budget, a claim past it is refused,
 * a routine at it does not fire, and the agent's owner is told once in
 * the window.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayStart, instantOf, monthStart, wallOf } from '../day.ts';
import { notifyPerson } from '../notify/notify.ts';
import type { Principal } from '../auth/principal.ts';
import { ROUTINES, routineOfRun } from './routine.ts';

export const MEASURES = ['money', 'tokens', 'runs', 'items'] as const;
export type Measure = (typeof MEASURES)[number];
export const SPANS = ['day', 'week', 'month'] as const;
export type BudgetSpan = (typeof SPANS)[number];

/** What a budget limits: an agent by id, a routine by id, every agent of one person, or every agent in the house. */
export type Subject = { readonly agent: string } | { readonly routine: string } | { readonly person: string } | { readonly house: true };

export const subjectKey = (s: Subject): string => ('agent' in s ? `agent:${s.agent}` : 'routine' in s ? `routine:${s.routine}` : 'person' in s ? `person:${s.person}` : 'house');

export interface Budget {
  readonly subject: Subject;
  readonly measure: Measure;
  readonly amount: number;
  /** The currency a money budget counts in; run costs in another are not counted against it. */
  readonly currency: string | null;
  readonly span: BudgetSpan;
  readonly setBy: string;
  readonly setAt: string;
}

interface Row {
  readonly subject: string;
  readonly measure: Measure;
  readonly amount: string | number;
  readonly currency: string | null;
  readonly span: BudgetSpan;
  readonly set_by: string;
  readonly set_at: Date;
}

const subjectOf = (key: string): Subject => (key.startsWith('agent:') ? { agent: key.slice(6) } : key.startsWith('routine:') ? { routine: key.slice(8) } : key.startsWith('person:') ? { person: key.slice(7) } : { house: true });
const fromRow = (r: Row): Budget => ({ subject: subjectOf(r.subject), measure: r.measure, amount: Number(r.amount), currency: r.currency, span: r.span, setBy: r.set_by, setAt: new Date(r.set_at).toISOString() });

/** The budgets on these subjects. */
export async function budgetsOn(db: Db, orgId: string, subjects: readonly Subject[]): Promise<Budget[]> {
  if (!subjects.length) return [];
  return (await db.query<Row>('select * from budgets where org_id = $1 and subject = any($2::text[]) order by subject, measure', [orgId, subjects.map(subjectKey)])).map(fromRow);
}

/** Sets one budget, or takes it off with an amount of null. */
export async function putBudget(db: Db, orgId: string, b: Omit<Budget, 'setAt'> | { readonly subject: Subject; readonly measure: Measure; readonly amount: null }): Promise<void> {
  if (b.amount === null) await db.query('delete from budgets where org_id = $1 and subject = $2 and measure = $3', [orgId, subjectKey(b.subject), b.measure]);
  else await db.query('insert into budgets (org_id, subject, measure, amount, currency, span, set_by) values ($1, $2, $3, $4, $5, $6, $7) on conflict (org_id, subject, measure) do update set amount = excluded.amount, currency = excluded.currency, span = excluded.span, set_by = excluded.set_by, set_at = now()', [orgId, subjectKey(b.subject), b.measure, b.amount, b.currency, b.span, b.setBy]);
}

/** The first instant of the window `at` falls in: the estate's day, its week from Monday, or its month. */
export function windowStart(span: BudgetSpan, at: Date = new Date()): Date {
  if (span === 'day') return dayStart(at);
  if (span === 'month') return monthStart(at);
  const w = wallOf(at);
  return instantOf(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() - ((w.getUTCDay() + 6) % 7)));
}

/** The item events a subject's runs made: an agent's own, the runs a routine fired, every agent's of one person, or every agent's in the house. */
function eventsOf(s: Subject): string {
  if ('agent' in s) return 'e.agent_id = $2';
  if ('routine' in s) return 'e.run in (select f.run from routine_fires f where f.routine_id = $2 and f.held is null)';
  if ('person' in s) return 'e.agent_id is not null and e.actor_id = $2';
  return 'e.agent_id is not null and e.org_id = $2';
}

/** The id a subject's queries take as $2: the house's is its organization. */
const idOf = (s: Subject, orgId: string): string => ('agent' in s ? s.agent : 'routine' in s ? s.routine : 'person' in s ? s.person : orgId);

/** What a subject spent of one measure since `from`. */
export async function spent(db: Db, orgId: string, b: Pick<Budget, 'subject' | 'measure' | 'currency'>, from: Date): Promise<number> {
  const id = idOf(b.subject, orgId);
  const run = "e.data -> 'run' -> 'cost'";
  let sql: string;
  const params: unknown[] = [orgId, id, from];
  switch (b.measure) {
    case 'money':
      params.push(b.currency ?? '');
      sql = `select coalesce(sum((${run} ->> 'amount')::numeric), 0) as n from item_events e where e.org_id = $1 and e.type = 'ran' and ${eventsOf(b.subject)} and e.at >= $3 and coalesce(${run} ->> 'currency', '') = $4`;
      break;
    case 'tokens':
      sql = `select coalesce(sum((${run} ->> 'tokens')::numeric), 0) as n from item_events e where e.org_id = $1 and e.type = 'ran' and ${eventsOf(b.subject)} and e.at >= $3`;
      break;
    case 'runs':
      sql =
        'agent' in b.subject ? 'select count(*) as n from runs r where r.org_id = $1 and r.agent_id = $2 and r.started_at >= $3'
        : 'routine' in b.subject ? 'select count(*) as n from routine_fires f where f.org_id = $1 and f.routine_id = $2 and f.held is null and f.at >= $3'
        : 'person' in b.subject ? 'select count(*) as n from runs r where r.org_id = $1 and r.user_id = $2 and r.agent_id is not null and r.started_at >= $3'
        : 'select count(*) as n from runs r where r.org_id = $1 and r.org_id = $2 and r.agent_id is not null and r.started_at >= $3';
      break;
    case 'items':
      sql = 'routine' in b.subject ? 'select count(distinct x) as n from routine_fires f, unnest(f.items) x where f.org_id = $1 and f.routine_id = $2 and f.held is null and f.at >= $3' : `select count(distinct e.item_id) as n from item_events e where e.org_id = $1 and e.type = 'claimed' and ${eventsOf(b.subject)} and e.at >= $3`;
      break;
  }
  return Number((await maybe<{ n: string | number }>(db, sql, params))?.n ?? 0);
}

/** One measure in words: `12.5 USD`, `40000 tokens`, `3 runs`, `8 items`. */
export function amountText(measure: Measure, amount: number, currency: string | null): string {
  const n = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return measure === 'money' ? `${n} ${currency ?? ''}`.trim() : `${n} ${measure}`;
}

const SPAN_WORDS: Record<BudgetSpan, string> = { day: 'today', week: 'this week', month: 'this month' };

/** A budget with what was spent of it in its window now. */
export interface Standing {
  readonly budget: Budget;
  readonly spent: number;
  readonly from: Date;
  readonly reached: boolean;
}

/** Each budget on the subjects with what was spent in its window. */
export async function standings(db: Db, orgId: string, subjects: readonly Subject[], at = new Date()): Promise<Standing[]> {
  const out: Standing[] = [];
  for (const b of await budgetsOn(db, orgId, subjects)) {
    const from = windowStart(b.span, at);
    const n = await spent(db, orgId, b, from);
    out.push({ budget: b, spent: n, from, reached: n >= b.amount });
  }
  return out;
}

/** A budget reached, in words: `20 USD this month, and 20.40 USD is spent`. */
export const reachedText = (s: Standing): string => `${amountText(s.budget.measure, s.budget.amount, s.budget.currency)} ${SPAN_WORDS[s.budget.span]}, and ${amountText(s.budget.measure, s.spent, s.budget.currency)} ${s.budget.measure === 'runs' || s.budget.measure === 'items' ? 'are' : 'is'} used`;

/** Whose budget a hit is: the agent's, the routine's, its person's limit for all their agents, or the house's cap. */
export type Whose = 'agent' | 'routine' | 'person' | 'house';

const whoseOf = (s: Subject): Whose => ('agent' in s ? 'agent' : 'routine' in s ? 'routine' : 'person' in s ? 'person' : 'house');

/** The first budget an agent's run has reached: its agent's, the routine's that fired it, its person's limit, or the house's cap; undefined while all are within theirs. */
export async function reached(db: Db, orgId: string, who: { readonly agentId?: string | null | undefined; readonly routineId?: string | null | undefined; readonly personId?: string | null | undefined }, at = new Date()): Promise<{ standing: Standing; whose: Whose } | undefined> {
  const subjects: Subject[] = [...(who.agentId ? [{ agent: who.agentId }] : []), ...(who.routineId ? [{ routine: who.routineId }] : []), ...(who.personId ? [{ person: who.personId }] : []), { house: true }];
  const hit = (await standings(db, orgId, subjects, at)).find((s) => s.reached);
  return hit ? { standing: hit, whose: whoseOf(hit.budget.subject) } : undefined;
}

/** A hit in a sentence's own words: who reached what. */
export function hitWords(whose: Whose, agent: string, routine?: string): { readonly what: string; readonly whose: string } {
  if (whose === 'routine') return { what: `${agent} under ${routine}`, whose: `${routine} reached its budget` };
  if (whose === 'person') return { what: `${agent}, with every agent of its person`, whose: 'your agents together reached the limit an admin set for them' };
  if (whose === 'house') return { what: `${agent}, with every agent in the house`, whose: "the house's agents together reached the house's cap" };
  return { what: agent, whose: 'you reached your budget' };
}

/**
 * Tells each person who answers for an agent at its budget, once in the
 * window: the agent's person, and the grantor of the routine's delegation.
 * Telling never fails the act that found it.
 */
export async function tellReached(ctx: AppContext, orgId: string, people: readonly string[], what: string, hit: Standing): Promise<void> {
  const once = `budget:${subjectKey(hit.budget.subject)}:${hit.budget.measure}:${hit.from.toISOString()}`;
  for (const userId of new Set(people)) {
    try {
      // A budget is no workspace's: the notice files in the person's own.
      const own = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' limit 1", [orgId, userId]);
      if (!own) continue;
      await notifyPerson(ctx, { orgId, workspaceId: own.id, userId, kind: 'refused', title: `${what} stopped at its budget`, body: `${what} has used its budget of ${reachedText(hit)}. The queue gives it no more work until the window turns or the budget is raised (vantage_read budgets).`, once });
    } catch (err) {
      ctx.log.error('budget.notice.failed', { error: err as Error });
    }
  }
}

/**
 * Whether an agent's call is past a budget: its agent's, or the routine's
 * that fired its run. Answers the words to stop with, and tells the people
 * who answer for it once in the window; undefined for a person's own call
 * and for an agent within its budgets.
 */
export async function budgetStop(ctx: AppContext, p: Principal): Promise<string | undefined> {
  if (!p.agent || p.module) return undefined;
  const fired = p.run ? await routineOfRun(ctx.db, p.orgId, p.run) : undefined;
  const hit = await reached(ctx.db, p.orgId, { agentId: p.agent.id, routineId: fired?.routine.id, personId: p.userId });
  if (!hit) return undefined;
  const grantor = fired ? (await maybe<{ granted_by: string }>(ctx.db, 'select granted_by from standing_delegations where id = $1', [fired.routine.delegationId]))?.granted_by : undefined;
  const words = hitWords(hit.whose, p.agent.label, fired ? `${ROUTINES}/${fired.routine.number}` : undefined);
  await tellReached(ctx, p.orgId, [p.userId, ...(grantor ? [grantor] : [])], words.what, hit.standing);
  return `${words.whose} of ${reachedText(hit.standing)}`;
}
