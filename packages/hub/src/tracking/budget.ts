/**
 * Budgets (VAN-3054): a limit on an agent or a routine, in money, tokens,
 * runs, or items, over a day, a week, or a month in the estate's time zone.
 * An admin also sets a limit for all of one person's agents together, and a
 * cap for the house (every agent in the organization), held the same way,
 * and what agents may spend building in each workspace, a day and a month
 * (tracking/space-budget.ts).
 * What was spent is read from what runs reported: money from each run's
 * own spend reports as it goes (VAN-3065, VAN-3200), or the cost its
 * finishes carried for a run that sent none; tokens from its run records;
 * the runs an agent or a routine started, and the items they took. The
 * queue gives no work past a budget, a claim past it is refused, a routine
 * at it does not fire, the hub starts no item past the house's or a
 * person's (tracking/fuse.ts), and the agent's owner is told once in the
 * window.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { counted } from '../money/ai-spend.ts';
import { shared } from '../shared/held.ts';
import { dayStart, instantOf, monthStart, wallOf } from '../day.ts';
import { notifyPerson } from '../notify/notify.ts';
import type { Principal } from '../auth/principal.ts';
import { ROUTINES, routineOfRun } from './routine.ts';
import { acts } from '../models/agent-acts.ts';
import { itemTransaction } from './feed.ts';
import { append, HUB, stateById } from './store.ts';
import { kindById } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { queueGoPass } from './go-queue.ts';

export const MEASURES = ['money', 'tokens', 'runs', 'items'] as const;
export type Measure = (typeof MEASURES)[number];
export const SPANS = ['day', 'week', 'month'] as const;
export type BudgetSpan = (typeof SPANS)[number];

/** What a budget limits: an agent by id, a routine by id, every agent of one person, every agent in the house, or the builders in one workspace: its id, or `*` for the limit each one with none of its own gets. */
export type Subject = { readonly agent: string } | { readonly routine: string } | { readonly person: string } | { readonly house: true } | { readonly space: string };

export const subjectKey = (s: Subject): string => ('agent' in s ? `agent:${s.agent}` : 'routine' in s ? `routine:${s.routine}` : 'person' in s ? `person:${s.person}` : 'space' in s ? `space:${s.space}` : 'house');

