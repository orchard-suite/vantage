/**
 * A sprint's burndown and velocity (VAN-3044, VAN-3211): two drawings of
 * the events its review reads (plan-review.ts), kept nowhere. The burndown
 * is the open work the sprint held at its start and at the end of each day
 * since, so work that ships, is dropped, or leaves takes the line down and
 * work that joins takes it up. The velocity is what each sprint of the same
 * list and scope that finished before had shipped when it closed. Neither
 * is a forecast, and no forecast reads them.
 *
 * Work is counted in the hours its sizes measure (sizes.ts) when every item
 * drawn has a measured size, else in items: a sum of some sizes would read
 * as less work than there is. A size is read as it is now.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { timeSetting } from '../time/settings.ts';
import { reachOf, visibleWhere } from './access.ts';
import { hoursText } from '@vantage/layout';
import { needsOf, workdays, type FitItem } from './plan-fit.ts';
import { eventsOf, planIn, planWindow, pos, workHistory, type Ev } from './plan-review.ts';
import { addDays } from './plan-run.ts';
import type { ItemState } from './state.ts';

export type WorkUnit = 'hours' | 'items';

export interface Burndown {
  readonly unit: WorkUnit;
  /** The open work it started with, and what is open now, or was when it closed. */
  readonly opened: number;
  readonly left: number;
  /** Open work at the end of each day from the day it started, then none for the days ahead. */
  readonly days: readonly { readonly day: string; readonly left: number | null; /** What a steady pace over its workdays would leave. */ readonly even: number | null }[];
  /** How many items joined it after it started, and how many were taken out of it. */
  readonly joined: number;
  readonly out: number;
}

export interface Velocity {
  readonly unit: WorkUnit;
  /** What each finished sprint had shipped when it closed, the oldest first. */
  readonly sprints: readonly { readonly key: string; readonly title: string; readonly shipped: number }[];
  readonly average: number;
}

export interface SprintCharts {
  /** Both in one line of words. */
  readonly says: string;
  readonly burndown: Burndown;
  /** None until a sprint of its list has finished. */
  readonly velocity?: Velocity;
}

/** How many finished sprints the velocity holds. */
const SPRINTS = 6;
/** The most days a burndown draws: a sprint left running for longer shows its first year. */
const DAYS = 366;

