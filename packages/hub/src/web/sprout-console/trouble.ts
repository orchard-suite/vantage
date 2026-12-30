/**
 * What went wrong, in numbers a page can say (VAN-5021 point 19): each act
 * that failed in a stretch of days and how, whether the answer got past it,
 * and each open problem with its numbers beside it. A person is one whose
 * own chat a call failed in: a background job's calls are counted as a
 * job's, never as somebody who felt them.
 */
import type { Db } from '../../db/db.ts';
import { dayOf, dayStart } from '../../day.ts';
import { dayWords } from '../../sprout/rollout.ts';
import type { FailKind } from '../../sprout/watch/fail-kind.ts';
import { openProblems, type Problem } from '../../sprout/watch/problems.ts';
import { actWords, count, dayFrom, FAIL_WORDS, people, type Counts, type Span } from './facts.ts';

/** The moment a day of the hub begins. */
export const startOf = (day: string): Date => dayStart(new Date(`${day}T12:00:00Z`));
/** The time a span covers, from its first day's start to its last day's end. */
export const timeOf = (s: Span): { readonly from: Date; readonly to: Date } => ({ from: startOf(s.from), to: startOf(dayFrom(s.to, 1)) });

export interface ActFails {
  readonly app: string;
  readonly act: string;
  readonly kind: FailKind;
  readonly n: number;
  /** How many were a background job's. */
  readonly jobs: number;
  /** How many the answer got past: a later call to the same app worked. */
  readonly past: number;
  /** How many a person's own answer never got past. */
  readonly felt: number;
}

export async function failsIn(db: Db, orgId: string, s: Span): Promise<ActFails[]> {
  return db.query<ActFails>(
    `select app, act, kind, count(*)::int as n, count(*) filter (where job)::int as jobs, count(*) filter (where past)::int as past, count(*) filter (where not past and not job)::int as felt
       from sprout_tool_fails where org_id = $1 and at >= $2 and at < $3 group by app, act, kind order by count(*) desc, app, act, kind`,
    [orgId, startOf(s.from), startOf(dayFrom(s.to, 1))],
  );
}

/** Failed calls by why they failed, the most first. */
export async function kindsIn(db: Db, orgId: string, s: Span): Promise<readonly { readonly kind: FailKind; readonly n: number }[]> {
  return db.query<{ kind: FailKind; n: number }>('select kind, count(*)::int as n from sprout_tool_fails where org_id = $1 and at >= $2 and at < $3 group by kind order by count(*) desc, kind', [orgId, startOf(s.from), startOf(dayFrom(s.to, 1))]);
}

/** An open problem with its numbers in a stretch of days. */
export interface Trouble extends Problem {
  readonly fails: number;
  readonly calls: number;
  /** People it failed for in their own chats, and how many of the fails were a background job's. */
  readonly people: number;
  readonly jobs: number;
  /** How many the answer got past by another way. */
  readonly past: number;
}

export async function troubleIn(db: Db, orgId: string, counts: Counts, s: Span): Promise<Trouble[]> {
  const [open, hit] = await Promise.all([
    openProblems(db, orgId),
    db.query<{ id: string; act: string | null; fails: number; people: number; jobs: number; past: number }>(
      `select p.id, f.act, count(*)::int as fails, count(distinct f.user_id) filter (where not f.job)::int as people, count(*) filter (where f.job)::int as jobs, count(*) filter (where f.past)::int as past
         from sprout_problems p join sprout_tool_fails f on f.org_id = p.org_id and f.app = p.app and f.kind = p.kind and f.act = any(p.acts)
        where p.org_id = $1 and p.state <> 'closed' and f.at >= $2 and f.at < $3 group by grouping sets ((p.id), (p.id, f.act)) order by count(*) desc, f.act`,
      [orgId, startOf(s.from), startOf(dayFrom(s.to, 1))],
    ),
  ]);
  const called = new Map(counts.acts().map((t) => [t.key, t.n]));
  return open
    .map((p): Trouble => {
      const f = hit.find((x) => x.id === p.id && x.act === null);
      const each = hit.filter((x) => x.id === p.id && x.act !== null);
      // What failed most in these days is what the problem is named by.
      const acts = [...each.map((x) => x.act!), ...p.acts.filter((a) => !each.some((x) => x.act === a))];
      const fails = f?.fails ?? 0;
      return { ...p, acts, fails, calls: Math.max(acts.reduce((n, a) => n + (called.get(`${p.app}/${a}`) ?? 0), 0), fails), people: f?.people ?? 0, jobs: f?.jobs ?? 0, past: f?.past ?? 0 };
    })
    .sort((a, b) => b.fails - a.fails || b.beganAt.getTime() - a.beganAt.getTime());
}