export interface Budget {
  readonly subject: Subject;
  readonly measure: Measure;
  readonly amount: number;
  /** The currency a money budget counts in; run costs in another are not counted against it. */
  readonly currency: string | null;
  readonly span: BudgetSpan;
  readonly setBy: string;
  readonly setAt: string;
  /** The limit every workspace gets, on one with none of its own. */
  readonly usual?: true;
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

const subjectOf = (key: string): Subject => (key.startsWith('agent:') ? { agent: key.slice(6) } : key.startsWith('routine:') ? { routine: key.slice(8) } : key.startsWith('person:') ? { person: key.slice(7) } : key.startsWith('space:') ? { space: key.slice(6) } : { house: true });
const fromRow = (r: Row): Budget => ({ subject: subjectOf(r.subject), measure: r.measure, amount: Number(r.amount), currency: r.currency, span: r.span, setBy: r.set_by, setAt: new Date(r.set_at).toISOString() });

/** Every workspace's limit is kept under this. */
const EVERY = 'space:*';

/** The budgets on these subjects, or every one an admin set on workspaces. A workspace with no limit of its own for a span has the one every workspace gets. */
export async function budgetsOn(db: Db, orgId: string, subjects: readonly Subject[] | 'spaces'): Promise<Budget[]> {
  if (!subjects.length) return [];
  const all = await shared(db, orgId, ['rules'], 'budgets', () => db.query<Row>('select * from budgets where org_id = $1 order by subject, measure, span', [orgId]));
  if (subjects === 'spaces') return all.filter((r) => r.subject.startsWith('space:')).map(fromRow);
  const on = new Set(subjects.map(subjectKey));
  const usual = subjects.flatMap((s) => {
    const key = subjectKey(s);
    if (!('space' in s) || key === EVERY) return [];
    const own = all.filter((r) => r.subject === key);
    return all.filter((r) => r.subject === EVERY && !own.some((o) => o.span === r.span && o.measure === r.measure)).map((r) => ({ ...fromRow(r), subject: s, usual: true as const }));
  });
  return [...all.filter((r) => on.has(r.subject)).map(fromRow), ...usual];
}

/** Sets one budget, or takes it off with an amount of null. A workspace holds one a span; any other subject holds one a measure, so a new span takes the place of the old. */
export async function putBudget(db: Db, orgId: string, b: Omit<Budget, 'setAt' | 'usual'> | { readonly subject: Subject; readonly measure: Measure; readonly amount: null; readonly span?: BudgetSpan }): Promise<void> {
  const span = 'space' in b.subject ? (b.span ?? null) : null;
  if (b.amount === null || span === null) await db.query('delete from budgets where org_id = $1 and subject = $2 and measure = $3 and ($4::text is null or span = $4)', [orgId, subjectKey(b.subject), b.measure, span]);
  if (b.amount !== null) await db.query('insert into budgets (org_id, subject, measure, amount, currency, span, set_by) values ($1, $2, $3, $4, $5, $6, $7) on conflict (org_id, subject, measure, span) do update set amount = excluded.amount, currency = excluded.currency, set_by = excluded.set_by, set_at = now()', [orgId, subjectKey(b.subject), b.measure, b.amount, b.currency, b.span, b.setBy]);
  // Work a fuse held looks again: a raised or lifted budget may let it start (VAN-3200).
  await queueGoPass(db, orgId);
}

/** The first instant of the window `at` falls in: the estate's day, its week from Monday, or its month. */
export function windowStart(span: BudgetSpan, at: Date = new Date()): Date {
  if (span === 'day') return dayStart(at);
  if (span === 'month') return monthStart(at);
  const w = wallOf(at);
  return instantOf(Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate() - ((w.getUTCDay() + 6) % 7)));
}

/** The acts (`a`) a subject's runs made: an agent's own, the runs a routine fired, every agent's of one person, or every agent's in the house. */
function actsOf(s: Subject): string {
  if ('agent' in s) return 'a.agent_id = $2';
  if ('routine' in s) return 'a.run in (select f.run from routine_fires f where f.routine_id = $2 and f.held is null)';
  if ('person' in s) return 'a.agent_id is not null and a.actor_id = $2';
  return 'a.agent_id is not null and a.org_id = $2';
}

/** The id a subject's queries take as $2: the house's is its organization. */
const idOf = (s: Subject, orgId: string): string => ('agent' in s ? s.agent : 'routine' in s ? s.routine : 'person' in s ? s.person : 'space' in s ? s.space : orgId);

/** The currency runs report their own spend in (VAN-3065): their transcripts priced at API prices. */
export const LIVE_CURRENCY = 'USD';

/** The runs (`r`) a subject's money counts: its agent's, the ones its routine fired, every agent run of one person, or every agent run in the house. */
function runsOf(s: Subject): string {
  if ('agent' in s) return 'r.agent_id = $2';
  if ('routine' in s) return 'r.id in (select f.run from routine_fires f where f.routine_id = $2 and f.held is null)';
  if ('person' in s) return 'r.agent_id is not null and r.user_id = $2';
  if ('space' in s) return `x.workspace_id = $2 and x.kind = 'building' and ${counted('x')}`;
  return 'r.agent_id is not null and r.org_id = $2';
}

/**
 * What a subject's runs spent from `from` until `until` (else now), in US
 * dollars, and how many runs spent it (VAN-3200): each run's newest report
 * in the window less its last one before it, so a run counts what it spent
 * as it goes, not when it finishes. A run that sent no report counts the
 * cost its finishes carried, but on no workspace: nothing says what it was for.
 */
