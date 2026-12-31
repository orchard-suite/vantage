/**
 * Each widget kind's read (VAN-5058 point 2): what its size draws, read as
 * the person. A page hands every read one `WidgetEnv`, so what two widgets
 * share (the person's Inbox, their programs, their runs) is read once.
 * A read is only made for a widget the page shows.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Desk } from '../desk/queue.ts';
import type { Mine } from '../tracking/mine.ts';
import { unansweredMentions } from '../desk/read.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { snoozeOf } from '../desk/snoozed-view.ts';
import { setOf } from '../desk/stack.ts';
import { stageOf } from '../desk/stage.ts';
import { upkeepBatches } from '../desk/upkeep.ts';
import { personalDay } from '../journal/store.ts';
import { subjects } from '../journal/contract.ts';
import { recentRuns, type DeskRun } from '../desk/acts.ts';
import { shippedLately, type Shipped } from '../desk/panel.ts';
import { deliveredBetween, deliveryMark } from '../desk/delivery.ts';
import { floorRuns } from '../floor/read.ts';
import { workedLanes } from '../floor/lane.ts';
import { runStand, STAND_WORD, unrun } from '../jobs/run-state.ts';
import { agentShort } from '../auth/agent-shown.ts';
import { runHref } from '../floor/words.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { knownAs } from '../auth/people.ts';
import { programFacts, programFactsOf, type ProgramFacts } from '../program/facts.ts';
import { healthOf } from '../program/rollup.ts';
import { find } from '../tracking/read.ts';
import { personGoals } from '../tracking/my-goals.ts';
import { cutNamed, cutsFor, MINE_CUT, placeGoals } from '../tracking/goals-place.ts';
import { clockIn, dayStart, timeZone } from '../day.ts';
import { daysLeftIn, questionsOf, rankAsks, todayGoal, todayRows, type AskLane, type TodayAgents, type TodayAsk, type TodayDelivery, type TodayGoal, type TodayJournal, type TodayGoals, type TodayProgram, type TodayRun, type WidgetData, type WidgetSlot } from '../web/today-model.ts';
import type { TodayPlace, WidgetKind, WidgetSize } from './kinds.ts';
import { ORRERY_ROWS, pinnedItem, pinnedProgram } from './pinned.ts';
import { pinnedAction, pinnedActions } from './orrery-actions.ts';
import { SPACE_READS } from './space.ts';
import { readPanel } from './panel/read.ts';
import { overTime } from './panel/shape.ts';
import { pinnedReport } from './orrery-report.ts';
import { pinnedTile } from './analytics-tile.ts';
import type { PanelFilters } from './panel/filters.ts';
import type { PanelSpec } from './panel/spec.ts';
import type { Width } from './panel/names.ts';

/** How many asks after the next one each size of the asks widget lists. */
export const QUEUE: Readonly<Record<WidgetSize, number>> = { s: 5, m: 5, l: 12 };
/** The most programs and runs a widget lists. */
const PROGRAMS = 4;
const RUNS = 6;
/** The most runs the Runs widget lays on its lane, as many as Today's day draws. */
const LANE_RUNS = 60;
/** The most deliveries one day reads. */
const DELIVERED = 200;

/** The reader's Inbox and their own work, read once for a page and only when a widget on it needs them. */
export interface Inbox {
  readonly desk: Desk;
  readonly mine: Mine;
}

/** What every read on one page shares: the person, their Inbox, the day, and a memo so a part two widgets need is read once. */
export interface WidgetEnv {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly inbox: () => Promise<Inbox>;
  /** The hub's day, `YYYY-MM-DD`. */
  readonly day: string;
  readonly once: <T>(key: string, read: () => Promise<T>) => Promise<T>;
  /** The space whose dashboard holds the widgets: what a space's widget with no `ref` shows. */
  readonly here?: string;
  /** The range and the choices a dashboard's panels read over, as the reader set them on the page. */
  readonly filters?: PanelFilters;
}

/** A memo for one page's reads. */
export function memo(): WidgetEnv['once'] {
  const kept = new Map<string, Promise<unknown>>();
  return <T>(key: string, read: () => Promise<T>): Promise<T> => {
    if (!kept.has(key)) kept.set(key, read());
    return kept.get(key) as Promise<T>;
  };
}

