/**
 * Today's read (VAN-5044 point 1): the reader's asks with their cards,
 * the programs they steward, their goals for the year, their agents and
 * jobs since yesterday, their upkeep, and what shipped today. Each part
 * reads only when its section shows.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Desk } from '../desk/queue.ts';
import { deskOf } from '../desk/held.ts';
import { unansweredMentions } from '../desk/read.ts';
import { stageOf } from '../desk/stage.ts';
import { upkeepBatches } from '../desk/upkeep.ts';
import { recentRuns, type DeskRun } from '../desk/acts.ts';
import { shippedLately } from '../desk/panel.ts';
import { floorRuns } from '../floor/read.ts';
import { runStand, STAND_WORD } from '../jobs/run-state.ts';
import { runHref } from '../floor/words.ts';
import { stageView } from './desk-stage.ts';
import { spaceName } from './library.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { knownAs } from '../auth/people.ts';
import { programFacts } from '../program/facts.ts';
import { healthOf } from '../program/rollup.ts';
import { find } from '../tracking/read.ts';
import { personGoals } from '../tracking/my-goals.ts';
import { dayOf, dayStart } from '../day.ts';
import { TODAY_SECTIONS, sectionsOf, type TodaySection, type TodaySections } from '../prefs/today.ts';
import type { Mine } from '../tracking/mine.ts';
import { daysLeftIn, isBehind, paceOf, questionsOf, rankAsks, type TodayAsk, type TodayModel, type TodayProgram, type TodayRun } from './today-model.ts';

/** How many asks Today shows with their cards; the Inbox holds the rest. */
export const TODAY_ASKS = 5;
/** The most programs and runs Today lists. */
const PROGRAMS = 4;
const RUNS = 6;

/** The asks that free the most, each with its card, read beside one another. */
async function asksOf(ctx: AppContext, p: Principal, desk: Desk, mine: Mine): Promise<TodayAsk[]> {
  const top = rankAsks(desk.rows).slice(0, TODAY_ASKS);
  const mentions = top.some((r) => r.form === 'mention') ? await unansweredMentions(ctx, p) : [];
  return Promise.all(
    top.map(async (row): Promise<TodayAsk> => {
      try {
        return { row, stage: stageView(await stageOf(ctx, p, row, mine, mentions)) };
      } catch (err) {
        // A card that moved since the queue was read still shows its row, which opens in the Inbox.
        ctx.log.debug('today.stage.skipped', { row: row.id, error: err as Error });
        return { row };
      }
    }),
  );
}

/** The programs the reader stewards, worst first, each with its health and its work by class. */
async function programsOf(ctx: AppContext, p: Principal): Promise<TodayProgram[]> {
  const scopes = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  const mine: { id: string; name: string }[] = [];
  for (const s of scopes) {
    if (s.kind !== 'program' || !s.steward) continue;
    const addresses = [s.steward, ...(s.stewardAddresses ?? [])];
    for (const a of addresses) if (await knownAs(ctx.dbRead, p.orgId, p.userId, a)) {
      mine.push({ id: s.id, name: s.name });
      break;
    }
  }
  const rows = await Promise.all(
    mine.slice(0, PROGRAMS).map(async (s): Promise<TodayProgram & { weight: number }> => {
      const [health, counts] = await Promise.all([programFacts(ctx, p, s.id).then(healthOf), find(ctx, p, { scope: s.id, countBy: 'class', limit: 1 }).then((r) => r.counts ?? {})]);
      const n = (k: string): number => counts[k] ?? 0;
      return { scope: s.id, name: s.name, href: `/program/${encodeURIComponent(s.id)}`, grade: health.grade, why: health.grade === 'on track' ? '' : (health.why[0] ?? ''), split: { 'not-started': n('not-started'), 'in-progress': n('in-progress'), done: n('done'), parked: n('parked') }, weight: health.weight };
    }),
  );
  return rows.sort((a, b) => b.weight - a.weight).map(({ weight: _w, ...r }) => r);
}

/** The reader's goals for the year against its pace, behind ones first. */
export async function goalsOf(ctx: AppContext, p: Principal, day: string): Promise<TodayModel['goals']> {
  const year = Number(day.slice(0, 4));
  const pace = paceOf(day);
  const g = await personGoals(ctx, p, p.userId, year, false);
  const rows = [...g.department, ...g.personal]
    .map((r) => {
      const progress = r.goal.progress ?? 0;
      return { key: r.key, title: r.title, href: `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`, progress, behind: isBehind(progress, pace) };
    })
    .sort((a, b) => a.progress - b.progress);
  return { year, pace, daysLeft: daysLeftIn(day), rows };
}