export async function liveSpent(db: Db, orgId: string, s: Subject, from: Date, until?: Date): Promise<{ readonly usd: number; readonly runs: number }> {
  const params = [orgId, idOf(s, orgId), from, until ?? null];
  const [live, finished] = await Promise.all([
    maybe<{ n: string; runs: number }>(
      db,
      `select coalesce(sum(x.spent), 0) as n, count(distinct x.run)::int as runs
         from run_spend x join runs r on r.org_id = $1 and r.id = x.run
        where x.org_id = $1 and x.at >= $3 and ($4::timestamptz is null or x.at < $4) and x.kind is distinct from 'chat' and ${runsOf(s)}`,
      params,
    ),
    'space' in s ? undefined : maybe<{ n: string; runs: number }>(db, `select coalesce(sum(a.amount), 0) as n, count(distinct a.run)::int as runs from ${acts('$1')} a where a.type = 'ran' and ${actsOf(s)} and a.at >= $3 and ($4::timestamptz is null or a.at < $4) and coalesce(a.currency, '${LIVE_CURRENCY}') = '${LIVE_CURRENCY}' and not exists (select 1 from run_spend x where x.org_id = $1 and x.run = a.run)`, params),
  ]);
  return { usd: Number(live?.n ?? 0) + Number(finished?.n ?? 0), runs: Number(live?.runs ?? 0) + Number(finished?.runs ?? 0) };
}

