/**
 * What waits on an admin of Sprout (VAN-5021 point 19): the Control room
 * lists it all, and the Inbox takes from it what the settings say to tell
 * the admins of. Each line clears itself when its
 * cause is gone.
 */
import type { AppContext } from '../../context.ts';
import { dayOf, monthStart } from '../../day.ts';
import { orgLimits, WARN_AT } from '../../revise/limits.ts';
import { spentSince } from '../../revise/usage.ts';
import { dayWords } from '../../sprout/rollout.ts';
import { chatsOn, sproutSettings, type SproutConfig } from '../../sprout/settings.ts';
import type { FailKind } from '../../sprout/watch/fail-kind.ts';
import { sidesOf, type Side } from '../../sprout/watch/compare.ts';
import { checksOf } from '../../sprout/watch/checks.ts';
import { openIncidents, type Incident } from '../../sprout/watch/incidents.ts';
import { grouped } from '../../sprout/watch/problems.ts';
import { trialsOn, type Trial } from '../../sprout/watch/trials.ts';
import { sproutHref } from '../sprout-paths.ts';
import { usersOf } from '../admin-pane/counted.ts';
import { appTitles, count, countsIn, dayFrom, lastDays } from './facts.ts';
import { readiness, wantSignIn } from './ready.ts';
import { grave, kindWords, problemTitle, since, troubleIn, whoHit, withVersion, type Trouble } from './trouble.ts';

export interface SproutNeed {
  readonly id: string;
  /** The switch of the settings it is told by; one with none is told always. */
  readonly told?: keyof SproutConfig['tellAdmins'];
  readonly tone: 'bad' | 'warn';
  readonly title: string;
  readonly says: string;
  readonly label: string;
  readonly href: string;
  /** What the act leads to. */
  readonly result: string;
}

/** How near a wave's start must be before what its people lack is worth saying. */
const SOON_DAYS = 21;

const days = (from: Date): number => Math.max(0, Math.floor((Date.now() - from.getTime()) / 86_400_000));

/** A version on the pilot, and how it does beside the one in use. */
export function trialLine(t: Trial, s: { readonly was: Side; readonly new: Side }): { readonly title: string; readonly says: string } {
  const n = days(t.startedAt);
  const what = t.kind === 'model' ? 'A new model' : t.kind === 'rules' ? 'New rules' : `A new version of ${t.name}`;
  const wrong = (x: Side): number => (x.answers ? x.dead / x.answers : 0);
  const says = !s.new.answers ? 'No answers there yet.' : wrong(s.new) < wrong(s.was) ? 'It fails less than the one in use.' : wrong(s.new) > wrong(s.was) ? 'It fails more than the one in use.' : 'It does as well as the one in use.';
  return { title: `${what} ${t.kind === 'rules' ? 'have' : 'has'} run on the pilot for ${n < 1 ? 'less than a day' : `${n} ${n === 1 ? 'day' : 'days'}`}`, says };
}

/** What one stretch of trouble is, in words. */
export function incidentWords(i: Pick<Incident, 'kind' | 'what' | 'says'>, title: (app: string) => string): { readonly title: string; readonly says: string } {
  const n = Number(i.says);
  if (i.kind === 'goal') {
    if (i.what === 'finish') return { title: 'Answers died', says: `${count(n)} did not finish in an hour.` };
    if (i.what === 'first') return { title: 'Answers came slowly', says: `The first word took ${(n / 1000).toFixed(1)} seconds at its worst.` };
    return { title: 'Tool calls failed', says: `${count(n)} failed in an hour.` };
  }
  if (i.kind === 'waiting') return { title: 'People waited for a place', says: `${count(n)} at once, each more than 30 seconds.` };
  if (i.kind === 'budget') return { title: `The month's spending reached ${n}% of its limit`, says: '' };
  const [app = '', kind = 'other'] = i.what.split('/');
  return { title: `${title(app)} was in trouble`, says: `${kindWords(kind as FailKind, title(app))}.` };
}

/** What one app in trouble asks of an admin: its problem, or how many it has and the worst of them. One app is one line, however many ways it fails. */
function appNeed(of: readonly Trouble[], title: (app: string) => string): SproutNeed {
  const [t] = of as [Trouble, ...Trouble[]];
  const version = withVersion(t, title);
  const began = `It started ${version ? `with ${version} ` : ''}on ${since(t)}.`;
  const base = { told: 'apps' as const, tone: 'bad' as const, label: 'See it' };
  if (of.length === 1) return { ...base, id: `sprout:problem:${t.id}`, title: problemTitle(t, title), says: `${whoHit(t)} ${began}`, href: sproutHref(`failures/${t.id}`), result: 'The problem opens with what was sent, what the app answered, and the ways to fix it' };
  return { ...base, id: `sprout:app:${t.app}`, title: `${title(t.app)} fails in ${of.length} ways`, says: `The worst: ${problemTitle(t, title)}. ${whoHit(t)}`, href: sproutHref('failures'), result: 'Failures lists each problem, the worst first' };
}

