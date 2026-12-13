/**
 * Today's model (VAN-5044 point 1): home is a short written brief of the
 * reader's day. A sentence whose numbers are links; the asks that free the
 * most, with their acts in place; questions for Sprout built from the
 * page's own numbers; the reader's programs, each a sentence with its
 * health and its split of work; the year's goals, each against its own
 * period's pace (VAN-3159); their
 * agents since yesterday; upkeep in batches; and what shipped today. Each
 * person orders and hides the sections (`today.sections`). Pure, so the
 * page in the browser draws it.
 */
import { isAsk } from '../desk/words.ts';
import type { DeskRow } from '../desk/queue.ts';
import { byWeight } from '../desk/order.ts';
import type { UpkeepBatch } from '../desk/upkeep.ts';
import type { TodaySection } from '../prefs/today.ts';
import type { StageView } from './desk-stage-model.ts';
import type { GoalView } from '../tracking/goal.ts';

/** The days left from a day (`YYYY-MM-DD`) to the end of a year, that day not counted; the day's own year by default. */
export const daysLeftIn = (day: string, year = Number(day.slice(0, 4))): number => Math.max(0, Math.round((Date.UTC(year + 1, 0, 1) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000) - 1);

/** One ask: its row, and its card's acts when the card could be read. */
export interface TodayAsk {
  readonly row: DeskRow;
  readonly stage?: StageView;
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
}

/** A goal as Today's bars draw it: its progress, and its own pace as its card reads it. */
export function todayGoal(r: { readonly key: string; readonly title: string; readonly workspace: string; readonly goal: Pick<GoalView, 'progress' | 'pace' | 'behind'> }): TodayGoal {
  return { key: r.key, title: r.title, href: `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`, progress: r.goal.progress ?? 0, ...(r.goal.pace !== undefined ? { pace: r.goal.pace } : {}), behind: r.goal.behind === true };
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

export interface TodayShipped {
  readonly key: string;
  readonly title: string;
  readonly href: string;
}

export interface TodayModel {
  /** When the page was read, for its date line. */
  readonly at: string;
  /** The sections to show, in the reader's order. */
  readonly sections: readonly TodaySection[];
  /** The sections the reader hid, for Arrange this page. */
  readonly hidden: readonly TodaySection[];
  /** The numbers the opening sentence links. */
  readonly counts: { readonly asks: number; readonly upkeep: number; readonly shipped: number; readonly behind: number };
  readonly asks: readonly TodayAsk[];
  /** Questions for Sprout, built from the page's own numbers. */
  readonly questions: readonly string[];
  readonly programs: readonly TodayProgram[];
  readonly goals: { readonly year: number; readonly daysLeft: number; readonly rows: readonly TodayGoal[] };
  readonly agents: { readonly runs: readonly TodayRun[]; readonly stopped: number };
  readonly upkeep: readonly UpkeepBatch[];
  readonly shipped: readonly TodayShipped[];
}

/** The asks in the Inbox's own order (VAN-5024): an approval another system waits on first, then work in flight, then the rest, then new work, each by what it frees, then its lane's order. */
export function rankAsks(rows: readonly DeskRow[]): DeskRow[] {
  return rows
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => isAsk(r.lane))
    .sort((a, b) => byWeight(a.r, b.r) || a.i - b.i)
    .map(({ r }) => r);
}

/** Questions for Sprout from the page's own numbers, the most pressing first; one plain question when nothing stands out. */
export function questionsOf(m: Pick<TodayModel, 'counts' | 'programs' | 'agents' | 'upkeep'>): string[] {
  const out: string[] = [];
  if (m.counts.behind) out.push(`Why ${m.counts.behind === 1 ? 'is 1 goal' : `are ${m.counts.behind} goals`} behind pace?`);
  const worst = m.programs.find((x) => x.grade !== 'on track');
  if (worst) out.push(`What does ${worst.name} need from me?`);
  const failed = m.agents.runs.find((r) => r.state === 'failed');
  if (failed) out.push(`Why did ${failed.who} fail?`);
  const freed = m.upkeep.find((b) => b.form === 'freed');
  if (freed) out.push(`Plan the ${freed.n} items that are free to start`);
  if (m.counts.asks > 1) out.push('Which ask should I clear first?');
  return out.length ? out.slice(0, 4) : ['What should I work on today?'];
}
