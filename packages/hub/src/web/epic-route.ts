/**
 * Reads where an epic fits in the plan (VAN-3181): the epics on its way,
 * with each one's parts and the waits between them, for its page; and every
 * epic of its program, or of every program the reader works in, when they
 * look further out. An epic is work made of parts with no item above it. A
 * wait of a part is a wait of its epic, and one that runs through work that
 * is no epic joins the two it runs between. Only what the reader may see is
 * answered, and something hidden on the way is said, never named.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { factsOf, keysOf, lastPart } from '../catalog/features.ts';
import { blended, reachOf, visibleWhere, type Found, type Reach } from '../tracking/access.ts';
import { WORK_ROOT } from '../tracking/open-rows.ts';
import { EpicGraph, type EpicMap, type EpicMust, type EpicNeed, type EpicNeeds, type EpicNode, type EpicRoute, type Stand } from './epic-graph.ts';
import { itemHref } from './item-href.ts';
import { spaceName } from './library.ts';

/** How far out an epic's map looks past its own way: its program, or every program. */
export type Span = 'way' | 'program' | 'all';

interface EpicRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly short: string | null;
  readonly class: string;
  readonly rests: boolean;
  /** It is made of parts. */
  readonly split: boolean;
  /** The reader may see it. */
  readonly seen: boolean;
  readonly slug: string;
  readonly name: string;
  readonly kind: 'team' | 'personal' | 'area';
  readonly owner_user_id: string | null;
  readonly workspace_id: string;
}
interface PartRow {
  readonly parent_id: string;
  readonly title: string;
  readonly class: string;
  readonly feature: string | null;
  readonly domain: string | null;
}
interface WaitRow {
  readonly waiter: string;
  readonly target: string;
  /** The exact piece waited for, and its epic's own id when the whole of it is. */
  readonly piece: string;
  readonly title: string | null;
  /** The keys at its two ends, beside the epic in view. */
  readonly from_key: string | null;
  readonly to_key: string | null;
  readonly done: boolean;
  readonly over: boolean;
}

/** The tables these reads rest on. */
const READS = ['items', 'item_rows', 'item_links', 'item_above', 'item_kinds', 'workspaces', 'grants', 'item_named'];

/** The item at the top of the one whose id is `x`: itself, when nothing is above it. */
const topOf = (x: string): string => `coalesce((select ta.above_id from item_above ta where ta.item_id = ${x} order by ta.depth desc limit 1), ${x})`;

/** Each item in `from` and everything under it, as (item_id, top_id). */
const under = (from: string): string => `(select t.id as item_id, t.id as top_id from ${from} t union all select ua.item_id, ua.above_id from item_above ua where ua.above_id in (select id from ${from}))`;

/** One direction of the way: the tops reached by waits from everything under each. A piece that was dropped waits on nothing and holds nothing. */
const walk = (name: string, from: 'item_id' | 'target'): string => {
  const to = from === 'item_id' ? 'target' : 'item_id';
  return `${name}(id) as (select $1::text union select ${topOf('o.id')}
     from ${name} cross join lateral (select ${name}.id as id union all select wa.item_id from item_above wa where wa.above_id = ${name}.id) u
     join item_links l on l.${from} = u.id and l.rel = 'waits-on'
     join items m on m.id = u.id and m.class <> 'parked'
     join items o on o.id = l.${to} and o.class <> 'parked')`;
};

const standOf = (cls: string): Stand => (cls === 'done' ? 'shipped' : cls === 'in-progress' ? 'working' : 'later');

/** Every item at the top of something on the epic's way, before it and after it, hidden or not. */
async function onWay(ctx: AppContext, id: string): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ id: string }>(`with recursive ${walk('ups', 'item_id')}, ${walk('downs', 'target')} select id from ups union select id from downs`, [id]);
  return rows.map((r) => r.id);
}

const MADE_OF_PARTS = 'exists (select 1 from items c where c.parent_id = i.id)';

/** The tops named, each with whether the reader may see it, and every epic of the spaces named that they may. */
async function topsOf(ctx: AppContext, org: string, reach: Reach, ids: readonly string[], spaces: readonly string[]): Promise<EpicRow[]> {
  const vis = visibleWhere(reach, 4);
  return ctx.dbRead.query<EpicRow>(
    `select i.id, i.key, i.title, i.labels ->> 'short' as short, i.class, i.workspace_id, w.slug, w.name, w.kind, w.owner_user_id, ${MADE_OF_PARTS} as split, ${vis.sql} as seen,
            (i.class = 'in-progress' and exists (select 1 from jsonb_array_elements(k.definition -> 'states') s where s ->> 'id' = i.state and coalesce((s ->> 'rest')::boolean, false))) as rests
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.class <> 'parked' and i.parent_id is null and ${WORK_ROOT} and (i.id = any($2::text[]) or (i.workspace_id = any($3::text[]) and ${MADE_OF_PARTS} and ${vis.sql}))`,
    [org, [...ids], [...spaces], ...vis.params],
  );
}

