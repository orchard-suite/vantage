/**
 * Budgets as text (VAN-3054, VAN-5002), at `budgets`: one line for each
 * budget on an agent or a routine the caller may read, and the limits an
 * admin sets on a person's agents together and on the house's, with what
 * was used in its window, and each outcome's budget the caller may read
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
import { amountText, MEASURES, putBudget, reachedText, standings, subjectKey, type Budget, type BudgetSpan, type Measure, type Subject } from './budget.ts';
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
  return [
    ...agents.map((a) => ({ subject: { agent: a.id } as Subject, label: `agent ${agentLabel(a)} (${a.id})`, sets: overrides(p) || a.user_id === p.userId })),
    ...routines.map((r) => ({ subject: { routine: r.id } as Subject, label: `delegation job ${r.number}`, sets: overrides(p) || r.granted_by === p.userId })),
    ...people.map((u) => ({ subject: { person: u.id } as Subject, label: `person ${u.label}`, sets: overrides(p) })),
    { subject: { house: true } as Subject, label: 'house', sets: overrides(p) },
  ];
}

const SPAN_A: Record<BudgetSpan, string> = { day: 'a day', week: 'a week', month: 'a month' };

/** The budgets the caller may read, one line each. */
export async function readBudgets(ctx: AppContext, p: Principal): Promise<string> {
  const subjects = await subjectsFor(ctx, p);
  const byKey = new Map(subjects.map((s) => [subjectKey(s.subject), s]));
  const outcomes = await outcomeLines(ctx, p);
  const lines = (await standings(ctx.db, p.orgId, subjects.map((s) => s.subject))).map((s) => `- ${byKey.get(subjectKey(s.budget.subject))!.label}: ${amountText(s.budget.measure, s.budget.amount, s.budget.currency)} ${SPAN_A[s.budget.span]}; ${reachedText(s).split(', and ')[1]}`);
  return [
    '# Budgets',
    '',
    "An agent or a delegation job at its budget is given no more work, and the people who answer for it are told (VAN-3054). Each line is one budget: `- agent <name> (<id>): 20 USD a month`, `- delegation job 3: 10 runs a day`; money in a currency, or tokens, runs, or items, a day, a week, or a month. An admin also limits all of one person's agents together, `- person ada@example.com: 50 USD a month`, and every agent in the house, `- house: 300 USD a month`. Take a line out to lift it.",
    '',
    ...(lines.length ? lines : ['No budgets yet.']),
    '',
    "## Initiatives",
    '',
    "An initiative's budget is money over its life, `- initiative PLAN-4: 40000 USD`, set by a person who writes its space and reads numbers about people there (VAN-3094). Spend is read from the hours logged on it and its parts at the time settings' rate, and from its runs' costs. It stops no work.",
    '',
    ...(outcomes.length ? outcomes : ['No initiative budgets you may read.']),
  ].join('\n');
}

const LINE = /^- (agent|delegation job|routine|person|house)(?: (.+?))?: (\d+(?:\.\d+)?) (\S+) a (day|week|month)\s*(?:;.*)?$/;

/** The subject a line names: an agent by the id in its parentheses or by its name among the caller's own, a routine by number, a person by address, or the house. */
async function subjectOf(ctx: AppContext, p: Principal, what: 'agent' | 'routine' | 'person' | 'house', ref: string): Promise<Subject> {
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

/** Sets the budgets a text names and lifts the ones it leaves out, among those the caller may set. */
export async function writeBudgets(ctx: AppContext, p: Principal, text: string): Promise<{ status: 'saved' | 'unchanged'; message: string }> {
  if (p.module || p.agent) throw forbidden("setting a budget is a person's act; an agent never sets its own");
  const subjects = await subjectsFor(ctx, p);
  const settable = new Set(subjects.filter((s) => s.sets).map((s) => subjectKey(s.subject)));
  const want: Budget[] = [];
  const all = text.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('- '));
  for (const raw of all.filter((l) => !INITIATIVE_START.test(l))) {
    const m = LINE.exec(raw);
    if (!m || (m[1] === 'house') !== (m[2] === undefined)) throw badRequest(`${raw} is not a budget line; write - agent <name> (<id>): 20 USD a month, - delegation job 3: 10 runs a day, - person <address>: 50 USD a month, or - house: 300 USD a month`);
    const subject = await subjectOf(ctx, p, (m[1] === 'delegation job' ? 'routine' : m[1]) as 'agent' | 'routine' | 'person' | 'house', (m[2] ?? '').trim());
    const unit = m[4]!;
    const measure: Measure = (MEASURES as readonly string[]).includes(unit) ? (unit as Measure) : /^[A-Z]{3}$/.test(unit) ? 'money' : (() => { throw badRequest(`${unit} is not a measure; a budget counts money in a currency (USD), tokens, runs, or items`); })();
    if (want.some((w) => subjectKey(w.subject) === subjectKey(subject) && w.measure === measure)) throw badRequest(`${raw}: one budget a measure for each agent or delegation job`);
    want.push({ subject, measure, amount: Number(m[3]), currency: measure === 'money' ? unit : null, span: m[5] as BudgetSpan, setBy: p.userId, setAt: '' });
  }
  const had = (await standings(ctx.db, p.orgId, subjects.map((s) => s.subject))).map((s) => s.budget);
  const same = (a: Budget, b: Budget): boolean => a.amount === b.amount && a.currency === b.currency && a.span === b.span;
  const sets = want.filter((w) => {
    const h = had.find((x) => subjectKey(x.subject) === subjectKey(w.subject) && x.measure === w.measure);
    return !h || !same(h, w);
  });
  const lifts = had.filter((h) => !want.some((w) => subjectKey(w.subject) === subjectKey(h.subject) && w.measure === h.measure));
  const refused = [...sets, ...lifts].find((b) => !settable.has(subjectKey(b.subject)));
  if (refused) throw forbidden(`${'agent' in refused.subject ? "an agent's budget is set by its person, or an admin" : 'routine' in refused.subject ? "a delegation job's budget is set by the person who granted its delegation, or an admin" : "a person's limit and the house's cap are set by an admin"}; leave that line as it is`);
  if (sets.length || lifts.length)
    await ctx.db.transaction(async (tx) => {
      for (const b of sets) await putBudget(tx, p.orgId, b);
      for (const b of lifts) await putBudget(tx, p.orgId, { subject: b.subject, measure: b.measure, amount: null });
    });
  const outcomes = await writeOutcomeLines(ctx, p, all.filter((l) => INITIATIVE_START.test(l)));
  const set = sets.length + outcomes.set;
  const lifted = lifts.length + outcomes.lifted;
  if (!set && !lifted) return { status: 'unchanged', message: `unchanged: ${BUDGETS}` };
  ctx.log.info('budgets.saved', { set, lifted });
  return { status: 'saved', message: `saved ${BUDGETS}: ${set} set, ${lifted} lifted` };
}