/** The asks Today lists, each with its card, read beside one another. */
async function asksOf(env: WidgetEnv, n: number): Promise<TodayAsk[]> {
  const { ctx, p } = env;
  const { desk, mine } = await env.inbox();
  const ranked = rankAsks(desk.rows);
  const top = todayRows(desk.rows, n);
  const [mentions, workspaces] = await Promise.all([top.some((r) => r.form === 'mention') ? unansweredMentions(ctx, p) : [], top.length ? accessibleWorkspaces(ctx.dbRead, p) : []]);
  return Promise.all(
    top.map(async (row): Promise<TodayAsk> => {
      const ask = { row, ...snoozeOf(row, workspaces) };
      // One need is decided on its own card, so Today draws no act of one request alone.
      const set = setOf(ranked, row);
      if (set) return { ...ask, set: { id: set.id, need: set.head, keys: set.rows.map((r) => r.key) } };
      try {
        const s = await stageOf(ctx, p, row, mine, mentions, 'acts');
        return { ...ask, stage: s.form === 'question' ? { form: s.form, acts: s.acts, card: s.card } : { form: s.form, acts: s.acts } };
      } catch (err) {
        // A card that moved since the queue was read still shows its row, which opens in the Inbox.
        ctx.log.debug('today.stage.skipped', { row: row.id, error: err as Error });
        return ask;
      }
    }),
  );
}

/** One program as the reader sees it: its health, why, and its work by class, with the weight its grade carries. `facts` is its program read, when it was read with others'. */
export async function programRow(ctx: AppContext, p: Principal, s: { readonly id: string; readonly name: string }, facts?: ProgramFacts): Promise<TodayProgram & { readonly weight: number }> {
  const [health, counts] = await Promise.all([(facts ? Promise.resolve(facts) : programFacts(ctx, p, s.id)).then(healthOf), find(ctx, p, { scope: s.id, countBy: 'class', limit: 1 }).then((r) => r.counts ?? {})]);
  const n = (k: string): number => counts[k] ?? 0;
  return { scope: s.id, name: s.name, href: `/program/${encodeURIComponent(s.id)}`, grade: health.grade, why: health.grade === 'on track' ? '' : (health.why[0] ?? ''), split: { 'not-started': n('not-started'), 'in-progress': n('in-progress'), done: n('done'), parked: n('parked') }, weight: health.weight };
}

/** The programs the reader stewards, worst first, each with its health and its work by class. */
async function programsOf(ctx: AppContext, p: Principal): Promise<TodayProgram[]> {
  const scopes = await listScopes(ctx.dbRead, p.orgId, (await scopeSetting(ctx.dbRead, p.orgId)).source);
  const mine: { id: string; name: string }[] = [];
  for (const s of scopes) {
    if (s.kind !== 'program' || !s.steward) continue;
    const addresses = [s.steward, ...(s.stewardAddresses ?? [])];
    for (const a of addresses)
      if (await knownAs(ctx.dbRead, p.orgId, p.userId, a)) {
        mine.push({ id: s.id, name: s.name });
        break;
      }
  }
  const shown = mine.slice(0, PROGRAMS);
  // Every program shown is one program read.
  const facts = shown.length ? await programFactsOf(ctx, p, shown.map((s) => s.id)) : new Map<string, ProgramFacts>();
  const rows = await Promise.all(shown.map((s) => programRow(ctx, p, s, facts.get(s.id))));
  return rows.sort((a, b) => b.weight - a.weight).map(({ weight: _w, ...r }) => r);
}

/**
 * The reader's goals for the year, each against its own period's pace
 * (VAN-3159), the least done first. A reader who owns none, or who stewards
 * a scope, reads the goals the Goals place opens on for them (VAN-5066
 * point 3), named by that cut.
 */
export async function goalsOf(ctx: AppContext, p: Principal, day: string): Promise<TodayGoals> {
  const year = Number(day.slice(0, 4));
  const least = (a: TodayGoal, b: TodayGoal): number => a.progress - b.progress;
  const cs = await cutsFor(ctx, p, year);
  if (cs.opens === MINE_CUT) {
    const g = await personGoals(ctx, p, p.userId, year, false);
    return { year, daysLeft: daysLeftIn(day), rows: [...g.department, ...g.personal].map(todayGoal).sort(least) };
  }
  const cut = cutNamed(cs, undefined);
  const read = await placeGoals(ctx, p, cut, year);
  return { year, daysLeft: daysLeftIn(day), rows: read.goals.map((g) => todayGoal({ ...g.row, goal: g.goal })).sort(least), across: cut.name };
}

/** A job's run as a line: how it stands, what it made, or why it waits; every one opens its run's page. */
export function jobRun(j: DeskRun): TodayRun {
  const s = runStand(j.state);
  const state: TodayRun['state'] = s === 'waiting' ? 'waiting' : s === 'working' ? 'working' : s === 'failed' || unrun(s) ? 'failed' : 'finished';
  const word = STAND_WORD[s].word.toLowerCase();
  const text = state === 'waiting' ? (j.why ? `waits: ${j.why}` : 'waits its turn') : state === 'failed' ? (j.why ? `${word}: ${j.why}` : word) : j.made.length ? `made ${j.made.length === 1 ? '1 thing' : `${j.made.length} things`}` : word;
  return { id: j.run, kind: 'job', who: j.template, state, at: j.at.toISOString(), text, href: runHref(j.run) };
}

