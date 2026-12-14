/**
 * Today's read (VAN-5057, VAN-5058): the line of counts, then each widget
 * the reader keeps, read at its size through the widget registry
 * (`widgets/read.ts`). A widget the reader hid is never read; the counts
 * are read whatever shows.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { deskOf } from '../desk/held.ts';
import { dayOf } from '../day.ts';
import { todayPicks, type TodayWidgets } from '../prefs/today.ts';
import { WIDGET_KINDS } from '../widgets/kinds.ts';
import { agentsToday, goalsToday, memo, programsToday, readSlot, shippedToday, type WidgetEnv } from '../widgets/read.ts';
import { spaceName } from './library.ts';
import type { TodayModel } from './today-model.ts';

export interface TodayRead {
  readonly workspaces: readonly AccessibleWorkspace[];
  /** The documents the reader can open: a reader with nothing yet meets the Welcome, not Today. */
  readonly documents: readonly { readonly form: string }[];
  readonly widgets: TodayWidgets;
}

/** Today for the reader; none for a reader with nothing on it and nothing written yet. */
export async function todayModel(ctx: AppContext, p: Principal, i: TodayRead): Promise<TodayModel | undefined> {
  const names = new Map(i.workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  const { desk, mine } = await deskOf(ctx, p, (s) => names.get(s) ?? s);
  if (!desk.rows.length && !desk.mentioned.length && !mine.running.total && !mine.stopped.total && !mine.elsewhere?.error && i.documents.every((d) => d.form === 'kind')) return undefined;
  const env: WidgetEnv = { ctx, p, desk, mine, day: dayOf(), once: memo() };
  const picks = todayPicks(i.widgets);
  const [widgets, goals, shipped, agents, programs] = await Promise.all([Promise.all(picks.map((k) => readSlot(env, k))), goalsToday(env), shippedToday(env), agentsToday(env), programsToday(env)]);
  const counts = { asks: desk.counts.all, upkeep: desk.counts.check, shipped: shipped.length, behind: goals.rows.filter((g) => g.behind).length, goals: goals.rows.length, stopped: agents.failed + agents.stopped, risk: programs.filter((x) => x.grade !== 'on track').length };
  ctx.log.debug('today.render', { userId: p.userId, asks: counts.asks, widgets: widgets.length, goals: counts.goals, shipped: counts.shipped });
  return { at: new Date().toISOString(), counts, widgets, hidden: WIDGET_KINDS.filter((k) => !picks.some((x) => x.kind === k)) };
}
