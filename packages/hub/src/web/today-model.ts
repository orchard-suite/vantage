/**
 * Today's model (VAN-5057, VAN-5058): a line of counts whose numbers are
 * links, then the widgets the person keeps, each at its size, placed by
 * the hub: the day as a stage across the top on a wide screen, the next
 * ask with the queue under it, and instruments beside them (agents, goals,
 * upkeep, shipped, programs). Each widget carries the data its kind and
 * size draw (`WidgetData`). Pure, so the page in the browser draws it.
 */
import type { LaneRun } from '@vantage/layout';
import type { SpaceFacts, SpaceRef } from './space-facts.ts';
import type { FormField } from '../catalog/form.ts';
import { isAsk } from '../desk/words.ts';
import type { DeskRow } from '../desk/queue.ts';
import { byWeight } from '../desk/order.ts';
import { setOf } from '../desk/stack.ts';
import type { UpkeepBatch } from '../desk/upkeep.ts';
import type { TodayKind, TodayPlace, WidgetKind, WidgetSize } from '../widgets/kinds.ts';
import type { HomeTabs } from './dashboard-model.ts';
import type { Idle } from './orchestrate-page-model.ts';
import type { Act, Prose, StageView } from './desk-stage-model.ts';
import type { GoalView } from '../tracking/goal.ts';
import type { StateClass } from '@vantage/model';
import type { PanelData, PanelStat } from '../widgets/panel/frame.ts';
import type { AnTile } from './analytics-page.ts';
import type { PanelSpec } from '../widgets/panel/spec.ts';
import type { Width } from '../widgets/panel/names.ts';
import type { SprintLines } from './sprint-lines.ts';

