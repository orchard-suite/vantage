/**
 * Whether a plan fits (VAN-3211): the hours its open work needs against
 * the hours left to do it, before its end. It warns and never stops
 * anyone. Every figure is measured, never guessed:
 *
 * - An item needs the median agent time its kind's finished items of its
 *   size took (sizes.ts), once enough of them were timed. An item with no
 *   size, or a size not yet measured, adds nothing and is counted apart.
 * - Builders give the agent hours a workday of the last month gave, over
 *   the plan's workdays left. The builder limit is named beside them.
 * - People give their workday hours (the time settings) less the time
 *   already planned for them (the time system), over the same days, for
 *   each person who owns people's work in the plan.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { expectedOn, timeSetting, type TimeSetting } from '../time/settings.ts';
import { plannedOf } from '../time/planned.ts';
import { kindById } from './kinds.ts';
import { sizesOf, SIZE_SAMPLE, type SizeRow } from './sizes.ts';
import { NOT_BUILDERS } from './order-items.ts';
import { buildersLimit } from './fuse.ts';
import { addDays } from './plan-run.ts';
import type { ItemState } from './state.ts';

/** How many days back the builders' pace is read. */
export const PACE_DAYS = 30;

/** One open item of a plan, as the fit reads it. */
export interface FitItem {
  readonly kindId: string;
  readonly root: string | null;
  readonly size: string | null;
  readonly ownerUser: string | null;
}

export interface Fit {
  /** Hours the measured open work needs. */
  readonly need: number;
  /** Hours left to do it, when the plan has an end. */
  readonly have?: number;
  readonly people?: number;
  readonly builders?: { readonly hours: number; readonly limit?: number };
  readonly days?: number;
  /** Hours of work a workday gives: the builders' pace, with the people's free hours when the plan has an end. */
  readonly pace?: number;
  /** Open items with no size, and with a size not yet measured. */
  readonly unsized: number;
  readonly unmeasured: number;
}

/** Each item's need in hours, by its kind and size; undefined when its size is not measured yet. */
export async function needsOf(ctx: AppContext, p: Principal, items: readonly FitItem[]): Promise<(number | null | undefined)[]> {
  const sizes = new Map<string, SizeRow[]>();
  for (const id of new Set(items.map((i) => i.kindId))) {
    const k = await kindById(ctx.dbRead, id);
    if (k) sizes.set(id, await sizesOf(ctx, p, { id, definition: k.definition }));
  }
  return items.map((i) => {
    if (!i.size) return null;
    const row = sizes.get(i.kindId)?.find((s) => s.size === i.size);
    return row?.time && row.time.timed >= SIZE_SAMPLE ? row.time.median / 3600 : undefined;
  });
}

/** The workdays in [from, to], by the organization's expected hours. */
export function workdays(s: TimeSetting, from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (expectedOn(s, d) > 0) out.push(d);
  return out;
}

const people = (root: string | null): boolean => (NOT_BUILDERS as readonly string[]).includes(root ?? '');

/** The fit of a plan's open work, from today to its end. */
export async function fitOf(ctx: AppContext, p: Principal, plan: { readonly scope: string | null; readonly start?: string; readonly end?: string }, items: readonly FitItem[], today: string, needs?: readonly (number | null | undefined)[]): Promise<Fit> {
  const each = needs ?? (await needsOf(ctx, p, items));
  const need = each.reduce<number>((t, n) => t + (n ?? 0), 0);
  const counts = { unsized: each.filter((n) => n === null).length, unmeasured: each.filter((n) => n === undefined).length };
  const setting = await timeSetting(ctx.dbRead, p.orgId);
  const paceFrom = addDays(today, -PACE_DAYS);
  const [ran] = await ctx.dbRead.query<{ seconds: number | null }>(
    `select sum((e.data -> 'run' ->> 'seconds')::float8) as seconds from item_events e join items i on i.id = e.item_id
      where i.org_id = $1 and e.type = 'ran' and e.data -> 'run' ? 'seconds' and e.at >= $2::date and e.at < $3::date`,
    [p.orgId, paceFrom, addDays(today, 1)],
  );
  const paceDays = workdays(setting, paceFrom, today).length;
  const perDay = paceDays ? Number(ran?.seconds ?? 0) / 3600 / paceDays : 0;
  if (!plan.end || plan.end < today) return { need, ...(perDay > 0 ? { pace: perDay } : {}), ...counts };
  const from = plan.start && plan.start > today ? plan.start : today;
  const days = workdays(setting, from, plan.end);
  const limit = await buildersLimit(ctx.dbRead, p.orgId, plan.scope);
  const builders = { hours: perDay * days.length, ...(limit !== undefined ? { limit } : {}) };
  const owners = [...new Set(items.filter((i) => people(i.root) && i.ownerUser).map((i) => i.ownerUser!))];
  let free = 0;
  for (const u of owners) {
    const planned = await plannedOf(ctx.dbRead, p.orgId, u, from, addDays(plan.end, 1));
    for (const d of days) free += Math.max(0, expectedOn(setting, d) - planned.filter((x) => x.day === d).reduce((t, x) => t + x.hours, 0));
  }
  const pace = days.length ? perDay + free / days.length : perDay;
  return { need, have: free + builders.hours, ...(owners.length ? { people: free } : {}), builders, days: days.length, ...(pace > 0 ? { pace } : {}), ...counts };
}