/** The order the reader's runs list in: what needs them first, then what works now. */
const FIRST: Readonly<Record<TodayRun['state'], number>> = { failed: 0, stopped: 1, waiting: 2, working: 3, finished: 4 };

/** The reader's agents and jobs since yesterday began, what needs them first, then newest; a run that failed reads failed. */
async function agentsOf(ctx: AppContext, p: Principal): Promise<TodayAgents> {
  const since = dayStart(Date.now() - 86_400_000);
  const [runs, jobs] = await Promise.all([floorRuns(ctx, p, { person: p.userId, since }), recentRuns(ctx, p, 2, RUNS * 2)]);
  const agent: TodayRun[] = runs.map((r) => {
    // A session whose turn ended waits for its person, as the day's ribbon draws it.
    const state: TodayRun['state'] = r.state === 'working' && r.waits ? 'waiting' : r.state;
    const on = r.item?.key ?? 'its work';
    return {
      id: r.id,
      kind: 'agent',
      who: agentShort(r.agent.shown),
      state,
      at: r.state === 'working' ? (r.waits ?? r.heard) : (r.ended ?? r.heard),
      text: state === 'waiting' ? `waits for you on ${on}` : state === 'working' ? `working on ${on}${r.summary ? `. ${r.summary}` : ''}` : state === 'stopped' ? `stopped on ${on} before it finished` : (r.summary ?? `finished ${r.items === 1 ? '1 item' : `${r.items} items`}`),
      href: runHref(r.id),
    };
  });
  const job: TodayRun[] = jobs.filter((j) => j.at.getTime() >= since.getTime()).map(jobRun);
  const all = [...agent, ...job].sort((a, b) => FIRST[a.state] - FIRST[b.state] || b.at.localeCompare(a.at));
  const count = (s: TodayRun['state']): number => all.filter((r) => r.state === s).length;
  return { runs: all.slice(0, RUNS), total: all.length, working: count('working'), waiting: count('waiting'), stopped: count('stopped'), failed: count('failed') };
}

/** What shipped since the hub's day began. */
export const shippedToday = (env: WidgetEnv): Promise<Shipped[]> => env.once('shipped', () => shippedLately(env.ctx, env.p, dayStart()));
export const goalsToday = (env: WidgetEnv): Promise<TodayGoals> => env.once('goals', () => goalsOf(env.ctx, env.p, env.day));
export const programsToday = (env: WidgetEnv): Promise<TodayProgram[]> => env.once('programs', () => programsOf(env.ctx, env.p));
/**
 * The reader's agents. A stopped one shows while it still holds its work,
 * from the rows Tidy up gives back, so the list, its count, the top line,
 * and Tidy up are one set; one that stopped and let go of its work is done
 * with.
 */
export const agentsToday = (env: WidgetEnv): Promise<TodayAgents> =>
  env.once('agents', async () => {
    const [a, { desk }] = await Promise.all([agentsOf(env.ctx, env.p), env.inbox()]);
    const held: TodayRun[] = desk.rows
      .filter((r) => r.form === 'stopped')
      .map((r) => ({ id: r.id, kind: 'agent', who: r.who.kind === 'agent' ? r.who.name : 'An agent', state: 'stopped', at: r.at, text: `stopped on ${r.key} before it finished`, href: r.href }));
    return { ...a, runs: [...held, ...a.runs.filter((r) => r.state !== 'stopped')].slice(0, RUNS), total: a.total - a.stopped + held.length, stopped: held.length };
  });

/** The reader's own journal today: the open day of their personal space, so nothing their restricted area holds (VAN-2025). */
async function journalToday(env: WidgetEnv): Promise<TodayJournal> {
  const own = await personalDay(env.ctx, env.p.orgId, env.p.userId, env.day);
  if (!own) return { href: '/', subjects: [] };
  const head = own.state.head;
  return { href: `/w/${encodeURIComponent(own.slug)}?tab=journal`, subjects: subjects(own.state.text).map((s) => s.heading), ...(head ? { at: head.createdAt.toISOString() } : {}) };
}

