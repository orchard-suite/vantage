/**
 * What went wrong, in numbers a page can say (VAN-5021 point 19): each act
 * that failed in a stretch of days, for how many people, and whether the
 * answer got past it, and each open problem with its numbers beside it.
 */
import type { Db } from '../../db/db.ts';
import { dayOf, dayStart } from '../../day.ts';
import { dayWords } from '../../sprout/rollout.ts';
import type { FailKind } from '../../sprout/watch/fail-kind.ts';
import { openProblems, type Problem } from '../../sprout/watch/problems.ts';
import { actWords, dayFrom, type Counts, type Span } from './facts.ts';

/** The moment a day of the hub begins. */
export const startOf = (day: string): Date => dayStart(new Date(`${day}T12:00:00Z`));
/** The time a span covers, from its first day's start to its last day's end. */
export const timeOf = (s: Span): { readonly from: Date; readonly to: Date } => ({ from: startOf(s.from), to: startOf(dayFrom(s.to, 1)) });

export interface ActFails {
  readonly app: string;
  readonly act: string;
  readonly n: number;
  readonly people: number;
  /** How many the answer got past: a later call to the same app worked. */
  readonly past: number;
  readonly kind: FailKind;
}

export async function failsIn(db: Db, orgId: string, s: Span): Promise<ActFails[]> {
  return db.query<ActFails>(
    `select app, act, count(*)::int as n, count(distinct user_id)::int as people, count(*) filter (where past)::int as past, mode() within group (order by kind) as kind
       from sprout_tool_fails where org_id = $1 and at >= $2 and at < $3 group by app, act order by count(*) desc, app, act`,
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
  readonly people: number;
}

export async function troubleIn(db: Db, orgId: string, counts: Counts, fails: readonly ActFails[]): Promise<Trouble[]> {
  const acts = new Map(counts.acts().map((t) => [t.key, t]));
  return (await openProblems(db, orgId))
    .map((p): Trouble => {
      const f = fails.find((x) => x.app === p.app && x.act === p.act);
      return { ...p, fails: f?.n ?? 0, calls: Math.max(acts.get(`${p.app}/${p.act}`)?.n ?? 0, f?.n ?? 0), people: f?.people ?? 0 };
    })
    .sort((a, b) => b.fails - a.fails || b.beganAt.getTime() - a.beganAt.getTime());
}

/** The share of an act's calls, failed, that puts its app in trouble. */
export const GRAVE = 0.1;
/** A problem that needs an admin now: nobody is on it yet, and it breaks a real share of the calls, not only makes them slow. The rest stay on Failures. */
export const grave = (t: Trouble): boolean => t.state === 'open' && t.kind !== 'slow' && t.calls > 0 && t.fails / t.calls >= GRAVE;

/** How often, as people say it: 1 time in 6. */
export function howOften(fails: number, calls: number): string {
  if (!calls || !fails) return 'now and then';
  const every = calls / fails;
  return every < 1.15 ? 'every time' : every < 1.8 ? 'more often than not' : every > 60 ? 'now and then' : `1 time in ${Math.round(every)}`;
}

type Title = (app: string) => string;
/** What a problem is about, at the head of a sentence: Mail search. */
export const problemName = (p: Pick<Problem, 'app' | 'act'>, title: Title): string => `${title(p.app)} ${actWords(p.act)}`;
export const problemTitle = (p: Trouble, title: Title): string => `${problemName(p, title)} fails ${howOften(p.fails, p.calls)}`;
/** The version a problem began with, said only when the one before it worked. */
export const withVersion = (p: Problem, title: Title): string => (p.version !== null && p.before !== null ? `${title(p.app)} tools version ${p.version}` : '');
export const since = (p: Problem): string => dayWords(dayOf(p.beganAt));