/** The parts of each epic, shipped first, then the ones under way, each in the order they were filed. A part someone holds, or holds work under, is under way before its state says so. */
async function partsOf(ctx: AppContext, reach: Reach, ids: readonly string[]): Promise<Map<string, PartRow[]>> {
  const vis = visibleWhere(reach, 2);
  const rows = await ctx.dbRead.query<PartRow>(
    `with parts as materialized (
       select i.id, i.parent_id, i.title, i.number, i.class, i.claim_until > now() as held, i.labels ->> 'feature' as feature, i.labels ->> 'domain' as domain from items i
        where i.parent_id = any($1::text[]) and i.class <> 'parked' and ${vis.sql}),
     under as (select distinct a.above_id as id from parts x join item_above a on a.above_id = x.id join items u on u.id = a.item_id where x.class = 'not-started' and u.claim_until > now())
     select x.parent_id, x.title, x.feature, x.domain, s.class from parts x left join under on under.id = x.id
       cross join lateral (select case when x.class = 'not-started' and (x.held or under.id is not null) then 'in-progress' else x.class end as class) s
      order by case s.class when 'done' then 0 when 'in-progress' then 1 else 2 end, x.number`,
    [[...ids], ...vis.params],
  );
  const by = new Map<string, PartRow[]>();
  for (const r of rows) (by.get(r.parent_id) ?? by.set(r.parent_id, []).get(r.parent_id)!).push(r);
  return by;
}

/** Each wait of something under one top on something under another. The pieces are named only beside the epic in view. */
async function waitsOf(ctx: AppContext, reach: Reach, ids: readonly string[], here: string): Promise<WaitRow[]> {
  const vis = visibleWhere(reach, 3);
  const seen = (x: string): string => `exists (select 1 from items i where i.id = ${x} and ${vis.sql})`;
  return ctx.dbRead.query<WaitRow>(
    `with tops as (select id from unnest($1::text[]) id), pieces as materialized ${under('tops')}
     select a.top_id as waiter, b.top_id as target, b.item_id as piece, case when $2 in (a.top_id, b.top_id) then t.title end as title, case when b.top_id = $2 then s.key end as from_key, case when a.top_id = $2 then t.key end as to_key, t.class = 'done' as done, s.class = 'done' as over
       from pieces a join item_links l on l.item_id = a.item_id and l.rel = 'waits-on' join pieces b on b.item_id = l.target
       join items s on s.id = a.item_id and s.class <> 'parked' join items t on t.id = b.item_id and t.class <> 'parked'
      where a.top_id <> b.top_id and ${seen('s.id')} and ${seen('t.id')}
      order by t.number, t.id`,
    [[...ids], here, ...vis.params],
  );
}

/** How many programs hold an epic the reader may open, with the ones the way passes through. */
async function programsOf(ctx: AppContext, spaces: readonly string[], through: readonly string[]): Promise<number> {
  const rows = await ctx.dbRead.query<{ id: string }>(
    `select w.id from unnest($1::text[]) w(id) where exists (select 1 from items i join item_kinds k on k.id = i.kind_id
      where i.workspace_id = w.id and i.parent_id is null and i.class <> 'parked' and ${WORK_ROOT} and ${MADE_OF_PARTS})`,
    [[...spaces]],
  );
  return new Set([...rows.map((r) => r.id), ...through]).size;
}

/** A wait with its place among the epics: what runs through work that is no epic joins the epics on either side of it. */
interface Joined {
  readonly waiter: string;
  readonly target: string;
  readonly piece: string;
  readonly title: string;
  readonly done: boolean;
  readonly open: boolean;
}