async function sproutNeeds(ctx: AppContext, orgId: string, s: SproutConfig): Promise<SproutNeed[]> {
  const db = ctx.dbRead;
  const today = dayOf();
  const week = lastDays(7);
  const [counts, title, open, trials, checks, asks, limits] = await Promise.all([
    countsIn(db, orgId, week),
    appTitles(db, orgId),
    openIncidents(db, orgId),
    trialsOn(db, orgId),
    checksOf(db, orgId),
    db.query<{ n: number }>("select count(*)::int as n from sprout_limit_asks where org_id = $1 and state = 'open'", [orgId]).then((r) => r[0]?.n ?? 0),
    orgLimits(db, ctx.config, orgId),
  ]);
  const trouble = await troubleIn(db, orgId, counts, week);
  const out: SproutNeed[] = [...grouped(trouble.filter(grave), (t) => t.app).values()].map((of) => appNeed(of, title));
  for (const i of open) {
    if (i.kind === 'app') continue;
    const w = incidentWords(i, title);
    if (i.kind === 'budget') {
      const spent = await spentSince(db, orgId, undefined, monthStart(new Date()));
      if (!limits.orgMonthlyUsd || spent < WARN_AT * limits.orgMonthlyUsd) continue;
      out.push({ id: `sprout:budget:${i.what}`, told: 'budget', tone: 'warn', title: `Sprout has spent ${Math.round((spent / limits.orgMonthlyUsd) * 100)}% of the month's limit`, says: 'At the limit it answers nobody until the month turns.', label: 'See the limits', href: sproutHref('limits'), result: 'The limits open, with where the month ends at this pace' });
      continue;
    }
    out.push({ id: `sprout:${i.kind}:${i.what}`, told: i.kind === 'waiting' ? 'waiting' : 'goals', tone: 'bad', title: `Now: ${w.title.charAt(0).toLowerCase()}${w.title.slice(1)}`, says: w.says, label: 'See it', href: sproutHref('service'), result: 'The Service page shows which part is slow or down' });
  }
  if (asks) out.push({ id: 'sprout:asks', tone: 'warn', title: `${count(asks)} ${asks === 1 ? 'person asks' : 'people ask'} for a higher limit`, says: `${asks === 1 ? 'They' : 'Each'} reached a limit of theirs and pressed Ask for more.`, label: 'Answer', href: sproutHref('limits'), result: 'Each ask waits under Limits, to raise or refuse' });
  const failed = checks.filter((c) => c.last?.state === 'failed');
  if (failed.length) out.push({ id: 'sprout:checks', tone: 'warn', title: failed.length === 1 ? 'One of your own checks failed' : `${failed.length} of your own checks failed`, says: failed[0]!.ask, label: 'See why', href: sproutHref('answers'), result: 'Each check shows what the answer missed' });
  const next = s.waves.filter((w) => w.starts && w.starts > today && w.starts <= dayFrom(today, SOON_DAYS)).sort((a, b) => (a.starts! < b.starts! ? -1 : 1))[0];
  if (next) {
    const who = (await usersOf(ctx, orgId, s)).filter((u) => u.wave === next.name);
    const r = readiness(who, await wantSignIn(db, orgId));
    if (r.lacking.length) out.push({ id: `sprout:wave:${next.name}`, tone: 'warn', title: `${next.name} ${/ and |s$/.test(next.name) ? 'start' : 'starts'} ${dayWords(next.starts!)}`, says: `${count(r.ready)} of their ${count(r.people)} people are ready. ${count(r.lacking.length)} ${r.lacking.length === 1 ? 'has' : 'have'} something missing.`, label: 'Get them ready', href: sproutHref('people'), result: 'The page says what each group lacks, and sends it to them' });
  }
  for (const t of trials) {
    const w = trialLine(t, await sidesOf(db, orgId, t));
    out.push({ id: `sprout:trial:${t.id}`, tone: 'warn', ...w, label: 'Look and decide', href: sproutHref('versions'), result: 'Both versions stand side by side, to give or take back' });
  }
  return out;
}

/** What the settings say to tell the admins of, nothing while Sprout is off; or all of it, for the page that shows what waits. */
export async function tellAdmins(ctx: AppContext, orgId: string, all: boolean): Promise<readonly SproutNeed[]> {
  const s = await sproutSettings(ctx.dbRead, orgId);
  if (all) return sproutNeeds(ctx, orgId, s);
  return chatsOn(s) ? (await sproutNeeds(ctx, orgId, s)).filter((n) => n.told === undefined || s.tellAdmins[n.told]) : [];
}