/** The days left from a day (`YYYY-MM-DD`) to the end of a year, that day not counted; the day's own year by default. */
export const daysLeftIn = (day: string, year = Number(day.slice(0, 4))): number => Math.max(0, Math.round((Date.UTC(year + 1, 0, 1) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000) - 1);

/** What Today draws of an ask's card: its acts, and a question's card to answer in place. The Inbox opens the rest. */
export type TodayCard =
  | { readonly form: 'question'; readonly acts: readonly Act[]; readonly card: Extract<StageView, { readonly form: 'question' }>['card'] }
  | { readonly form: Exclude<StageView['form'], 'question'>; readonly acts: readonly Act[] };

/** One ask: its row, and its card's acts when the card could be read. */
export interface TodayAsk {
  readonly row: DeskRow;
  readonly stage?: TodayCard;
  /** For an ask about one item: the snooze choices of its space (VAN-3141). */
  readonly snooze?: readonly string[];
  /** For requests that share one need, shown once by the first of them (VAN-3155): the need, the address of their card, and each one's key. */
  readonly set?: { readonly id: string; readonly need: string; readonly keys: readonly string[] };
}

/** One program the reader stewards: its health, why, and its work by class. */
export interface TodayProgram {
  readonly scope: string;
  readonly name: string;
  readonly href: string;
  readonly grade: 'on track' | 'watch' | 'at risk';
  /** The first reason for its grade, in words; empty when it is on track. */
  readonly why: string;
  readonly split: { readonly 'not-started': number; readonly 'in-progress': number; readonly done: number; readonly parked: number };
}

export interface TodayGoal {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** 0 to 1. */
  readonly progress: number;
  /** How much of its own period has passed, 0 to 1; absent for a goal with no period, which is never behind. */
  readonly pace?: number;
  readonly behind: boolean;
  /** Its state's class, for its ring. */
  readonly class?: StateClass;
}

/** A goal as Today's bars draw it: its progress, and its own pace as its card reads it. */
export function todayGoal(r: { readonly key: string; readonly title: string; readonly workspace: string; readonly class?: StateClass; readonly goal: Pick<GoalView, 'progress' | 'pace' | 'behind'> }): TodayGoal {
  return { key: r.key, title: r.title, href: `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`, progress: r.goal.progress ?? 0, ...(r.goal.pace !== undefined ? { pace: r.goal.pace } : {}), behind: r.goal.behind === true, ...(r.class ? { class: r.class } : {}) };
}

/** One run of the reader's since yesterday: an agent's or a job's. */
export interface TodayRun {
  readonly id: string;
  readonly kind: 'agent' | 'job';
  readonly who: string;
  /** A job's run the runtime has not started reads waiting. */
  readonly state: 'working' | 'waiting' | 'stopped' | 'finished' | 'failed';
  readonly at: string;
  readonly text: string;
  readonly href: string;
}

/** What a job delivered today (VAN-5071): its job, what it made, where it opens, whether the reader opened it yet, and how many of today's runs made it. */
export interface TodayDelivery {
  readonly run: string;
  readonly times: number;
  readonly job: string;
  readonly title: string;
  readonly href: string;
  readonly at: string;
  readonly fresh: boolean;
}

export interface TodayShipped {
  readonly key: string;
  readonly title: string;
  readonly href: string;
}

/** The year's goals, each against its own period's pace (VAN-3159). */
export interface TodayGoals {
  readonly year: number;
  readonly daysLeft: number;
  readonly rows: readonly TodayGoal[];
  /** The scope whose goals these are, when they are not the reader's own: the cut the Goals place opens on for them. */
  readonly across?: string;
}

/** The reader's runs since yesterday: the first few, what needs them first, and each count over all of them. */
export interface TodayAgents {
  readonly runs: readonly TodayRun[];
  readonly total: number;
  readonly working: number;
  readonly waiting: number;
  /** Agents that stopped before they finished and still hold their work: Tidy up's batch. */
  readonly stopped: number;
  readonly failed: number;
}

/** The lanes an ask sits in. */
export type AskLane = 'approve' | 'answer' | 'decide' | 'do';

/** An item pinned to a dashboard: where it stands, whose move it is, and, at its medium size, its Done when; a goal adds its progress. */
export interface PinnedItem {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly kindName: string;
  /** Its state as a person reads it, and its class for its ring. */
  readonly state: string;
  readonly cls: 'not-started' | 'in-progress' | 'done' | 'parked';
  /** Whose move it is, for an open item. */
  readonly turn?: string;
  readonly goal?: { readonly progress: number; readonly pace?: number; readonly behind: boolean };
  /** Its Done when, each line met or not. */
  readonly criteria?: readonly { readonly line: Prose; readonly met: boolean }[];
}

/** An Orrery self-service action a person may run (VAN-5058 point 8), as Orrery lists it for them. */
export interface OrreryAction {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  /** The section Orrery's self-service page lists it under: its home, else its group. */
  readonly group?: string;
  /** Its newest run the person may see: how it ended and when. */
  readonly last?: { readonly state: string; readonly at: string; readonly href?: string };
  /** Where it opens in Orrery. */
  readonly href?: string;
}

/** One of Analytics' numbers this week (VAN-5059 point 10), as Analytics shows it to the reader. */
export interface AnalyticsTile extends AnTile {
  /** The zoom it counts over, by name. */
  readonly zoom: string;
  readonly mine: boolean;
  /** Analytics at that zoom. */
  readonly href: string;
}

/** One edition of an Orrery report: when it was published, what it said in a line, and its headline numbers. */
export interface ReportEdition {
  readonly number: number;
  readonly at: string;
  readonly summary: string;
  /** The period it covers, by key, when it was published for one. */
  readonly period?: string;
  /** Where it opens in Orrery. */
  readonly href?: string;
  readonly numbers: readonly PanelStat[];
}

/** An Orrery report a person may read (VAN-5064 point 3), its newest editions first. */
export interface OrreryReport {
  readonly key: string;
  readonly title: string;
  readonly href?: string;
  readonly editions: readonly ReportEdition[];
  /** Orrery's page that compares the two editions shown, at the large size. */
  readonly compare?: string;
}

/** The Orrery actions a person may run, the first of them, and how many there are. */
export interface OrreryActions {
  readonly actions: readonly OrreryAction[];
  readonly total: number;
  /** Orrery's self-service page. */
  readonly href?: string;
}

/** The form an Orrery action runs with, as the hub draws it (VAN-5058 point 8). */
export interface ActionForm {
  readonly id: string;
  readonly title: string;
  readonly description?: string;
  /** The inputs it asks, when the hub draws every one; absent when its form opens in Orrery. */
  readonly fields?: readonly FormField[];
  /** For an action that runs on a thing: the things the person may run it on, as `blueprint:key` and a title. */
  readonly targets?: readonly { readonly id: string; readonly title: string }[];
  /** A run waits for someone to approve it before it starts. */
  readonly approval: boolean;
  /** The action asks the person to check what they filled in before it runs, for one that is hard to undo. */
  readonly confirm: boolean;
  /** Its page in Orrery, where its own form holds every rule. */
  readonly href?: string;
}

/** A widget that points at one thing it cannot read: the thing is gone, the reader may not see it, or its source did not answer. */
export interface Unread {
  readonly missing: string;
}

/** One part of a space (VAN-5059 point 12): the space it shows, and the facts it draws. */
export type SpacePart<F extends keyof SpaceFacts, R extends keyof SpaceFacts['room'] = never> = { readonly space: SpaceRef } & Pick<SpaceFacts, F> & ([R] extends [never] ? unknown : { readonly room: Pick<SpaceFacts['room'], R> });

/** The reader's journal today. */
export interface TodayJournal {
  readonly href: string;
  readonly subjects: readonly string[];
  readonly at?: string;
}

/** What each kind of widget draws (widgets/kinds.ts). The day reads its own, live, so it carries nothing. */
export interface WidgetData {
  readonly day: null;
  /**
   * The asks in order: the first `shown` of the whole queue, then the first
   * `shown` of each lane past those, so a lane's filter lists its own asks
   * however far down the queue they sit.
   */
  readonly asks: { readonly rows: readonly TodayAsk[]; readonly shown: number; readonly total: number; readonly lanes: Readonly<Record<AskLane, number>> };
  readonly sprout: { readonly questions: readonly string[]; /** How many agents work for the reader now. */ readonly working: number };
  /** The reader's journal today (VAN-5080): the day's subjects in order, where the day opens, and when it was last written; absent while the day has no page. */
  readonly journal: TodayJournal;
  readonly agents: TodayAgents;
  /** The reader's agents' runs today on the one lane of runs (VAN-5059 point 8), from the day's start to now. */
  readonly runs: { readonly runs: readonly LaneRun[]; readonly from: string; readonly to: string };
  /** What the reader's jobs delivered today, newest first, one row for each thing however many runs made it, and how many things in all. */
  readonly delivered: { readonly rows: readonly TodayDelivery[]; readonly total: number };
  readonly goals: TodayGoals;
  readonly upkeep: { readonly batches: readonly UpkeepBatch[] };
  /** What shipped today, and how many in each hour of the hub's day. */
  readonly shipped: { readonly rows: readonly TodayShipped[]; readonly hours: readonly number[] };
  readonly programs: { readonly rows: readonly TodayProgram[] };
  readonly item: PinnedItem | Unread;
  readonly program: TodayProgram | Unread;
  readonly orrery: PanelData | Unread;
  readonly action: OrreryAction | Unread;
  readonly report: OrreryReport | Unread;
  readonly analytics: AnalyticsTile | Unread;
  readonly actions: OrreryActions | Unread;
  readonly 'space-health': (SpacePart<'health'> & Partial<Pick<SpaceFacts, 'sprints'>>) | Unread;
  readonly 'space-moves': SpacePart<'moves'> | Unread;
  readonly 'space-pulse': SpacePart<'pulse'> | Unread;
  readonly 'space-under': (SpacePart<never> & Partial<Pick<SpaceFacts, 'under'>>) | Unread;
  readonly 'space-work': SpacePart<never, 'counts' | 'total' | 'review' | 'moving'> | Unread;
  readonly 'space-goals': SpacePart<'pace'> | Unread;
  readonly 'space-decided': SpacePart<never, 'decided' | 'decidedTotal' | 'accepted' | 'proposed' | 'ruling' | 'latest'> | Unread;
  readonly 'space-incoming': SpacePart<never, 'incoming' | 'incomingTotal'> | Unread;
  readonly 'space-lead': SpacePart<never, 'lead'> | Unread;
  readonly 'space-next': (SpacePart<'hasWork', 'next' | 'nextTotal' | 'ordered' | 'review'> & Partial<Pick<SpaceFacts, 'lineup' | 'sprintLineup' | 'capacity' | 'elsewhere'>>) | Unread;
  readonly 'space-agents': SpacePart<'hasWork', 'agents'> | Unread;
  readonly 'space-orders': SpacePart<'started'> | Unread;
  readonly 'space-docs': SpacePart<'docs' | 'docsTotal' | 'library'> | Unread;
  readonly 'space-start': (SpacePart<never> & Pick<SpaceFacts['moves'], 'start'>) | Unread;
  /** A panel's source read as the person and shaped by its view (VAN-5072). */
  readonly panel: PanelData | Unread;
  /** A section is only its heading, which its slot carries. */
  readonly section: null;
}

/** One widget on a page: its kind, its size, what it points at, where Today puts it, and its kind's data. */
export type WidgetSlot =
  | { readonly [K in WidgetKind]: SlotHead & { readonly kind: K; readonly data: WidgetData[K] } }[WidgetKind]
  | (SlotHead & { readonly kind: WidgetKind; readonly failed: true });

/** What every slot carries beside its data: its size, what it points at, where Today puts it, and the words and width a dashboard gave it (VAN-5072). */
export interface SlotHead {
  readonly size: WidgetSize;
  readonly ref?: string;
  readonly place?: TodayPlace;
  readonly title?: string;
  readonly subtitle?: string;
  readonly width?: Width;
  readonly panel?: PanelSpec;
}

/** Whether a pointing widget's thing could not be read. */
export const isUnread = (d: object): d is Unread => 'missing' in d;

export interface TodayModel {
  /** When the page was read, for its date line. */
  readonly at: string;
  /** The numbers the line of counts links; they count even when a widget is hidden. */
  readonly counts: { readonly asks: number; readonly upkeep: number; readonly shipped: number; readonly behind: number; readonly goals: number; readonly stopped: number; readonly risk: number };
  /** The widgets to show, in the catalog's order, each with its place and size. */
  readonly widgets: readonly WidgetSlot[];
  /** The kinds the reader hid, for Customize. */
  readonly hidden: readonly TodayKind[];
  /** The kinds left off because they do not apply to the reader yet, for Customize to offer (VAN-5066). */
  readonly notYet: readonly TodayKind[];
  /** The kinds the reader shows before they apply. */
  readonly shown: readonly TodayKind[];
  /** The dashboards beside Today, the reader's own then those shared with them. */
  readonly tabs: HomeTabs;
  /** Each running sprint the reader owns or has work in, one line each; or, when none runs, their drafts dated to start by today (VAN-3211). */
  readonly sprints?: SprintLines;
  /** Nobody builds anything, and the reader has work that is ready to start. */
  readonly idle?: Idle;
}

/** The asks a Today model's asks widget holds; none when it is hidden. */
export const todayAsks = (m: Pick<TodayModel, 'widgets'>): readonly TodayAsk[] => m.widgets.flatMap((w) => (w.kind === 'asks' && 'data' in w ? w.data.rows : []));

/** The asks in the Inbox's own order (VAN-5024): every approval first, one another system waits on leading them, then work in flight, then the rest, then new work, each by what it frees, then its lane's order. */
export function rankAsks(rows: readonly DeskRow[]): DeskRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => isAsk(r.lane))
    .sort((a, b) => byWeight(a.r, b.r) || a.i - b.i)
    .map(({ r }) => r);
}

