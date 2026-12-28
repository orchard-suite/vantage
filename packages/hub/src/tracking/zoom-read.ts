/**
 * What Orchestrate reads of each place beside its open work (VAN-3180):
 * the epics it shipped lately, the day it was last touched, and whether it
 * keeps a roadmap, with the goals its work is toward, each once for every
 * place, through the one visibility rule.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { keptSql } from '../models/model.ts';
import { placeWork, SHIPPED_DAYS } from '../models/place-work.ts';
import { reachOf, visibleWhere, type Reach } from './access.ts';
import { WORK_ROOT } from './open-rows.ts';
import type { SchedulePlace } from './schedule.ts';
import { kinds } from '../shared/facts.ts';
import { linesUp } from './kinds.ts';
import { itemUrl } from '../web/work-views.ts';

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

/** What one space's own scope holds: an item count where it is asked for, and the day its open work last changed. */
interface PlaceRow extends Placed {
  readonly shipped: number;
  readonly last: string | null;
  readonly machines: number;
}

/** A place's finished work that counts as shipped: its epics, or in a space that keeps no roadmap its items with nothing under them. */
const shippedWhere = (space: string, top: string, leaf: string): string =>
  `((k.root = 'roadmap-item' and ${top}) or (${WORK_ROOT} and ${leaf} and not exists (select 1 from item_kinds r where r.workspace_id = ${space} and r.root = 'roadmap-item')))`;

/** The kept rows of these spaces (models/place-work.ts), a row for each scope in each; nothing until the model is first built. */
async function keptPlaces(ctx: AppContext, spaces: readonly string[]): Promise<readonly PlaceRow[] | undefined> {
  const rows = await ctx.dbRead.query<PlaceRow & { kept: boolean }>(
    `with open as (select o.workspace_id, o.place, max(o.changed)::date::text as last, coalesce(sum(o.n) filter (where k.root = 'insight'), 0)::int as machines
                     from place_open o join item_kinds k on k.id = o.kind_id where o.workspace_id = any($1::text[]) and o.n > 0 group by 1, 2),
          done as (select s.workspace_id, s.place, sum(s.n)::int as shipped
                     from place_shipped s join item_kinds k on k.id = s.kind_id
                    where s.workspace_id = any($1::text[]) and s.hour >= date_trunc('hour', now() - make_interval(days => ${SHIPPED_DAYS})) and ${shippedWhere('s.workspace_id', 's.top', 's.leaf')} group by 1, 2)
     select ${keptSql(placeWork)} as kept, w.id as workspace_id, coalesce(nullif(x.place, ''), w.scope) as scope, coalesce(x.shipped, 0) as shipped, x.last, coalesce(x.machines, 0) as machines
       from workspaces w left join (select coalesce(o.workspace_id, d.workspace_id) as workspace_id, coalesce(o.place, d.place) as place, d.shipped, o.last, o.machines
                                      from open o full join done d on d.workspace_id = o.workspace_id and d.place = o.place) x on x.workspace_id = w.id
      where w.id = any($1::text[])`,
    [[...spaces]],
  );
  return rows.length && !rows[0]!.kept ? undefined : rows;
}

/** The same rows read item by item under the reader's reach, for spaces they see only some items of. */
async function livePlaces(ctx: AppContext, p: Principal, reach: Reach, spaces: readonly string[]): Promise<readonly PlaceRow[]> {
  const vis = visibleWhere(reach, 3);
  const head = 'from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.workspace_id = any($2::text[])';
  const args = [p.orgId, [...spaces], ...vis.params];
  const [shipped, open] = await Promise.all([
    ctx.dbRead.query<PlaceRow>(
      `select i.workspace_id, coalesce(i.scope, w.scope) as scope, count(*)::int as shipped, null::text as last, 0 as machines
         ${head} and i.class = 'done' and i.state_since > now() - make_interval(days => ${SHIPPED_DAYS}) and ${vis.sql}
          and ${shippedWhere('i.workspace_id', 'i.parent_id is null', 'not exists (select 1 from items c where c.parent_id = i.id)')}
        group by 1, 2`,
      args,
    ),
    ctx.dbRead.query<PlaceRow>(
      `select i.workspace_id, coalesce(i.scope, w.scope) as scope, 0 as shipped, max(i.updated_at)::date::text as last, (count(*) filter (where k.root = 'insight'))::int as machines
         ${head} and i.class in ('not-started', 'in-progress') and ${vis.sql} group by 1, 2`,
      args,
    ),
  ]);
  return [...shipped, ...open];
}

/** What each of these spaces holds, by scope, for one reader: read once a request, kept where they hold a role, which shows them every item. */
function placeRows(ctx: AppContext, p: Principal, spaces: readonly string[]): Promise<readonly PlaceRow[]> {
  const ids = [...new Set(spaces)].sort();
  if (!ids.length) return Promise.resolve([]);
  return once(`place rows\n${p.userId}\n${ids.join(' ')}`, ['items', 'item_rows', 'item_events', 'item_kinds', 'workspaces', 'grants', 'place_open', 'place_shipped'], async () => {
    const reach = await reachOf(ctx, p);
    const whole = reach.appKinds ? [] : ids.filter((id) => reach.roles.has(id));
    const rest = ids.filter((id) => !whole.includes(id));
    const [kept, live] = await Promise.all([
      whole.length ? keptPlaces(ctx, whole).then((rows) => rows ?? livePlaces(ctx, p, reach, whole)) : [],
      rest.length ? livePlaces(ctx, p, reach, rest) : [],
    ]);
    return [...kept, ...live];
  });
}

/** Open cards the machines raised in some spaces, as a count: they are kept out of the way until someone asks for them. */
export async function machinesIn(ctx: AppContext, p: Principal, spaces: readonly string[]): Promise<number> {
  return (await placeRows(ctx, p, spaces)).reduce((n, r) => n + r.machines, 0);
}

/** Every place's shipped epics and last touch, for one reader. */
export async function placeFacts(ctx: AppContext, p: Principal, places: readonly SchedulePlace[]): Promise<PlaceFacts> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))];
  if (!spaces.length) return { roadmaps: new Set(), shipped: new Map(), touched: new Map() };
  const lane = laneOf(places);
  // Held in the process, so nothing waits here; the rows go after the reads a page waits on.
  const planned = await kinds(ctx.dbRead, p.orgId);
  const rows = await placeRows(ctx, p, spaces);
  // The spaces with a roadmap kind, from the kinds every process holds.
  const inSpaces = new Set(spaces);
  const plannedIn = new Set(planned.rows.filter((k) => linesUp(k.definition) && inSpaces.has(k.workspace_id)).map((k) => k.workspace_id));
  const shipped = new Map<string, number>();
  const touched = new Map<string, string>();
  for (const r of rows) {
    const at = r.shipped || r.last ? lane(r) : undefined;
    if (!at) continue;
    if (r.shipped) shipped.set(at, (shipped.get(at) ?? 0) + r.shipped);
    if (r.last && r.last > (touched.get(at) ?? '')) touched.set(at, r.last);
  }
  return { roadmaps: new Set(places.filter((x) => x.workspaces.some((w) => plannedIn.has(w))).map((x) => x.id)), shipped, touched };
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
