/**
 * Orchestrate's plans in three bands (VAN-3211, Where a plan lives): what
 * runs, what is up next, and what is past. Running holds each running plan,
 * and the work people started outside a plan as a group of its own. Up next
 * holds each draft by its start day. Past holds each closed plan, newest
 * first, and each plan put away, which one press brings back. It is a view of
 * the plans and holds no rows of its own (VAN-5059): each line is read from
 * the plan and its history when the board is read.
 *
 * Each place answers its running plans whole, and its first PAGE drafts and
 * closed plans with their lines; the rest of a band is named by key alone, so
 * a hub with years of weekly plans reads ten reviews, never fifty.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { GO_OPEN } from '../tracking/go.ts';
import { likelyDay, planFit, workdays } from '../tracking/plan-fit.ts';
import { planReview } from '../tracking/plan-review.ts';
import { laneOf } from '../tracking/zoom-read.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { timeSetting, type TimeSetting } from '../time/settings.ts';
import type { LabelValue } from '../tracking/state.ts';
import { calendarDay, dayOf } from '../day.ts';
import { itemUrl } from './work-views.ts';
import { datesText, label, stateOf, type PlanState } from './plan-page.ts';

/** The lines a band answers in full for one place; the rest come as keys. */
export const PAGE = 10;

export type Band = 'running' | 'next' | 'past';

export interface BandPlan {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** The place it falls in, by id. */
  readonly lane?: string;
  readonly band: Band;
  readonly state: PlanState;
  /** What its line says, each a phrase: its day or dates, its size, its likely finish, or its review. A running plan's day comes first, and the page puts how many need the reader after it. Empty past the first PAGE of a band. */
  readonly says: readonly string[];
}

/** The work people started outside a plan in one place: its open items. */
export interface BandOutside {
  readonly lane?: string;
  readonly items: number;
}

export interface PlanBands {
  /** Every plan of the places, running first, then up next by start day, then past, newest first. */
  readonly plans: readonly BandPlan[];
  readonly outside: readonly BandOutside[];
}

interface PlanRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly state: string;
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly since: string;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly n: number;
  readonly done: number;
}

const days = (n: number): string => `${n} day${n === 1 ? '' : 's'}`;
const gap = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** When a plan's open work likely ends, as its line says it: a day while it runs, against its end before it runs. */
export function finishText(state: 'running' | 'draft', likely: string | undefined, end: string | undefined, today: string): string | undefined {
  if (!likely) return undefined;
  if (state === 'running') return `finishes ${calendarDay(likely, today)}`;
  if (!end) return `finishes in ${days(Math.max(1, gap(today, likely)))}`;
  const by = gap(likely, end);
  return by > 0 ? `finishes ${days(by)} early` : by < 0 ? `finishes ${days(-by)} late` : 'finishes on its end day';
}

/** A plan's dates as a line says them: Dec 28 to Jan 3, or No dates. */
function datesOf(start: string | undefined, end: string | undefined, today: string): string {
  if (start && end) return datesText(start, end, today);
  return end ? `ends ${calendarDay(end, today)}` : start ? `starts ${calendarDay(start, today)}` : 'No dates';
}

async function linesOf(ctx: AppContext, p: Principal, r: PlanRow, setting: TimeSetting, today: string): Promise<string[]> {
  const state = stateOf(r);
  const start = label(r.labels['start']);
  const end = label(r.labels['end']);
  const items = `${r.n} item${r.n === 1 ? '' : 's'}`;
  if (state === 'aside') return [`Put away ${calendarDay(dayOf(r.since), today)}`, items, `${r.done} shipped`];
  if (state === 'closed') {
    const v = await planReview(ctx.dbRead, r.id);
    if (!v || v.never) return ['Never ran, so it promised nothing', `${r.done} shipped`];
    return [`Promised ${v.promised}`, `shipped ${v.shipped}`, `added ${v.added}`, `carried ${v.moved}`];
  }
  const fit = await planFit(ctx, p, { id: r.id, scope: r.scope, labels: r.labels }, today);
  const from = state === 'draft' && start && start > today ? start : today;
  const finish = finishText(state, likelyDay(setting, fit, from), end, today);
  if (state === 'running') {
    const day = start && end && start <= today ? `Day ${Math.max(1, workdays(setting, start, today).length)} of ${workdays(setting, start, end).length}` : datesOf(start, end, today);
    return [day, ...(finish ? [finish] : [])];
  }
  return [datesOf(start, end, today), items, ...(finish ? [finish] : [])];
}