function joinedOf(rows: readonly WaitRow[], tops: ReadonlyMap<string, EpicRow>, here: string): Joined[] {
  const plain = (r: WaitRow): Joined => ({ waiter: r.waiter, target: r.target, piece: r.piece, title: r.title ?? '', done: r.done, open: !r.done && !r.over });
  const epic = (id: string): boolean => !!tops.get(id)?.split;
  const by = new Map<string, Joined[]>();
  for (const r of rows) (by.get(r.waiter) ?? by.set(r.waiter, []).get(r.waiter)!).push(plain(r));
  const out: Joined[] = [];
  for (const [waiter, waits] of by) {
    if (!epic(waiter)) continue;
    for (const w of waits) {
      if (epic(w.target)) {
        out.push(w);
        continue;
      }
      // Through a piece of work that is no epic, as far as it goes: the wait stands while that piece does.
      const seen = new Set<string>([w.target]);
      const todo = [w.target];
      while (todo.length)
        for (const on of by.get(todo.pop()!) ?? []) {
          if (seen.has(on.target) || on.target === waiter) continue;
          seen.add(on.target);
          // It names the piece beside the epic in view: what that one waits on, or what of it is waited for.
          if (epic(on.target)) out.push({ ...(on.target === here ? on : w), waiter, target: on.target, open: w.open && on.open });
          else todo.push(on.target);
        }
    }
  }
  return out;
}

interface Read {
  readonly map: EpicMap;
  readonly graph: EpicGraph;
  readonly tops: ReadonlyMap<string, EpicRow>;
  readonly joined: readonly Joined[];
  readonly rows: readonly WaitRow[];
  readonly hidden: boolean;
  readonly reach: Reach;
}

async function read(ctx: AppContext, p: Principal, f: Found, span: Span): Promise<Read | undefined> {
  const id = f.item.id;
  const reach = await reachOf(ctx, p);
  const home = f.item.workspaceId;
  const spaces = span === 'way' ? [] : span === 'program' ? [home] : [...new Set([home, ...blended(reach).roles.keys()])];
  const way = await once(`epic-way\n${id}`, READS, () => onWay(ctx, id));
  const found = await topsOf(ctx, f.item.orgId, reach, way, spaces);
  const topRows = found.filter((r) => r.seen);
  const tops = new Map(topRows.map((r) => [r.id, r]));
  if (!tops.get(id)?.split) return undefined;
  const epics = topRows.filter((r) => r.split);
  const [parts, rows] = await Promise.all([partsOf(ctx, reach, epics.map((e) => e.id)), waitsOf(ctx, reach, [...tops.keys()], id)]);
  // An epic that shipped while something it waited on never did was not held by it.
  const joined = joinedOf(rows, tops, id).filter((j) => j.done || tops.get(j.waiter)!.class !== 'done');
  const at = new Map(epics.map((e, i) => [e.id, i]));
  const pairs = new Map<string, [number, number, 0 | 1]>();
  for (const j of joined) {
    const k = `${j.waiter}>${j.target}`;
    const had = pairs.get(k);
    if (!had) pairs.set(k, [at.get(j.waiter)!, at.get(j.target)!, j.open ? 1 : 0]);
    else if (j.open) had[2] = 1;
  }
  const nodes = epics.map((e): EpicNode => {
    const own = parts.get(e.id) ?? [];
    return {
      key: e.key,
      name: e.short || e.title,
      title: e.title,
      url: itemHref(e.slug, e.key),
      space: e.slug,
      program: spaceName(e, p.userId),
      state: standOf(e.class),
      ...(e.class === 'in-progress' && !e.rests ? { moving: true as const } : {}),
      parts: own.map((x) => standOf(x.class)),
    };
  });
  const whole: EpicMap = { here: f.item.key, nodes, waits: [...pairs.values()] };
  const graph = new EpicGraph(whole);
  return { map: await placed(ctx, p, whole, graph, epics, parts, span), graph, tops, joined, rows, hidden: found.length > topRows.length, reach };
}

/** The same map with each part's area and feature by name, on the epics a view of parts draws: this program's own, and the ones on the way. */
async function placed(ctx: AppContext, p: Principal, map: EpicMap, graph: EpicGraph, epics: readonly EpicRow[], parts: ReadonlyMap<string, readonly PartRow[]>, span: Span): Promise<EpicMap> {
  if (span !== 'program') return map;
  const first = (x: PartRow): string | undefined => keysOf(x.feature)[0];
  const all = epics.flatMap((e) => parts.get(e.id) ?? []);
  const facts = await factsOf(ctx, p, [...new Set(all.flatMap((x) => first(x) ?? []))], [...new Set(all.flatMap((x) => x.domain?.trim() || []))]);
  const [areas, features]: [string[], string[]] = [[], []];
  const place = (list: string[], name: string | undefined): number => {
    if (!name) return -1;
    const i = list.indexOf(name);
    return i < 0 ? list.push(name) - 1 : i;
  };
  const near = new Set([...graph.afterOf(map.here), map.here, ...graph.beforeOf(map.here)]);
  return {
    ...map,
    nodes: map.nodes.map((n, i) => {
      const own = parts.get(epics[i]!.id) ?? [];
      return {
        ...n,
        places: own.map((x) => {
          const key = first(x);
          const fact = key ? facts.features.get(key) : undefined;
          const domain = x.domain?.trim();
          return [place(areas, fact?.domain?.title ?? (domain ? (facts.domains.get(domain)?.title ?? lastPart(domain)) : undefined)), place(features, fact?.title ?? (key ? lastPart(key) : undefined))] as const;
        }),
        ...(near.has(n.key) ? { titles: own.map((x) => x.title) } : {}),
      };
    }),
    areas,
    features,
  };
}

