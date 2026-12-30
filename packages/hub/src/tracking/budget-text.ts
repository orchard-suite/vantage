/**
 * Budgets as text (VAN-3054, VAN-5002), at `budgets`: one line for each
 * budget on an agent or a routine the caller may read, and the limits an
 * admin sets on a person's agents together, on the builders in a space, and
 * on the house's, with what was used in its window, and each outcome's budget the caller may read
 * (VAN-0007, `money/budget-lines.ts`). A write of the text sets the budgets its lines name and
 * lifts each one the caller may set that it leaves out; the used part of a
 * line is the hub's and is read past.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { agentLabel } from '../auth/agents.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { ROUTINES, routineByNumber } from './routine.ts';
import { readableRoutine } from './routine-write.ts';
import { INITIATIVE_START, outcomeLines, writeOutcomeLines } from '../money/budget-lines.ts';
import { amountText, budgetsOn, LIVE_CURRENCY, MEASURES, putBudget, reachedText, standings, subjectKey, type Budget, type BudgetSpan, type Measure, type Subject } from './budget.ts';
import { overrides } from '../roles.ts';

export const BUDGETS = 'budgets';

/** The subjects the caller may read budgets on, and whether they may set each: their own agents, the routines they may read; an admin every one. */
async function subjectsFor(ctx: AppContext, p: Principal): Promise<{ subject: Subject; label: string; sets: boolean }[]> {
  const agents = await ctx.db.query<{ id: string; name: string; host: string | null; user_id: string }>(overrides(p) ? 'select id, name, host, user_id from agents where org_id = $1 and revoked_at is null' : 'select id, name, host, user_id from agents where org_id = $1 and user_id = $2 and revoked_at is null', overrides(p) ? [p.orgId] : [p.orgId, p.userId]);
  const routines = await ctx.db.query<{ id: string; number: number; granted_by: string }>(
    `select r.id, r.number, d.granted_by from routines r join standing_delegations d on d.id = r.delegation_id where r.org_id = $1 and r.ended_at is null${overrides(p) ? '' : ' and (d.granted_by = $2 or d.agent_user = $2 or r.made_by = $2)'} order by r.number`,
    overrides(p) ? [p.orgId] : [p.orgId, p.userId],
  );
  // Limits on a person's agents together and the house's cap: an admin reads and sets every one; a person reads their own and the house's.
  const people = await ctx.db.query<{ id: string; label: string }>(`select id, coalesce(lower(email), subject) as label from users where org_id = $1${overrides(p) ? '' : ' and id = $2'}`, overrides(p) ? [p.orgId] : [p.orgId, p.userId]);
  // What agents may spend building in a space: an admin sets it, and the space's owner reads it.
  const spaces = await ctx.db.query<{ id: string; slug: string }>(`select id, slug from workspaces where org_id = $1${overrides(p) ? '' : ' and owner_user_id = $2'} order by slug`, overrides(p) ? [p.orgId] : [p.orgId, p.userId]);
  return [
    ...agents.map((a) => ({ subject: { agent: a.id } as Subject, label: `agent ${agentLabel(a)} (${a.id})`, sets: overrides(p) || a.user_id === p.userId })),
    ...routines.map((r) => ({ subject: { routine: r.id } as Subject, label: `delegation job ${r.number}`, sets: overrides(p) || r.granted_by === p.userId })),
    ...people.map((u) => ({ subject: { person: u.id } as Subject, label: `person ${u.label}`, sets: overrides(p) })),
    ...spaces.map((w) => ({ subject: { space: w.id } as Subject, label: `space ${w.slug}`, sets: overrides(p) })),
    { subject: { space: '*' } as Subject, label: 'every space', sets: overrides(p) },
    { subject: { house: true } as Subject, label: 'house', sets: overrides(p) },
  ];
}

const SPAN_A: Record<BudgetSpan, string> = { day: 'a day', week: 'a week', month: 'a month' };