const bandOf = (s: PlanState): Band => (s === 'running' ? 'running' : s === 'draft' ? 'next' : 'past');
const startOf = (r: PlanRow): string => label(r.labels['start']) ?? '9999';
/** Past is newest first: a closed plan by the day it closed, a plan put away by the day it was. */
const byPast = (a: PlanRow, b: PlanRow): number => b.since.localeCompare(a.since) || a.key.localeCompare(b.key);
const byNext = (a: PlanRow, b: PlanRow): number => startOf(a).localeCompare(startOf(b)) || a.key.localeCompare(b.key);

/** Every plan of these places in its band, with its line, and the work started outside a plan. */
export async function planBands(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], today: string = dayOf()): Promise<PlanBands> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  if (!spaces.length) return { plans: [], outside: [] };
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const lane = laneOf(places);
  const [rows, started, setting] = await Promise.all([
    ctx.dbRead.query<PlanRow>(
      `select i.id, i.key, i.title, i.class, i.state, i.labels, to_json(i.state_since) #>> '{}' as since, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope,
              (select count(*)::int from items x where x.plan_id = i.id) as n, (select count(*)::int from items x where x.plan_id = i.id and x.class = 'done') as done
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where i.org_id = $1 and i.workspace_id = any($2::text[]) and k.root = 'plan' and ${vis.sql}`,
      [p.orgId, spaces, ...vis.params],
    ),
    // A go a plan's run gave names the plan; any other is work started outside one (go.ts).
    ctx.dbRead.query<{ workspace_id: string; scope: string | null; n: number }>(
      `select g.workspace_id, coalesce(g.scope, w.scope) as scope, count(*)::int as n
         from items g join items i on i.id = g.id join workspaces w on w.id = g.workspace_id
        where g.org_id = $1 and g.workspace_id = any($2::text[]) and ${GO_OPEN} and not (g.go ? 'plan') and ${vis.sql}
        group by 1, 2`,
      [p.orgId, spaces, ...vis.params],
    ),
    timeSetting(ctx.dbRead, p.orgId),
  ]);
  const placed = rows.map((r) => ({ r, lane: lane(r), state: stateOf(r) }));
  const plans: BandPlan[] = [];
  for (const band of ['running', 'next', 'past'] as const) {
    const of = placed.filter((x) => bandOf(x.state) === band).sort((a, b) => (band === 'past' ? byPast(a.r, b.r) : byNext(a.r, b.r)));
    // Each place answers its first PAGE of a band in full; a running plan is never cut.
    const seen = new Map<string, number>();
    const full = of.map((x) => {
      const n = (seen.get(x.lane ?? '') ?? 0) + 1;
      seen.set(x.lane ?? '', n);
      return band === 'running' || n <= PAGE;
    });
    const says = await Promise.all(of.map((x, i) => (full[i] ? linesOf(ctx, p, x.r, setting, today) : [])));
    of.forEach((x, i) => plans.push({ key: x.r.key, title: x.r.title, href: itemUrl(x.r.workspace, x.r.key), ...(x.lane ? { lane: x.lane } : {}), band, state: x.state, says: says[i]! }));
  }
  const outside = new Map<string, number>();
  for (const s of started) {
    const at = lane(s) ?? '';
    outside.set(at, (outside.get(at) ?? 0) + s.n);
  }
  return { plans, outside: [...outside].map(([at, items]) => ({ ...(at ? { lane: at } : {}), items })) };
}
