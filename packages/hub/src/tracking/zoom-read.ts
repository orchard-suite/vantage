/**
 * What Orchestrate reads beside the schedule (VAN-0032, VAN-3180): the
 * schedule holds only open work, so the sprints of each place and how each
 * stands, the epics each place shipped lately, the work set aside on the
 * shelf, and the day each place was last touched are read here, once for
 * every place, through the one visibility rule.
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

/** How a sprint stands: running, a draft not started, or closed. */
export type SprintState = 'running' | 'draft' | 'closed';

export interface ZoomSprint {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** The place it falls in, by id. */
  readonly lane?: string;
  readonly state: SprintState;
  readonly start?: string;
  readonly end?: string;
  /** Items planned in it, and how many of them shipped. */
  readonly items: number;
  readonly shipped: number;
}

/** A thing on the shelf: work its owner set aside, which keeps its progress. */
export interface ShelfRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly lane?: string;
  /** An epic, a sprint, or a single item. */
  readonly what: 'epic' | 'sprint' | 'item';
  /** The day it was set aside. */
  readonly since: string;
  /** The state it left, which bringing it back returns it to, by id and in words. */
  readonly back?: { readonly state: string; readonly text: string };
  /** What brings it back, as its shelf label says: owner, a day, or an item's key. */
  readonly until?: string;
  /** The item whose end brings it back, where the reader may see it. */
  readonly untilItem?: { readonly key: string; readonly title: string; readonly href: string };
}

export interface PlaceFacts {
  readonly sprints: readonly ZoomSprint[];
  /** The places that keep a roadmap: a space of theirs holds a type built on the roadmap item. Any other keeps plain lists, and is never read in epics. */
  readonly roadmaps: ReadonlySet<string>;
  /** Epics each place finished in the last SHIPPED_DAYS, by place id; the items of a place that keeps plain lists. */
  readonly shipped: ReadonlyMap<string, number>;
  readonly shelf: readonly ShelfRow[];
  /** The day each place's open work last changed, by place id. */
  readonly touched: ReadonlyMap<string, string>;
}

/** The state of the item (aliased `i`) is the one its type keeps work set aside in. */
export const ASIDE = "exists (select 1 from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state and coalesce((s ->> 'aside')::boolean, false))";

/** The same rule for a read of many items, from the held kinds' states: the few state names that set work aside are `$n`, which an item's state is checked against first, and each kind with its state is `$n+1`, as `kind:state`. */
const setAside = (n: number): string => `i.state = any($${n}::text[]) and (i.kind_id || ':' || i.state) = any($${n + 1}::text[])`;

interface Placed {
  readonly workspace_id: string;
  readonly scope: string | null;
}

/** The place an item falls in, by the places' own rule. */
const laneOf =
  (places: readonly SchedulePlace[]) =>
  (r: Placed): string | undefined =>
    places.find((p) => p.workspaces.includes(r.workspace_id) && (!p.holds || p.holds(r.workspace_id, r.scope)))?.id;

/** An item's key, as a shelf label names the item whose end brings work back. */
const KEY = /^[A-Z][A-Z0-9]*-\d+$/;

const STATE: Readonly<Record<string, SprintState>> = { 'in-progress': 'running', 'not-started': 'draft', done: 'closed' };