/** The budgets the caller may read, one line each. */
export async function readBudgets(ctx: AppContext, p: Principal): Promise<string> {
  const subjects = await subjectsFor(ctx, p);
  const byKey = new Map(subjects.map((s) => [subjectKey(s.subject), s]));
  const outcomes = await outcomeLines(ctx, p);
  // The limit every space gets is one line, never a line of each space's.
  const lines = (await standings(ctx.db, p.orgId, subjects.map((s) => s.subject))).filter((s) => !s.budget.usual).map((s) => `- ${byKey.get(subjectKey(s.budget.subject))!.label}: ${amountText(s.budget.measure, s.budget.amount, s.budget.currency)} ${SPAN_A[s.budget.span]}${'space' in s.budget.subject && s.budget.subject.space === '*' ? '' : `; ${reachedText(s).split(', and ')[1]}`}`);
  return [
    '# Budgets',
    '',
    "An agent or a delegation job at its budget is given no more work, and the people who answer for it are told (VAN-3054). Each line is one budget: `- agent <name> (<id>): 20 USD a month`, `- delegation job 3: 10 runs a day`; money in a currency, or tokens, runs, or items, a day, a week, or a month. An admin also limits all of one person's agents together, `- person ada@example.com: 50 USD a month`, every agent in the house, `- house: 300 USD a month`, and what agents spend building in a space, on any computer, `- space payments: 200 USD a day` with another line a month; `- every space: 50 USD a day` is what a space with no line of its own gets. Take a line out to lift it.",
    '',
    ...(lines.length ? lines : ['No budgets yet.']),
    '',
    "## Initiatives",
    '',
    "An epic's budget is money over its life, `- epic PLAN-4: 40000 USD`, set by a person who writes its space and reads numbers about people there (VAN-3094). Spend is read from the hours logged on it and its parts at the time settings' rate, and from its runs' costs. It stops no work.",
    '',
    ...(outcomes.length ? outcomes : ['No epic budgets you may read.']),
  ].join('\n');
}

const LINE = /^- (agent|delegation job|routine|person|space|every space|house)(?: (.+?))?: (\d+(?:\.\d+)?) (\S+) a (day|week|month)\s*(?:;.*)?$/;

type Named = 'agent' | 'routine' | 'person' | 'space' | 'every space' | 'house';