/** The share of an act's calls, failed, that puts its app in trouble. */
export const GRAVE = 0.1;
/** The share of a problem's fails Sprout finds its own way past that leaves an admin nothing to do. */
const PASSED = 0.9;
/** A problem that needs an admin now: nobody is on it yet, it breaks a real share of the calls, not only makes them slow, and Sprout does not get past it alone. The rest stay on Failures. */
export const grave = (t: Trouble): boolean => t.state === 'open' && t.kind !== 'slow' && t.calls > 0 && t.fails / t.calls >= GRAVE && t.past / t.fails < PASSED;

/** Who a problem hit in a week, as people say it. */
export function whoHit(t: Pick<Trouble, 'people' | 'jobs' | 'fails'>): string {
  if (!t.fails) return 'It hit nobody this week.';
  if (!t.people) return `Only background jobs hit it this week, ${t.jobs === 1 ? 'once' : `${count(t.jobs)} times`}.`;
  return `${people(t.people)} people hit it this week${t.jobs ? ', and background jobs did too' : ''}.`;
}

/** How often, as people say it: 1 time in 6. */
export function howOften(fails: number, calls: number): string {
  if (!calls || !fails) return 'now and then';
  const every = calls / fails;
  return every < 1.15 ? 'every time' : every < 1.8 ? 'more often than not' : every > 60 ? 'now and then' : `1 time in ${Math.round(every)}`;
}

type Title = (app: string) => string;
/** The acts of a problem in a table that names its app: search and 2 more. */
export const actsName = (p: Pick<Problem, 'acts'>): string => `${actWords(p.acts[0] ?? '')}${p.acts.length > 1 ? ` and ${p.acts.length - 1} more` : ''}`;
/** An app and its act as one name, where the act repeats the end of the app's: Books and `books_connection` are Books connection. */
function joined(app: string, act: string): string {
  const [a, b] = [app.split(' '), act.split(' ')];
  const same = Array.from({ length: Math.min(a.length, b.length) }, (_, i) => Math.min(a.length, b.length) - i).find((n) => a.slice(-n).join(' ').toLowerCase() === b.slice(0, n).join(' '));
  return [...a, ...b.slice(same ?? 0)].join(' ');
}
/** What a problem is about, at the head of a sentence: Mail search, or 3 kinds of Mail call. */
export const problemName = (p: Pick<Problem, 'app' | 'acts'>, title: Title): string => (p.acts.length > 1 ? `${p.acts.length} kinds of ${title(p.app)} call` : joined(title(p.app), actsName(p)));
/** The verb after a problem's name. */
export const verb = (p: Pick<Problem, 'acts'>, one: string, many: string): string => (p.acts.length > 1 ? many : one);
export const problemTitle = (p: Trouble, title: Title): string => `${problemName(p, title)} ${verb(p, 'fails', 'fail')} ${howOften(p.fails, p.calls)}`;
/** How an app fails, as a line about it. */
export const kindWords = (kind: FailKind, app: string): string => (kind === 'refused' ? `${app} refused the request` : kind === 'signin' ? 'Their sign-in ran out' : kind === 'down' ? `${app} was down` : FAIL_WORDS[kind]);
/** The version a problem began with, said only when the one before it worked. */
export const withVersion = (p: Problem, title: Title): string => (p.version !== null && p.before !== null ? `${title(p.app)} tools version ${p.version}` : '');
export const since = (p: Problem): string => dayWords(dayOf(p.beganAt));