/** Each kind's read: what its size draws, of the thing it points at for a kind that points at one. */
export const READS: { readonly [K in WidgetKind]: (env: WidgetEnv, size: WidgetSize, ref: string, pick: WidgetPick) => Promise<WidgetData[K]> } = {
  day: async () => null,
  asks: async (env, size) => {
    const c = (await env.inbox()).desk.counts;
    const lanes: Record<AskLane, number> = { approve: c.approve, answer: c.answer, decide: c.decide, do: c.do };
    return { rows: await asksOf(env, QUEUE[size]), shown: QUEUE[size], total: c.all, lanes };
  },
  sprout: async (env) => {
    const [programs, agents, goals, { desk }] = await Promise.all([programsToday(env), agentsToday(env), goalsToday(env), env.inbox()]);
    return { working: agents.working, questions: questionsOf({ counts: { asks: desk.counts.all, behind: goals.rows.filter((g) => g.behind).length }, programs, agents, upkeep: upkeepBatches(desk.rows) }) };
  },
  journal: (env) => journalToday(env),
  agents: (env) => agentsToday(env),
  runs: async (env) => {
    const from = dayStart();
    const now = Date.now();
    const runs = await floorRuns(env.ctx, env.p, { person: env.p.userId, since: from, limit: LANE_RUNS });
    return { runs: await workedLanes(env.ctx.dbRead, env.p.orgId, runs.filter((r) => r.item && r.job !== 'routine'), { start: from.getTime(), end: now }, now), from: from.toISOString(), to: new Date(now).toISOString() };
  },
  delivered: async (env) => {
    const all = await deliveredBetween(env.ctx, env.p, dayStart(), new Date(Date.now() + 60_000), DELIVERED);
    // Runs that made the same thing, such as a briefing written over through the day, are one row at the newest, so they never crowd out the rest.
    const rows = new Map<string, TodayDelivery>();
    for (const d of all) {
      const m = deliveryMark(d);
      const had = rows.get(m.href);
      const job = d.space ? `${d.template} for ${d.space}` : d.template;
      rows.set(m.href, had ? { ...had, times: had.times + 1, fresh: had.fresh || d.fresh } : { run: d.run, job, ...m, at: d.at.toISOString(), fresh: d.fresh, times: 1 });
    }
    return { rows: [...rows.values()].slice(0, RUNS), total: rows.size };
  },
  goals: (env) => goalsToday(env),
  upkeep: async (env) => ({ batches: upkeepBatches((await env.inbox()).desk.rows) }),
  shipped: async (env) => {
    const rows = await shippedToday(env);
    const hours = Array.from({ length: 24 }, () => 0);
    for (const s of rows) {
      const h = Number(clockIn(timeZone(), s.at).clock.slice(0, 2));
      hours[h] = (hours[h] ?? 0) + 1;
    }
    return { rows: rows.map((s) => ({ key: s.key, title: s.title, href: s.href })), hours };
  },
  programs: async (env) => ({ rows: await programsToday(env) }),
  item: (env, size, ref) => pinnedItem(env.ctx, env.p, ref, size),
  program: (env, _size, ref) => pinnedProgram(env.ctx, env.p, ref),
  // A pinned saved query is a panel of the query, as a table (VAN-5072): one saved query has one way to show.
  // Its small size is the headline: the first row's numbers, each with its light (VAN-5064 point 2).
  // At its largest, a dated answer draws its line over time, with its budget where Orrery holds one.
  orrery: (env, size, ref) => readPanel(env, { source: { query: ref }, view: size === 's' ? { show: 'headline' } : { show: 'table', rows: ORRERY_ROWS[size] ?? 8 } }, env.filters, size === 'l' ? overTime : undefined),
  action: (env, _size, ref) => pinnedAction(env.ctx, env.p, ref),
  report: (env, size, ref) => pinnedReport(env.ctx, env.p, ref, size),
  analytics: (env, _size, ref) => pinnedTile(env.ctx, env.p, ref),
  actions: (env, size) => pinnedActions(env.ctx, env.p, size),
  ...SPACE_READS,
  panel: async (env, _size, _ref, pick) => (pick.panel ? readPanel(env, pick.panel, env.filters) : { missing: 'this panel has no source' }),
  section: async () => null,
};

/** One widget as a page asks for it: its kind, its size, what it points at, and where Today puts it. */
export interface WidgetPick {
  readonly kind: WidgetKind;
  readonly size: WidgetSize;
  readonly ref?: string;
  readonly place?: TodayPlace;
  readonly title?: string;
  readonly subtitle?: string;
  readonly width?: Width;
  readonly panel?: PanelSpec;
}

/** One widget with its data, read for the size it was picked at. A widget whose read fails says why in place, and the page still draws. */
export async function readSlot(env: WidgetEnv, pick: WidgetPick): Promise<WidgetSlot> {
  try {
    // Each kind's read answers its own kind's data, which TypeScript cannot follow through the union of kinds.
    const data = await (READS[pick.kind] as (env: WidgetEnv, size: WidgetSize, ref: string, pick: WidgetPick) => Promise<WidgetData[WidgetKind]>)(env, pick.size, pick.ref ?? '', pick);
    return { ...pick, data } as WidgetSlot;
  } catch (err) {
    // A read that did not come back says so in its kind's own words, and the rest of the page draws (VAN-5066 point 1).
    env.ctx.log.warn('widget.read.failed', { kind: pick.kind, ref: pick.ref ?? null, error: err as Error });
    return { ...pick, failed: true };
  }
}