/** What the waits beside the epic name, by the epic at their other end: what this one needs of it, or what it needs of this one. */
function needsOf(id: string, r: Read): Record<string, EpicNeeds> {
  const out: Record<string, EpicNeeds> = {};
  const list = (rows: readonly Joined[]): EpicNeed[] => [...new Map(rows.map((j) => [j.piece, { title: j.title, done: j.done }])).values()];
  for (const t of r.tops.values()) {
    if (!t.split || t.id === id) continue;
    const ours = r.joined.filter((j) => j.waiter === id && j.target === t.id);
    const theirs = ours.length ? [] : r.joined.filter((j) => j.waiter === t.id && j.target === id);
    if (ours.length || theirs.length) out[t.key] = { ours: ours.length > 0, rows: list(ours.length ? ours : theirs) };
  }
  return out;
}

/** What still has to ship before the epic can: each other epic with the parts of it waited on, and each piece of work that is no epic. */
function mustOf(id: string, r: Read): EpicMust[] {
  const by = new Map<string, Set<string>>();
  for (const w of r.rows) if (w.waiter === id && !w.done && !w.over) (by.get(w.target) ?? by.set(w.target, new Set()).get(w.target)!).add(w.piece);
  return [...by].map(([top, pieces]) => {
    const t = r.tops.get(top)!;
    return { key: t.key, name: t.short || t.title, url: itemHref(t.slug, t.key), ...(pieces.has(top) ? {} : { parts: pieces.size }) };
  });
}

/** The other ends of its links that the route draws: what stands under an epic on its way, and what is named before it can finish. */
function coversOf(id: string, r: Read, must: readonly EpicMust[]): string[] {
  const shown = (top: string): boolean => {
    const t = r.tops.get(top)!;
    return (t.split && r.graph.path.has(t.key)) || must.some((m) => m.key === t.key);
  };
  return [...new Set(r.rows.flatMap((w) => [...(w.to_key && shown(w.target) ? [w.to_key] : []), ...(w.from_key && shown(w.waiter) ? [w.from_key] : [])]))];
}

/** What an epic's own page opens with; none for what is no epic. */
export async function epicRoute(ctx: AppContext, p: Principal, f: Found): Promise<EpicRoute | undefined> {
  const r = await read(ctx, p, f, 'way');
  if (!r) return undefined;
  const { map, graph } = r;
  const kept = map.nodes.filter((n) => graph.path.has(n.key));
  const at = new Map(kept.map((n, i) => [n.key, i]));
  const waits = map.waits.flatMap(([w, on, open]) => {
    const [a, b] = [at.get(map.nodes[w]!.key), at.get(map.nodes[on]!.key)];
    return a === undefined || b === undefined ? [] : [[a, b, open] as const];
  });
  const onWayIds = new Set(kept.map((n) => n.key));
  const spaces = blended(r.reach).roles;
  const home = r.tops.get(f.item.id)!;
  // A person's own Orchestrate is theirs alone, and an area has none.
  const must = mustOf(f.item.id, r);
  const mapped = r.reach.roles.has(home.workspace_id) && (home.kind === 'team' || (home.kind === 'personal' && home.owner_user_id === p.userId));
  return {
    here: map.here,
    nodes: kept,
    waits,
    needs: needsOf(f.item.id, r),
    must,
    covers: coversOf(f.item.id, r, must),
    programs: await programsOf(ctx, [...new Set([f.item.workspaceId, ...spaces.keys()])], [...r.tops.values()].filter((t) => onWayIds.has(t.key)).map((t) => t.workspace_id)),
    ...(mapped ? { map: `/w/${encodeURIComponent(graph.here.space)}/orchestrate?tab=map` } : {}),
    ...(r.hidden ? { hidden: true as const } : {}),
  };
}

/** The epics further out: its program's with each part's area of the product, or every program's. None for what is no epic. */
export const epicsAround = async (ctx: AppContext, p: Principal, f: Found, span: 'program' | 'all'): Promise<EpicMap | undefined> => (await read(ctx, p, f, span))?.map;