/** Hours to the half hour, as a person says them: 25½, ½, 3. */
export function hoursText(h: number): string {
  const half = Math.round(h * 2) / 2;
  const whole = Math.floor(half);
  return half - whole ? `${whole || ''}½` : String(whole);
}

/** The fit as its line: whether it fits, its hours, and where they come from. */
export function fitLine(f: Fit): { readonly fits?: boolean; readonly head: string; readonly hours: string; readonly from?: string } {
  const apart = [f.unsized ? `${f.unsized} not sized` : '', f.unmeasured ? `${f.unmeasured} not measured yet` : ''].filter(Boolean).join(', ');
  if (f.have === undefined) return { head: 'No end day', hours: `${hoursText(f.need)} hours of work`, ...(apart ? { from: apart } : {}) };
  const fits = f.need <= f.have;
  const days = `${f.days} day${f.days === 1 ? '' : 's'}`;
  const builders = !f.builders?.hours ? 'builders not measured yet' : f.builders.limit !== undefined ? `${f.builders.limit} builder${f.builders.limit === 1 ? '' : 's'} for ${days}` : `builders for ${days}`;
  const people = f.people !== undefined ? `people ${hoursText(f.people)} h free on their workdays, ` : '';
  const from = [`${people}${builders}, less the sizes`, apart].filter(Boolean).join(' · ');
  return { fits, head: fits ? 'Fits' : `Over by ${hoursText(f.need - f.have)} h`, hours: `${hoursText(f.need)} of ${hoursText(f.have)} hours`, from };
}

/** A plan's fit as one read: its open work, every item of it the hub keeps, against its dates. */
export async function planFit(ctx: AppContext, p: Principal, plan: Pick<ItemState, 'id' | 'scope' | 'labels'>, today: string): Promise<Fit> {
  const rows = await ctx.dbRead.query<{ kind_id: string; root: string | null; size: string | null; owner_user: string | null }>(
    `select i.kind_id, k.root, i.labels ->> 'size' as size, case when i.owner_kind = 'user' then i.owner_id end as owner_user
       from items i join item_kinds k on k.id = i.kind_id where i.plan_id = $1 and i.class not in ('done', 'parked')`,
    [plan.id],
  );
  const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const start = text(plan.labels['start']);
  const end = text(plan.labels['end']);
  return fitOf(ctx, p, { scope: plan.scope, ...(start ? { start } : {}), ...(end ? { end } : {}) }, rows.map((r) => ({ kindId: r.kind_id, root: r.root, size: r.size, ownerUser: r.owner_user })), today);
}

/** The day the open work likely ends if it goes on from `from` at the plan's pace: none until its work and its pace are measured. */
export function likelyDay(s: TimeSetting, f: Fit, from: string): string | undefined {
  if (!f.pace || f.need <= 0) return undefined;
  let left = Math.max(1, Math.ceil(f.need / f.pace - 1e-9));
  for (let d = from, n = 0; n < 400; d = addDays(d, 1), n++) if (expectedOn(s, d) > 0 && --left === 0) return d;
  return undefined;
}

/** How many questions to people the work of `open` items a builder takes likely asks: the rate the organization's finished work of the last quarter asked at, once enough of it finished. */
export async function questionsLikely(ctx: AppContext, orgId: string, open: number): Promise<number | undefined> {
  const [r] = await ctx.dbRead.query<{ items: number; asked: number }>(
    `with done as (select i.id from items i join item_kinds k on k.id = i.kind_id
       where i.org_id = $1 and i.class = 'done' and i.state_since > now() - interval '90 days' and coalesce(k.root, '') <> all($2::text[]))
     select (select count(*)::int from done) as items, (select count(*)::int from item_events e where e.item_id in (select id from done) and e.type = 'asked') as asked`,
    [orgId, [...NOT_BUILDERS]],
  );
  if (!r || r.items < SIZE_SAMPLE) return undefined;
  return Math.round((r.asked / r.items) * open);
}
