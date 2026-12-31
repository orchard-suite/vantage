/**
 * Today's read (VAN-5057, VAN-5058): the line of counts, then each widget
 * the reader keeps, read at its size through the widget registry
 * (`widgets/read.ts`). A widget the reader hid, or one that does not apply
 * to them yet (VAN-5066), is never read; the counts are read whatever
 * shows. A first visit meets this page too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { deskOf } from '../desk/held.ts';
import { dayOf } from '../day.ts';
import { notYet, todayPicks, type TodayWidgets } from '../prefs/today.ts';
import { factsOf } from '../widgets/applies.ts';
import { agentsToday, goalsToday, memo, programsToday, readSlot, shippedToday, type WidgetEnv } from '../widgets/read.ts';
import { spaceName } from './library.ts';
import { homeTabs } from '../dashboards/tabs.ts';
import type { TodayModel } from './today-model.ts';
import { idleToday } from './free-builders.ts';
import { todaySprints } from './sprint-lines.ts';

export interface TodayRead {
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly widgets: TodayWidgets;
  /** The shared dashboards the reader hid from their tabs. */
  readonly hiddenTabs: readonly string[];
  /** The reader asked for Today by name, so they get it whoever they are. */
  readonly named: boolean;
}

/** Today for the reader; none for a person who asks and writes in no space but their own, whose home is what they asked (VAN-3155 point 14). Who they are is read beside their queue, so it costs no trip of its own. */
export async function todayModel(ctx: AppContext, p: Principal, i: TodayRead): Promise<TodayModel | undefined> {
  const names = new Map(i.workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  const [{ desk, mine }, facts] = await Promise.all([deskOf(ctx, p, (s) => names.get(s) ?? s), factsOf(ctx, p)]);
  if (facts.asker && !i.named) return undefined;
  const inbox = Promise.resolve({ desk, mine });
  const env: WidgetEnv = { ctx, p, inbox: () => inbox, day: dayOf(), once: memo() };
  const picks = todayPicks(i.widgets, facts);
  const [widgets, goals, shipped, agents, programs, tabs, sprints, idle] = await Promise.all([Promise.all(picks.map((k) => readSlot(env, k))), goalsToday(env), shippedToday(env), agentsToday(env), programsToday(env), homeTabs(ctx, p, i.workspaces, i.hiddenTabs), todaySprints(ctx, p, (s) => names.get(s) ?? s, env.day), idleToday(ctx, p)]);
  const counts = { asks: desk.counts.all, upkeep: desk.counts.check, shipped: shipped.length, behind: goals.rows.filter((g) => g.behind).length, goals: goals.rows.length, stopped: agents.failed + agents.stopped, risk: programs.filter((x) => x.grade !== 'on track').length };
  ctx.log.debug('today.render', { userId: p.userId, asks: counts.asks, widgets: widgets.length, goals: counts.goals, shipped: counts.shipped });
  return { at: new Date().toISOString(), counts, widgets, hidden: i.widgets.hidden, notYet: notYet(i.widgets, facts), shown: i.widgets.shown, tabs, ...(sprints ? { sprints } : {}), ...(idle ? { idle } : {}) };
}