/** The subject a line names: an agent by the id in its parentheses or by its name among the caller's own, a routine by number, a person by address, a space by its slug, or the house. */
async function subjectOf(ctx: AppContext, p: Principal, what: Named, ref: string): Promise<Subject> {
  if (what === 'every space') return { space: '*' };
  if (what === 'space') {
    const w = await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and slug = $2', [p.orgId, ref]);
    if (!w) throw new HttpError(404, `no space ${ref}; name a space by the name in its address`);
    return { space: w.id };
  }
  if (what === 'house') return { house: true };
  if (what === 'person') {
    const u = await maybe<{ id: string }>(ctx.db, 'select id from users where org_id = $1 and (lower(email) = lower($2) or subject = $2 or id = $2)', [p.orgId, ref]);
    if (!u) throw new HttpError(404, `nobody here is ${ref}; name a person by their address`);
    return { person: u.id };
  }
  if (what === 'routine') {
    const n = Number(ref.replace(/^routines\//, ''));
    const r = Number.isInteger(n) && n > 0 ? await routineByNumber(ctx.db, p.orgId, n) : undefined;
    if (!r) throw new HttpError(404, `no ${ROUTINES}/${ref}`);
    await readableRoutine(ctx, p, n);
    return { routine: r.id };
  }
  const id = /\(([\w-]+)\)\s*$/.exec(ref)?.[1];
  if (id) {
    const a = await maybe<{ id: string }>(ctx.db, 'select id from agents where org_id = $1 and id = $2', [p.orgId, id]);
    if (a) return { agent: a.id };
  }
  const mine = await ctx.db.query<{ id: string; name: string; host: string | null }>('select id, name, host from agents where user_id = $1 and revoked_at is null', [p.userId]);
  const named = mine.filter((a) => a.name === ref || agentLabel(a) === ref);
  if (named.length !== 1) throw badRequest(`${named.length ? 'more than one' : 'no'} agent of yours is ${ref}; name it by its id in parentheses (${mine.map((a) => `${agentLabel(a)} (${a.id})`).join(', ') || 'you have no agents'})`);
  return { agent: named[0]!.id };
}

/** Two budgets that hold one place, so one takes the other's: a space keeps one a span, and anyone else one a measure. */
const sameLine = (a: Pick<Budget, 'subject' | 'measure' | 'span'>, b: Pick<Budget, 'subject' | 'measure' | 'span'>): boolean => subjectKey(a.subject) === subjectKey(b.subject) && a.measure === b.measure && (!('space' in a.subject) || a.span === b.span);

/** Sets the budgets a text names and lifts the ones it leaves out, among those the caller may set. */
export async function writeBudgets(ctx: AppContext, p: Principal, text: string): Promise<{ status: 'saved' | 'unchanged'; message: string }> {
  if (p.module || p.agent) throw forbidden("setting a budget is a person's act; an agent never sets its own");
  const subjects = await subjectsFor(ctx, p);
  const settable = new Set(subjects.filter((s) => s.sets).map((s) => subjectKey(s.subject)));
  const want: Budget[] = [];
  const all = text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('- '));
  for (const raw of all.filter((l) => !INITIATIVE_START.test(l))) {
    const m = LINE.exec(raw);
    if (!m || (m[1] === 'house' || m[1] === 'every space') !== (m[2] === undefined)) throw badRequest(`${raw} is not a budget line; write - agent <name> (<id>): 20 USD a month, - delegation job 3: 10 runs a day, - person <address>: 50 USD a month, - space <slug>: 200 USD a day, - every space: 50 USD a day, or - house: 300 USD a month`);
    const subject = await subjectOf(ctx, p, (m[1] === 'delegation job' ? 'routine' : m[1]) as Named, (m[2] ?? '').trim());
    const unit = m[4]!;
    const measure: Measure = (MEASURES as readonly string[]).includes(unit) ? (unit as Measure) : /^[A-Z]{3}$/.test(unit) ? 'money' : (() => { throw badRequest(`${unit} is not a measure; a budget counts money in a currency (USD), tokens, runs, or items`); })();
    if ('space' in subject && (measure !== 'money' || unit !== LIVE_CURRENCY || m[5] === 'week')) throw badRequest(`${raw}: a space's limit is in ${LIVE_CURRENCY}, a day or a month`);
    const next = { subject, measure, span: m[5] as BudgetSpan };
    if (want.some((w) => sameLine(w, next))) throw badRequest(`${raw}: one budget a measure for each agent or delegation job, and one a day and one a month for each space`);
    want.push({ subject, measure, amount: Number(m[3]), currency: measure === 'money' ? unit : null, span: m[5] as BudgetSpan, setBy: p.userId, setAt: '' });
  }
  const had = (await budgetsOn(ctx.db, p.orgId, subjects.map((s) => s.subject))).filter((b) => !b.usual);
  const same = (a: Budget, b: Budget): boolean => a.amount === b.amount && a.currency === b.currency && a.span === b.span;
  const sets = want.filter((w) => {
    const h = had.find((x) => sameLine(x, w));
    return !h || !same(h, w);
  });
  const lifts = had.filter((h) => !want.some((w) => sameLine(w, h)));
  const refused = [...sets, ...lifts].find((b) => !settable.has(subjectKey(b.subject)));
  if (refused) throw forbidden(`${'agent' in refused.subject ? "an agent's budget is set by its person, or an admin" : 'routine' in refused.subject ? "a delegation job's budget is set by the person who granted its delegation, or an admin" : "a person's limit, a space's, and the house's cap are set by an admin"}; leave that line as it is`);
  if (sets.length || lifts.length)
    await ctx.db.transaction(async (tx) => {
      for (const b of sets) await putBudget(tx, p.orgId, b);
      for (const b of lifts) await putBudget(tx, p.orgId, { subject: b.subject, measure: b.measure, amount: null, span: b.span });
    });
  const outcomes = await writeOutcomeLines(ctx, p, all.filter((l) => INITIATIVE_START.test(l)));
  const set = sets.length + outcomes.set;
  const lifted = lifts.length + outcomes.lifted;
  if (!set && !lifted) return { status: 'unchanged', message: `unchanged: ${BUDGETS}` };
  ctx.log.info('budgets.saved', { set, lifted });
  return { status: 'saved', message: `saved ${BUDGETS}: ${set} set, ${lifted} lifted` };
}