/** The lane an ask's row sits in on Today, where start and check read as Do. */
export const askLane = (r: Pick<DeskRow, 'lane'>): AskLane => (r.lane === 'start' || r.lane === 'check' ? 'do' : r.lane);

/**
 * The asks Today lists, in order: the next one, the `n` after it, and the
 * first `n` of each lane past those, so a lane's filter has its own rows.
 * Requests that share one need are one ask, by the first of them.
 */
export function todayRows(rows: readonly DeskRow[], n: number): DeskRow[] {
  const ranked = rankAsks(rows);
  const [next, ...rest] = ranked.filter((r) => (setOf(ranked, r)?.rows[0] ?? r) === r);
  if (!next) return [];
  const per = new Map<AskLane, number>();
  return [next, ...rest.filter((r, i) => {
    const lane = askLane(r);
    const had = per.get(lane) ?? 0;
    per.set(lane, had + 1);
    return i < n || had < n;
  })];
}

/** Today's asks without the ones the reader just acted on, their counts lowered to match, as the Desk's withoutRows does. */
export function withoutAsks(asks: WidgetData['asks'], done: ReadonlySet<string>): WidgetData['asks'] {
  const gone = asks.rows.filter((a) => done.has(a.row.id));
  if (!gone.length) return asks;
  const lanes = { ...asks.lanes };
  for (const a of gone) lanes[askLane(a.row)]--;
  return { ...asks, rows: asks.rows.filter((a) => !done.has(a.row.id)), total: asks.total - gone.length, lanes };
}

/** Questions for the chief of staff from the page's own numbers, the most pressing first; one plain question when nothing stands out. */
export function questionsOf(m: { readonly counts: Pick<TodayModel['counts'], 'asks' | 'behind'>; readonly programs: readonly TodayProgram[]; readonly agents: TodayAgents; readonly upkeep: readonly UpkeepBatch[] }): string[] {
  const out: string[] = [];
  if (m.counts.behind) out.push(`Why ${m.counts.behind === 1 ? 'is 1 goal' : `are ${m.counts.behind} goals`} behind pace?`);
  const worst = m.programs.find((x) => x.grade !== 'on track');
  if (worst) out.push(`What does ${worst.name} need from me?`);
  const failed = m.agents.runs.find((r) => r.state === 'failed');
  if (failed) out.push(`Why did ${failed.who} fail?`);
  const freed = m.upkeep.find((b) => b.form === 'freed');
  if (freed) out.push(freed.n === 1 ? 'Plan the one item that is free to start' : `Plan the ${freed.n} items that are free to start`);
  if (m.counts.asks > 1) out.push('Which ask should I clear first?');
  return out.length ? out.slice(0, 4) : ['What should I work on today?'];
}
