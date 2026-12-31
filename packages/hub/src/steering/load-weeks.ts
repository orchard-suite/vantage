/**
 * Each team's load over time against the hours a week it states
 * (VAN-3050). A team is a scope, and it holds the open work it owns
 * (scopes/owning.ts) wherever that sits. An item's hours are the measured
 * agent time of its size (plan-fit.ts), spread evenly over the days its
 * forecast works it: from the day it began, or starts at the median, to
 * its median finish. Only what is left from today counts. The weeks are
 * the seven days from today, and on.
 *
 * A parent's hours are its parts'; work that waits only on proof or an
 * approval holds none (capacity.ts). An item with no size, a size not yet
 * measured, or no forecast adds no hours and is counted apart, so a load
 * is never a guess. Only the items the reader may see are read.
 */
import { hoursText, type LoadWeek, type TeamLoad } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf, shortDay } from '../day.ts';
import { forecastOf } from '../forecast/plan.ts';
import type { ItemForecast } from '../forecast/simulate.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { inService } from '../in-service.ts';
import { once } from '../load/loader.ts';
import { ownersOf } from '../scopes/owning.ts';
import { kinds as heldKinds } from '../shared/facts.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { addDays } from '../tracking/due.ts';
import { needsOf } from '../tracking/plan-fit.ts';
import { laneDone } from './capacity.ts';
import { entriesOf } from './rules.ts';

/** The most weeks ahead a load is read. */
export const LOAD_WEEKS = 26;
const DAY = 86_400_000;

interface OpenRow {
  readonly id: string;
  readonly kind_id: string;
  readonly state: string;
  readonly size: string | null;
  readonly scope: string | null;
  readonly workspace_id: string;
  readonly team: string | null;
}

/** One item's hours and the days its forecast works them. */
export interface Worked {
  readonly need: number;
  readonly forecast: Pick<ItemForecast, 'start' | 'p50'>;
  /** This timeline draws it. */
  readonly here: boolean;
}

/** The hours of some work in each week from today, spread evenly over the days its forecast works it. */
export function weeksOf(work: readonly Worked[], today: string, hours: number | undefined, max = LOAD_WEEKS): LoadWeek[] {
  const at = (d: string): number => Math.round((Date.parse(d) - Date.parse(today)) / DAY);
  const sums: { need: number; here: number }[] = [];
  for (const w of work) {
    const to = Math.max(at(w.forecast.p50), 1);
    const from = Math.min(w.forecast.start ? at(w.forecast.start) : 0, to - 1);
    const each = w.need / (to - from);
    for (let day = Math.max(0, from); day < Math.min(to, max * 7); day++) {
      const week = Math.floor(day / 7);
      while (sums.length <= week) sums.push({ need: 0, here: 0 });
      sums[week]!.need += each;
      if (w.here) sums[week]!.here += each;
    }
  }
  const half = (h: number): number => Math.round(h * 2) / 2;
  return sums.map((s, i) => ({ from: addDays(today, i * 7), need: half(s.need), here: half(s.here), over: hours !== undefined && half(s.need) > hours }));
}

/** Every open item with no parts the reader may see. */
async function openWork(ctx: AppContext, p: Principal): Promise<readonly OpenRow[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  return once(`load open\n${p.userId}`, ['items', 'item_rows', 'item_kinds', 'grants'], () =>
    ctx.dbRead.query<OpenRow>(
      `select i.id, i.kind_id, i.state, nullif(i.labels ->> 'size', '') as size, i.scope, i.workspace_id, case when i.owner_kind = 'team' then i.owner_id end as team
         from items i join item_kinds k on k.id = i.kind_id
        where i.org_id = $1 and i.class in ('not-started', 'in-progress') and coalesce(k.root, '') <> all($2::text[]) and ${inService('i.workspace_id')} and ${vis.sql}
          and not exists (select 1 from items c where c.parent_id = i.id)`,
      [p.orgId, [...NOT_WORK], ...vis.params],
    ),
  );
}

/** The items with these keys and every item below them, at any depth: a parent drawn stands for its parts. */
async function under(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<ReadonlySet<string>> {
  const rows = await ctx.dbRead.query<{ id: string }>('with recursive t(id) as (select id from items where org_id = $1 and key = any($2::text[]) union select c.id from items c join t on c.parent_id = t.id) select id from t', [orgId, [...keys]]);
  return new Set(rows.map((r) => r.id));
}

/** The load of each scope named, by its id: all its open work, and the part of it a timeline that draws these keys shows. */
export async function loadOf(ctx: AppContext, p: Principal, scopes: readonly string[], keys: readonly string[]): Promise<TeamLoad[]> {
  if (!scopes.length) return [];
  const [drawn, owners, rows, held, fc, entries] = await Promise.all([under(ctx, p.orgId, keys), ownersOf(ctx.dbRead, p.orgId), openWork(ctx, p), heldKinds(ctx.dbRead, p.orgId), forecastOf(ctx.db, p.orgId), entriesOf(ctx.dbRead, p.orgId)]);
  const want = new Set(scopes);
  const mine = rows.flatMap((r) => {
    const scope = owners.of({ scope: r.scope, workspaceId: r.workspace_id, team: r.team })?.id;
    return scope && want.has(scope) && !laneDone(held, r) ? [{ ...r, owner: scope }] : [];
  });
  const needs = await needsOf(ctx, p, mine.map((r) => ({ kindId: r.kind_id, root: null, size: r.size, ownerUser: null })));
  const today = dayOf();
  return scopes.flatMap((id) => {
    const scope = owners.byId.get(id);
    if (!scope) return [];
    const hours = entries.get(id)?.rules.hours;
    const work: Worked[] = [];
    const apart = { unsized: 0, unmeasured: 0, undated: 0 };
    mine.forEach((r, i) => {
      if (r.owner !== id) return;
      const need = needs[i];
      const forecast = fc.items[r.id];
      if (need === null) apart.unsized += 1;
      else if (need === undefined) apart.unmeasured += 1;
      else if (!forecast) apart.undated += 1;
      else work.push({ need, forecast, here: drawn.has(r.id) });
    });
    const weeks = weeksOf(work, today, hours);
    return [{ scope: id, name: scope.name, ...(hours !== undefined ? { hours } : {}), weeks, ...apart, words: loadWords(weeks, hours, apart) }];
  });
}

/** A team's load in words: its stated hours, the weeks past them, and what no hours are known for. */
export function loadWords(weeks: readonly LoadWeek[], hours: number | undefined, apart: { readonly unsized: number; readonly unmeasured: number; readonly undated: number }): string {
  const over = weeks.filter((w) => w.over);
  const top = [...weeks].sort((a, b) => b.need - a.need)[0];
  const most = top ? `${hoursText(top.need)} hours in the week of ${shortDay(top.from)}` : '';
  const head =
    hours === undefined
      ? `states no hours a week${top ? `; at most ${most}` : ''}`
      : over.length
        ? `over its ${hoursText(hours)} hours a week in ${over.length} week${over.length === 1 ? '' : 's'}, most with ${most}`
        : `within its ${hoursText(hours)} hours a week${top ? `; at most ${most}` : ''}`;
  const left = [apart.unsized ? `${apart.unsized} not sized` : '', apart.unmeasured ? `${apart.unmeasured} not measured yet` : '', apart.undated ? `${apart.undated} with no forecast` : ''].filter(Boolean).join(', ');
  return `${head}${left ? ` (${left})` : ''}`;
}
