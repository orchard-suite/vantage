/**
 * What Orchestrate reads of each place beside its open work (VAN-3180):
 * the epics it shipped lately, the day it was last touched, and whether it
 * keeps a roadmap, with the goals its work is toward, each once for every
 * place, through the one visibility rule.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from './access.ts';
import { WORK_ROOT } from './open-rows.ts';
import type { SchedulePlace } from './schedule.ts';
import { kinds } from '../shared/facts.ts';
import { linesUp } from './kinds.ts';
import { itemUrl } from '../web/work-views.ts';

/** Days of finished epics a place counts as shipped, as the map keeps them (MAP_DAYS). */
export const SHIPPED_DAYS = 90;

export interface PlaceFacts {
  /** The places that keep a roadmap: a space of theirs holds a type built on the roadmap item. Any other keeps plain lists, and is never read in epics. */
  readonly roadmaps: ReadonlySet<string>;
  /** Epics each place finished in the last SHIPPED_DAYS, by place id; the items of a place that keeps plain lists. */
  readonly shipped: ReadonlyMap<string, number>;
  /** The day each place's open work last changed, by place id. */
  readonly touched: ReadonlyMap<string, string>;
}

/** The state of the item (aliased `i`) is the one its type keeps work set aside in. */
export const ASIDE = "exists (select 1 from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state and coalesce((s ->> 'aside')::boolean, false))";

interface Placed {
  readonly workspace_id: string;
  readonly scope: string | null;
}

/** The place an item falls in, by the places' own rule. */
const laneOf =
  (places: readonly SchedulePlace[]) =>
  (r: Placed): string | undefined =>
    places.find((p) => p.workspaces.includes(r.workspace_id) && (!p.holds || p.holds(r.workspace_id, r.scope)))?.id;

/** Every place's shipped epics and last touch, for one reader. */
export async function placeFacts(ctx: AppContext, p: Principal, places: readonly SchedulePlace[]): Promise<PlaceFacts> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  if (!spaces.length) return { roadmaps: new Set(), shipped: new Map(), touched: new Map() };
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const lane = laneOf(places);
  const head = 'from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.workspace_id = any($2::text[])';
  const args = [p.orgId, spaces, ...vis.params];
  const planned = await kinds(ctx.dbRead, p.orgId);
  const [shipped, touched] = await Promise.all([
    ctx.dbRead.query<Placed & { n: string | number }>(
      `select i.workspace_id, coalesce(i.scope, w.scope) as scope, count(*) as n
         ${head} and i.class = 'done' and i.state_since > now() - make_interval(days => ${SHIPPED_DAYS}) and ${vis.sql}
          and ((k.root = 'roadmap-item' and i.parent_id is null)
            or (${WORK_ROOT} and not exists (select 1 from item_kinds r where r.workspace_id = i.workspace_id and r.root = 'roadmap-item') and not exists (select 1 from items c where c.parent_id = i.id)))
        group by 1, 2`,
      args,
    ),
    ctx.dbRead.query<Placed & { last: string }>(
      `select i.workspace_id, coalesce(i.scope, w.scope) as scope, max(i.updated_at)::date::text as last
         ${head} and i.class in ('not-started', 'in-progress') and ${vis.sql} group by 1, 2`,
      args,
    ),
  ]);
  // The spaces with a roadmap kind, from the kinds every process holds.
  const inSpaces = new Set(spaces);
  const plannedIn = new Set(planned.rows.filter((k) => linesUp(k.definition) && inSpaces.has(k.workspace_id)).map((k) => k.workspace_id));
  const shippedBy = new Map<string, number>();
  for (const r of shipped) {
    const at = lane(r);
    if (at) shippedBy.set(at, (shippedBy.get(at) ?? 0) + Number(r.n));
  }
  const touchedBy = new Map<string, string>();
  for (const r of touched) {
    const at = lane(r);
    if (at && r.last > (touchedBy.get(at) ?? '')) touchedBy.set(at, r.last);
  }
  return {
    roadmaps: new Set(places.filter((x) => x.workspaces.some((w) => plannedIn.has(w))).map((x) => x.id)),
    shipped: shippedBy,
    touched: touchedBy,
  };
}

/** Items by id as keys and titles, in the order given, leaving out any the reader may not see. */
export async function itemsById(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<{ readonly id: string; readonly key: string; readonly title: string; readonly href: string }[]> {
  if (!ids.length) return [];
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ id: string; key: string; title: string; workspace: string }>(
    `select i.id, i.key, i.title, w.slug as workspace from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[]) and ${vis.sql}`,
    [p.orgId, [...ids], ...vis.params],
  );
  const by = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const r = by.get(id);
    return r ? [{ id: r.id, key: r.key, title: r.title, href: itemUrl(r.workspace, r.key) }] : [];
  });
}

/** The reader's open goals and the goals of the places drawn, soonest first: what a filter picks work toward. */
export async function goalsOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], limit = 40): Promise<{ readonly key: string; readonly title: string }[]> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const rows = await ctx.dbRead.query<{ key: string; title: string }>(
    `select i.key, i.title from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'goal' and i.class in ('not-started', 'in-progress') and (i.workspace_id = any($2::text[]) or (i.owner_kind = 'user' and i.owner_id = $3)) and ${vis.sql}
      order by i.labels ->> 'end' nulls last, i.key limit ${limit}`,
    [p.orgId, spaces, p.userId, ...vis.params],
  );
  return rows;
}