const HELD = ['created', 'planned', 'moved'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayLabel = (v: unknown): string | undefined => (typeof v === 'string' && DAY.test(v.trim()) ? v.trim() : undefined);
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

/** Each item's weight, and the unit they share. */
function weigh(needs: readonly (number | null | undefined)[]): { readonly unit: WorkUnit; readonly each: readonly number[] } {
  const hours = needs.flatMap((n) => (typeof n === 'number' ? [n] : []));
  return hours.length && hours.length === needs.length ? { unit: 'hours', each: hours } : { unit: 'items', each: needs.map(() => 1) };
}

/** The burndown of a sprint that ran, from its work's events in order, each item with its weight; the event that closed it ends the line. */
export function burndownOf(o: { readonly plan: string; readonly start: Ev; readonly close?: Ev | undefined; readonly end: string; readonly today: string; readonly work: readonly { readonly events: readonly Ev[]; readonly weight: number }[]; readonly unit: WorkUnit; readonly workdays: readonly string[] }): Burndown {
  const from = pos(o.start);
  const to = o.close && pos(o.close);
  const change = new Map<string, number>();
  let opened = 0;
  let joined = 0;
  let out = 0;
  for (const { events, weight } of o.work) {
    let inIt = false;
    let open = true;
    let began = false;
    let was = false;
    const begin = (): void => {
      began = true;
      was = inIt;
      if (inIt && open) opened += weight;
    };
    let joins = false;
    for (const e of events) {
      if (to !== undefined && pos(e) >= to) break;
      if (!began && pos(e) > from) begin();
      const before = inIt && open;
      if (e.type === 'planned') inIt = planIn(e) === o.plan;
      else open = e.data['class'] !== 'done' && e.data['class'] !== 'parked';
      if (!began) continue;
      if (inIt && !was) joins = true;
      const step = Number(inIt && open) - Number(before);
      if (step) change.set(dayOf(e.at), (change.get(dayOf(e.at)) ?? 0) + step * weight);
    }
    if (!began) begin();
    if (joins) joined++;
    if ((was || joins) && !inIt) out++;
  }
  const first = dayOf(o.start.at);
  const lastRead = o.close ? dayOf(o.close.at) : o.today;
  const last = o.end > lastRead ? o.end : lastRead;
  const steady = o.workdays.filter((d) => d >= first && d <= o.end).length;
  const days: Burndown['days'][number][] = [];
  let left = opened;
  let gone = 0;
  const work = new Set(o.workdays);
  for (let day = first; day <= last && days.length < DAYS; day = addDays(day, 1)) {
    left += change.get(day) ?? 0;
    if (work.has(day) && day <= o.end) gone++;
    days.push({ day, left: day <= lastRead ? left : null, even: steady && day <= o.end ? (opened * (steady - gone)) / steady : null });
  }
  return { unit: o.unit, opened, left: opened + sum([...change.values()]), days, joined, out };
}

interface WorkRow {
  readonly id: string;
  readonly plan_id: string | null;
  readonly kind_id: string;
  readonly root: string | null;
  readonly size: string | null;
}

const WORK_SQL = `select i.id, i.plan_id, i.kind_id, k.root, nullif(trim(i.labels ->> 'size'), '') as size from items i join item_kinds k on k.id = i.kind_id`;
const fitItem = (r: WorkRow): FitItem => ({ kindId: r.kind_id, root: r.root, size: r.size, ownerUser: null });

/** The charts of a sprint as its reader may see its work: none for a plan with no dates, or one that never ran. */
export async function sprintCharts(ctx: AppContext, p: Principal, plan: ItemState, today: string = dayOf()): Promise<SprintCharts | undefined> {
  const end = dayLabel(plan.labels['end']);
  if (!end || !dayLabel(plan.labels['start'])) return undefined;
  const { start, close } = await planWindow(ctx.dbRead, plan.id);
  // One stopped back to a draft, or put away, is no sprint until it runs again.
  if (!start || (!close && plan.class !== 'in-progress')) return undefined;
  const reach = await reachOf(ctx, p);
  const [history, setting, velocity] = await Promise.all([workHistory(ctx.dbRead, plan.id, start, HELD), timeSetting(ctx.dbRead, p.orgId), velocityOf(ctx, p, plan, close, reach)]);
  const vis = visibleWhere(reach, 2);
  const rows = await ctx.dbRead.query<WorkRow>(`${WORK_SQL} where i.id = any($1::text[]) and ${vis.sql}`, [[...history.keys()], ...vis.params]);
  // What only passed by before the start or after the close weighs nothing, and never sets the unit.
  const held = rows.filter((r) => heldWhile(history.get(r.id)!, plan.id, start, close));
  const { unit, each } = weigh(await needsOf(ctx, p, held.map(fitItem)));
  const work = held.map((r, i) => ({ events: history.get(r.id)!, weight: each[i]! }));
  const burndown = burndownOf({ plan: plan.id, start, close, end, today, work, unit, workdays: workdays(setting, dayOf(start.at), end) });
  return { says: chartsLine(burndown, velocity), burndown, ...(velocity ? { velocity } : {}) };
}

/** Whether a plan held an item, open, at any moment it ran. */
function heldWhile(events: readonly Ev[], plan: string, start: Ev, close: Ev | undefined): boolean {
  let inIt = false;
  let open = true;
  let atStart = false;
  for (const e of events) {
    if (close && pos(e) >= pos(close)) break;
    if (e.type === 'planned') inIt = planIn(e) === plan;
    else open = e.data['class'] !== 'done' && e.data['class'] !== 'parked';
    if (pos(e) < pos(start)) atStart = inIt && open;
    else if (inIt && open) return true;
  }
  return atStart;
}

/** What the sprints of one list and scope shipped, up to the one read when it closed; work that opened again and left counts for none. */
async function velocityOf(ctx: AppContext, p: Principal, plan: ItemState, close: Ev | undefined, reach: Awaited<ReturnType<typeof reachOf>>): Promise<Velocity | undefined> {
  const vis = visibleWhere(reach, 6);
  const plans = await ctx.dbRead.query<{ id: string; key: string; title: string }>(
    `select i.id, i.key, i.title from items i
      where i.org_id = $1 and i.kind_id = $2 and i.scope is not distinct from $3 and i.class = 'done' and i.labels ? 'start' and i.labels ? 'end'
        and ($4::timestamptz is null or i.state_since <= $4::timestamptz + interval '1 second')
        and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'class' = 'in-progress') and ${vis.sql}
      order by i.state_since desc, i.key desc limit $5`,
    [p.orgId, plan.kindId, plan.scope, close?.at ?? null, SPRINTS, ...vis.params],
  );
  if (!plans.length) return undefined;
  plans.reverse();
  const seen = visibleWhere(reach, 2);
  const rows = await ctx.dbRead.query<WorkRow>(`${WORK_SQL} where i.plan_id = any($1::text[]) and ${seen.sql}`, [plans.map((x) => x.id), ...seen.params]);
  const [closes, history] = await Promise.all([eventsOf(ctx.dbRead, plans.map((x) => x.id), ['moved']), eventsOf(ctx.dbRead, rows.map((r) => r.id), HELD)]);
  const shipped = rows.filter((r) => {
    const at = closes.get(r.plan_id!)?.at(-1);
    const before = (history.get(r.id) ?? []).filter((e) => at && pos(e) < pos(at));
    return planIn(before.findLast((e) => e.type === 'planned')) === r.plan_id && before.findLast((e) => e.type !== 'planned')?.data['class'] === 'done';
  });
  const { unit, each } = weigh(await needsOf(ctx, p, shipped.map(fitItem)));
  const sprints = plans.map((x) => ({ key: x.key, title: x.title, shipped: sum(shipped.map((r, i) => (r.plan_id === x.id ? each[i]! : 0))) }));
  return { unit, sprints, average: sum(sprints.map((s) => s.shipped)) / sprints.length };
}

/** An amount of work as a person says it: 25½ hours, 1 item. */
export const workText = (n: number, unit: WorkUnit): string => (unit === 'hours' ? `${hoursText(n)} ${hoursText(n) === '1' || hoursText(n) === '½' ? 'hour' : 'hours'}` : `${hoursText(n)} ${n === 1 ? 'item' : 'items'}`);

/** What the charts say in a line: the work left of what it started with, and what a sprint ships on average. */
function chartsLine(b: Burndown, v: Velocity | undefined): string {
  const moved = [b.joined ? `${b.joined} joined` : '', b.out ? `${b.out} taken out` : ''].filter(Boolean).join(', ');
  return [`${workText(b.left, b.unit)} left, ${workText(b.opened, b.unit)} at the start${moved ? ` (${moved})` : ''}`, v ? `${v.sprints.length === 1 ? `${v.sprints[0]!.title} shipped` : 'Sprints ship'} ${workText(v.average, v.unit)}${v.sprints.length === 1 ? '' : ' on average'}` : ''].filter(Boolean).join('. ');
}

/** The `#burndown` part of a plan, for an agent: a line a day, then what each sprint before shipped. */
export async function burndownPart(ctx: AppContext, p: Principal, plan: ItemState): Promise<string> {
  const c = await sprintCharts(ctx, p, plan);
  if (!c) return `${plan.key} has no burndown: a plan has one once it has a start and an end and has run`;
  const { burndown: b, velocity: v } = c;
  return [
    `${plan.key} burndown, in ${b.unit}: ${c.says}`,
    'day  left  at an even pace',
    ...b.days.map((d) => `${d.day}  ${d.left === null ? '-' : hoursText(d.left)}  ${d.even === null ? '-' : hoursText(d.even)}`),
    ...(v ? [`velocity, in ${v.unit}, what each finished sprint shipped: ${v.sprints.map((s) => `${s.key} (${s.title}) ${hoursText(s.shipped)}`).join(', ')}`] : []),
    'read from the events of its work; it is no forecast (VAN-3044)',
  ].join('\n');
}