/** What a subject spent of one measure since `from`. */
export async function spent(db: Db, orgId: string, b: Pick<Budget, 'subject' | 'measure' | 'currency'>, from: Date): Promise<number> {
  const id = idOf(b.subject, orgId);
  let sql: string;
  const params: unknown[] = [orgId, id, from];
  switch (b.measure) {
    case 'money':
      if ((b.currency ?? LIVE_CURRENCY) === LIVE_CURRENCY) return (await liveSpent(db, orgId, b.subject, from)).usd;
      params.push(b.currency ?? '');
      sql = `select coalesce(sum(a.amount), 0) as n from ${acts('$1')} a where a.type = 'ran' and ${actsOf(b.subject)} and a.at >= $3 and coalesce(a.currency, '') = $4`;
      break;
    case 'tokens':
      sql = `select coalesce(sum(a.tokens), 0) as n from ${acts('$1')} a where a.type = 'ran' and ${actsOf(b.subject)} and a.at >= $3`;
      break;
    case 'runs':
      sql =
        'agent' in b.subject ? 'select count(*) as n from runs r where r.org_id = $1 and r.agent_id = $2 and r.started_at >= $3'
        : 'routine' in b.subject ? 'select count(*) as n from routine_fires f where f.org_id = $1 and f.routine_id = $2 and f.held is null and f.at >= $3'
        : 'person' in b.subject ? 'select count(*) as n from runs r where r.org_id = $1 and r.user_id = $2 and r.agent_id is not null and r.started_at >= $3'
        : 'select count(*) as n from runs r where r.org_id = $1 and r.org_id = $2 and r.agent_id is not null and r.started_at >= $3';
      break;
    case 'items':
      sql = 'routine' in b.subject ? 'select count(distinct x) as n from routine_fires f, unnest(f.items) x where f.org_id = $1 and f.routine_id = $2 and f.held is null and f.at >= $3' : `select count(distinct a.item_id) as n from ${acts('$1')} a where a.type = 'claimed' and ${actsOf(b.subject)} and a.at >= $3`;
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

/** A budget reached, in words: `20 USD this month, and 20.40 USD is used`. Without `used`, the limit alone, in words that stay the same through its window. */
export const reachedText = (s: Standing, used = true): string => !used ? `${amountText(s.budget.measure, s.budget.amount, s.budget.currency)} ${SPAN_WORDS[s.budget.span]}` : `${amountText(s.budget.measure, s.budget.amount, s.budget.currency)} ${SPAN_WORDS[s.budget.span]}, and ${amountText(s.budget.measure, s.spent, s.budget.currency)} ${s.budget.measure === 'runs' || s.budget.measure === 'items' ? 'are' : 'is'} used`;

/** Whose budget a hit is: the agent's, the routine's, its person's limit for all their agents, its workspace's limit for builders, or the house's cap. */
export type Whose = 'agent' | 'routine' | 'person' | 'space' | 'house';

const whoseOf = (s: Subject): Whose => ('agent' in s ? 'agent' : 'routine' in s ? 'routine' : 'person' in s ? 'person' : 'space' in s ? 'space' : 'house');

/** The first budget an agent's run has reached: its agent's, the routine's that fired it, its person's limit, that of the workspace it builds in, or the house's cap; undefined while all are within theirs. */
export async function reached(db: Db, orgId: string, who: { readonly agentId?: string | null | undefined; readonly routineId?: string | null | undefined; readonly personId?: string | null | undefined; readonly spaceId?: string | null | undefined }, at = new Date()): Promise<{ standing: Standing; whose: Whose } | undefined> {
  const subjects: Subject[] = [...(who.agentId ? [{ agent: who.agentId }] : []), ...(who.routineId ? [{ routine: who.routineId }] : []), ...(who.personId ? [{ person: who.personId }] : []), ...(who.spaceId ? [{ space: who.spaceId }] : []), { house: true }];
  const hit = (await standings(db, orgId, subjects, at)).find((s) => s.reached);
  return hit ? { standing: hit, whose: whoseOf(hit.budget.subject) } : undefined;
}

/** A hit in a sentence's own words: who reached what. */
export function hitWords(whose: Whose, agent: string, routine?: string): { readonly what: string; readonly whose: string } {
  if (whose === 'routine') return { what: `${agent} under ${routine}`, whose: `${routine} reached its budget` };
  if (whose === 'person') return { what: `${agent}, with every agent of its person`, whose: 'your agents together reached the limit an admin set for them' };
  if (whose === 'space') return { what: 'Builders', whose: 'the builders in its space together reached the limit an admin set for them' };
  if (whose === 'house') return { what: `${agent}, with every agent in the house`, whose: "the house's agents together reached the house's cap" };
  return { what: agent, whose: 'you reached your budget' };
}

/**
 * Tells each person who answers for an agent at its budget, once in the
 * window: the agent's person, and the grantor of the routine's delegation.
 * The house's cap and a person's limit for all their agents are fuses on
 * every builder (VAN-3200): their notice is one line, what was spent and
 * the act that lifts it. Telling never fails the act that found it.
 */
export async function tellReached(ctx: AppContext, orgId: string, people: readonly string[], what: string, hit: Standing): Promise<void> {
  const once = `budget:${subjectKey(hit.budget.subject)}:${hit.budget.measure}:${hit.from.toISOString()}`;
  const s = hit.budget.subject;
  const space = 'space' in s ? await maybe<{ name: string; slug: string }>(ctx.db, 'select name, slug from workspaces where id = $1', [s.space]) : undefined;
  const words = space ? { ...tripWords(hit, space.name), link: spaceLimitsHref(space.slug) } : 'house' in s || 'person' in s ? { ...tripWords(hit), link: MONEY_LINK } : { title: `${what} used up its budget`, body: `${what} has used its budget of ${reachedText(hit)}. It gets no new work until its budget resets or you raise it.` };
  for (const userId of new Set(people)) {
    try {
      // A budget is no workspace's: the notice files in the person's own.
      const own = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' limit 1", [orgId, userId]);
      if (!own) continue;
      await notifyPerson(ctx, { orgId, workspaceId: own.id, userId, kind: 'refused', ...words, once });
    } catch (err) {
      ctx.log.error('budget.notice.failed', { error: err as Error });
    }
  }
}

/** Where an admin raises the house's cap or a person's limit. */
const MONEY_LINK = '/admin/money/limits';

/** Where a workspace's owner sees its limits for builders, and an admin changes them. */
export const spaceLimitsHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}#sp-builders`;

const TURNS: Record<BudgetSpan, string> = { day: 'the day turns', week: 'the week turns', month: 'the month turns' };

/** The house's cap, a person's limit, or that of the workspace named, tripped, in one line: what was spent of it, and what lifts it. */
export function tripWords(hit: Standing, space?: string): { readonly title: string; readonly body: string } {
  const b = hit.budget;
  if (space !== undefined) return { title: `${space} reached its limit for ${b.span === 'day' ? 'today' : `this ${b.span}`}`, body: `Builders there used ${amountText(b.measure, hit.spent, b.currency)} of ${amountText(b.measure, b.amount, b.currency)}. No new one starts, and those at work wait, until ${TURNS[b.span]} or an admin raises the limit.` };
  const house = 'house' in b.subject;
  const of = `${amountText(b.measure, hit.spent, b.currency)} of ${house ? "the house's cap" : 'their limit'} of ${amountText(b.measure, b.amount, b.currency)} ${SPAN_WORDS[b.span]}`;
  return { title: `${house ? 'Agents' : 'Your agents'} used ${of}`, body: `No new builder starts until ${TURNS[b.span]} or an admin raises the ${house ? 'cap' : 'limit'}.` };
}

/**
 * Tells every builder at work under a tripped cap, once in its window, by a
 * note to its run on the item it holds: finish the step it is on, and take
 * nothing new (VAN-3200). The house's cap reaches every agent's run; a
 * person's limit, that person's; and a workspace's, those on its items.
 */
export async function tellAtWork(ctx: AppContext, orgId: string, hit: Standing): Promise<void> {
  const s = hit.budget.subject;
  if (!('house' in s) && !('person' in s) && !('space' in s)) return;
  const person = 'person' in s ? s.person : undefined;
  const space = 'space' in s ? s.space : undefined;
  const text = space
    ? `The limit on what agents may spend building in this space is reached: ${reachedText(hit, false)}. Finish the step you are on, keep what works, and end your turn. The work goes on by itself when the limit resets, or when an admin raises it.`
    : `${person ? "Your person's limit for all their agents" : "The house's spend cap"} is reached: ${reachedText(hit, false)}. Finish the step you are on, keep what works, and take no new item until it lifts.`;
  const held = await ctx.db.query<{ id: string; run: string }>(
    `select i.id, i.claim_run as run from items i
      where i.org_id = $1 and i.claim_until > now() and i.claim_agent is not null and i.claim_run is not null and ($4::text is null or i.claim_user = $4) and ($5::text is null or i.workspace_id = $5)
        and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'noted' and e.data ->> 'to' = i.claim_run and e.data ->> 'text' = $2 and e.at >= $3)`,
    [orgId, text, hit.from, person ?? null, space ?? null],
  );
  for (const h of held) {
    try {
      await itemTransaction(ctx.db, async (tx) => {
        const item = await stateById(tx, h.id, true);
        const kind = item && (await kindById(tx, item.kindId));
        if (!item || !kind) return;
        const members = await membersOf(tx, orgId, kind.definition);
        await append(tx, { orgId, itemId: item.id, before: item, data: { type: 'noted', text, to: h.run }, actor: HUB, key: undefined, answer: `${item.key}: told its run the ${space ? 'limit' : 'cap'} is reached`, named: (x) => namedBy(kind.definition, x, members) });
      });
    } catch (err) {
      ctx.log.warn('budget.tell.failed', { item: h.id, error: err as Error });
    }
  }
}

/**
 * Whether an agent's call is past a budget: its agent's, the routine's
 * that fired its run, or that of the workspace it would build in. Answers the words to stop with, and tells the people
 * who answer for it once in the window; undefined for a person's own call
 * and for an agent within its budgets.
 */
export async function budgetStop(ctx: AppContext, p: Principal, spaceId?: string): Promise<string | undefined> {
  if (!p.agent || p.module) return undefined;
  const fired = p.run ? await routineOfRun(ctx.db, p.orgId, p.run) : undefined;
  const hit = await reached(ctx.db, p.orgId, { agentId: p.agent.id, routineId: fired?.routine.id, personId: p.userId, spaceId });
  if (!hit) return undefined;
  const grantor = fired ? (await maybe<{ granted_by: string }>(ctx.db, 'select granted_by from standing_delegations where id = $1', [fired.routine.delegationId]))?.granted_by : undefined;
  const words = hitWords(hit.whose, p.agent.label, fired ? `${ROUTINES}/${fired.routine.number}` : undefined);
  await tellReached(ctx, p.orgId, [p.userId, ...(grantor ? [grantor] : [])], words.what, hit.standing);
  await tellAtWork(ctx, p.orgId, hit.standing);
  return `${words.whose} of ${reachedText(hit.standing)}`;
}