/** Every place's sprints, shipped epics, shelf, and last touch, for one reader. */
export async function placeFacts(ctx: AppContext, p: Principal, places: readonly SchedulePlace[]): Promise<PlaceFacts> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  if (!spaces.length) return { sprints: [], roadmaps: new Set(), shipped: new Map(), shelf: [], touched: new Map() };
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const lane = laneOf(places);
  const head = 'from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.workspace_id = any($2::text[])';
  const args = [p.orgId, spaces, ...vis.params];
  const planned = await kinds(ctx.dbRead, p.orgId);
  const aside = planned.rows.flatMap((k) => k.definition.states.filter((s) => s.aside).map((s) => ({ kind: k.id, state: s.id })));
  type Base = Placed & { key: string; title: string; workspace: string };
  const [plans, shipped, shelf, touched] = await Promise.all([
    ctx.dbRead.query<Base & { class: string; start: string | null; end: string | null; n: string | number; done: string | number }>(
      `select i.key, i.title, i.class, i.labels ->> 'start' as start, i.labels ->> 'end' as end, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope,
              (select count(*) from items x where x.plan_id = i.id) as n, (select count(*) from items x where x.plan_id = i.id and x.class = 'done') as done
         ${head} and k.root = 'plan' and i.class <> 'parked' and not ${ASIDE} and ${vis.sql}
        order by i.labels ->> 'end' nulls last, i.key`,
      args,
    ),
    ctx.dbRead.query<Placed & { n: string | number }>(
      `select i.workspace_id, coalesce(i.scope, w.scope) as scope, count(*) as n
         ${head} and i.class = 'done' and i.state_since > now() - make_interval(days => ${SHIPPED_DAYS}) and ${vis.sql}
          and ((k.root = 'roadmap-item' and i.parent_id is null)
            or (${WORK_ROOT} and not exists (select 1 from item_kinds r where r.workspace_id = i.workspace_id and r.root = 'roadmap-item') and not exists (select 1 from items c where c.parent_id = i.id)))
        group by 1, 2`,
      args,
    ),
    ctx.dbRead.query<Base & { root: string; since: Date; back: string | null; back_text: string | null; until: string | null }>(
      `select i.key, i.title, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, k.root, i.state_since as since,
              i.entered_from as back, (select bs ->> 'text' from jsonb_array_elements(k.definition -> 'states') bs where bs ->> 'id' = i.entered_from) as back_text,
              i.labels ->> 'shelf' as until
         ${head} and i.class = 'not-started' and ${setAside(args.length + 1)} and ${vis.sql}
        order by i.state_since desc limit 200`,
      [...args, [...new Set(aside.map((a) => a.state))], aside.map((a) => `${a.kind}:${a.state}`)],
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
  const untilKeys = [...new Set(shelf.flatMap((r) => (r.until && KEY.test(r.until) ? [r.until] : [])))];
  const untilBy = new Map(
    untilKeys.length
      ? (
          await ctx.dbRead.query<{ key: string; title: string; workspace: string }>(`select i.key, i.title, w.slug as workspace from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[]) and ${vis.sql}`, [p.orgId, untilKeys, ...vis.params])
        ).map((r) => [r.key, { key: r.key, title: r.title, href: itemUrl(r.workspace, r.key) }] as const)
      : [],
  );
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
    sprints: plans.map((r) => {
      const at = lane(r);
      return { key: r.key, title: r.title, href: itemUrl(r.workspace, r.key), ...(at ? { lane: at } : {}), state: STATE[r.class] ?? 'draft', ...(r.start ? { start: r.start } : {}), ...(r.end ? { end: r.end } : {}), items: Number(r.n), shipped: Number(r.done) };
    }),
    roadmaps: new Set(places.filter((x) => x.workspaces.some((w) => plannedIn.has(w))).map((x) => x.id)),
    shipped: shippedBy,
    shelf: shelf.map((r) => {
      const at = lane(r);
      return {
        key: r.key,
        title: r.title,
        href: itemUrl(r.workspace, r.key),
        ...(at ? { lane: at } : {}),
        what: r.root === 'roadmap-item' ? ('epic' as const) : r.root === 'plan' ? ('sprint' as const) : ('item' as const),
        since: new Date(r.since).toISOString().slice(0, 10),
        ...(r.back ? { back: { state: r.back, text: r.back_text ?? r.back } } : {}),
        ...(r.until ? { until: r.until } : {}),
        ...(r.until && untilBy.has(r.until) ? { untilItem: untilBy.get(r.until)! } : {}),
      };
    }),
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

/** The reader's open goals and the goals of the places drawn, soonest first. */
export async function goalsOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], limit = 4): Promise<{ readonly key: string; readonly title: string; readonly href: string }[]> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  const vis = visibleWhere(await reachOf(ctx, p), 4);
  const rows = await ctx.dbRead.query<{ key: string; title: string; workspace: string }>(
    `select i.key, i.title, w.slug as workspace from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and k.root = 'goal' and i.class in ('not-started', 'in-progress') and (i.workspace_id = any($2::text[]) or (i.owner_kind = 'user' and i.owner_id = $3)) and ${vis.sql}
      order by i.labels ->> 'end' nulls last, i.key limit ${limit}`,
    [p.orgId, spaces, p.userId, ...vis.params],
  );
  return rows.map((r) => ({ key: r.key, title: r.title, href: itemUrl(r.workspace, r.key) }));
}

/** The open order of its own that carries each item named, by the item's key: an epic or an item started one at a time. A sprint's order is the sprint's. */
export async function ownOrders(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Record<string, string>> {
  if (!keys.length) return {};
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<{ item: string; key: string }>(
    `select t.key as item, i.key from items i join item_kinds k on k.id = i.kind_id join item_links l on l.item_id = i.id and l.rel = 'waits-on' join items t on t.id = l.target
      where i.org_id = $1 and k.root = 'order' and i.class = 'in-progress' and t.key = any($2::text[]) and ${vis.sql}`,
    [p.orgId, [...keys], ...vis.params],
  );
  return Object.fromEntries(rows.map((r) => [r.item, r.key]));
}