/** A job's run as a line: how it stands, what it made, or why it waits; every one opens its run's page. */
export function jobRun(j: DeskRun): TodayRun {
  const s = runStand(j.state);
  const state: TodayRun['state'] = s === 'waiting' || s === 'held' ? 'waiting' : s === 'working' ? 'working' : s === 'failed' || s === 'refused' ? 'failed' : 'finished';
  const word = STAND_WORD[s].word.toLowerCase();
  const text = state === 'waiting' ? (j.why ? `waits: ${j.why}` : 'waits its turn') : state === 'failed' ? (j.why ? `${word}: ${j.why}` : word) : j.made.length ? `made ${j.made.length === 1 ? '1 thing' : `${j.made.length} things`}` : word;
  return { id: j.run, kind: 'job', who: j.template, state, at: j.at.toISOString(), text, href: runHref(j.run) };
}

/** The reader's agents and jobs since yesterday began, newest first; a run that failed reads failed. */
async function agentsOf(ctx: AppContext, p: Principal): Promise<TodayModel['agents']> {
  const since = dayStart(Date.now() - 86_400_000);
  const [runs, jobs] = await Promise.all([floorRuns(ctx, p, { person: p.userId, since }), recentRuns(ctx, p, 2, RUNS * 2)]);
  const agent: TodayRun[] = runs.map((r) => ({
    id: r.id,
    kind: 'agent',
    who: r.agent.name,
    state: r.state,
    at: r.state === 'working' ? r.heard : (r.ended ?? r.heard),
    text: r.state === 'working' ? `working on ${r.item?.key ?? 'its work'}${r.summary ? `. ${r.summary}` : ''}` : r.state === 'stopped' ? `stopped on ${r.item?.key ?? 'its work'} before it finished` : (r.summary ?? `finished ${r.items === 1 ? '1 item' : `${r.items} items`}`),
    href: runHref(r.id),
  }));
  const job: TodayRun[] = jobs.filter((j) => j.at.getTime() >= since.getTime()).map(jobRun);
  const all = [...agent, ...job].sort((a, b) => Number(b.state === 'working') - Number(a.state === 'working') || b.at.localeCompare(a.at));
  const stopped = all.filter((r) => r.state === 'stopped').length;
  return { runs: all.filter((r) => r.state !== 'stopped').slice(0, RUNS), stopped };
}

export interface TodayRead {
  readonly workspaces: readonly AccessibleWorkspace[];
  /** The documents the reader can open: a reader with nothing yet meets the Welcome, not Today. */
  readonly documents: readonly { readonly form: string }[];
  readonly sections: TodaySections;
}

/** Today for the reader; none for a reader with nothing on it and nothing written yet. */
export async function todayModel(ctx: AppContext, p: Principal, i: TodayRead): Promise<TodayModel | undefined> {
  const names = new Map(i.workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  const { desk, mine } = await deskOf(ctx, p, (s) => names.get(s) ?? s);
  if (!desk.rows.length && !desk.mentioned.length && !mine.running.total && !mine.stopped.total && !mine.elsewhere?.error && i.documents.every((d) => d.form === 'kind')) return undefined;
  const sections = sectionsOf(i.sections);
  const on = (s: TodaySection): boolean => sections.includes(s);
  const day = dayOf();
  const today = dayStart().getTime();
  // The sentence counts what shipped and what is behind even when their sections are hidden.
  const [asks, programs, goals, agents, shipped] = await Promise.all([
    on('asks') ? asksOf(ctx, p, desk, mine) : Promise.resolve([]),
    on('programs') || on('ask') ? programsOf(ctx, p) : Promise.resolve([]),
    goalsOf(ctx, p, day),
    on('agents') || on('ask') ? agentsOf(ctx, p) : Promise.resolve({ runs: [], stopped: 0 }),
    shippedLately(ctx, p).then((l) => l.filter((s) => s.at.getTime() >= today)),
  ]);
  const upkeep = upkeepBatches(desk.rows);
  const counts = { asks: desk.counts.all, upkeep: desk.counts.check, shipped: shipped.length, behind: goals.rows.filter((g) => g.behind).length };
  ctx.log.debug('today.render', { userId: p.userId, asks: counts.asks, programs: programs.length, goals: goals.rows.length, runs: agents.runs.length, shipped: counts.shipped });
  return {
    at: new Date().toISOString(),
    sections,
    hidden: TODAY_SECTIONS.filter((s) => !sections.includes(s)),
    counts,
    asks,
    questions: questionsOf({ counts, programs, agents, upkeep }),
    programs,
    goals,
    agents,
    upkeep,
    shipped: shipped.map((s) => ({ key: s.key, title: s.title, href: s.href })),
  };
}
