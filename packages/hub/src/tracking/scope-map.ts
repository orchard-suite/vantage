/**
 * The Map (VAN-3126): the roadmap of a scope, a person's or a space's, on
 * one timeline with a lane per program. Two modes. Mine (Ours for a team or
 * program space) is the work its people own, hold, or asked for, what their
 * agents work, and what waits on them. Everything is the plan of every
 * program the person belongs to, or under the space's scope: far out it
 * draws only the top outcomes, and an opened lane draws its outcomes, with
 * their parts, at every level. Each lane counts the open work it holds, so a program with
 * work and no outcomes shows as one. It reads through the one item filter,
 * so it holds only what the reader may see.
 */
import type { RoadmapData } from '@vantage/layout';
import type { BaseKind } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { badRequest, forbidden } from '../http.ts';
import { reachOf } from './access.ts';
import { itemWhere, type FindQuery } from './where.ts';
import type { KindRow } from './kinds.ts';
import { drawRoadmap, ROADMAP_MAX } from './roadmap-view.ts';
import { waitingOnMe } from './mine.ts';
import { treeOf, type Tree } from '../steering/rules.ts';
import { planGaps } from './map-gaps.ts';

/** Mine draws people's work; Everything draws places' plans. */
export type MapMode = 'mine' | 'everything';

/** The kinds a far view draws: the outcomes and the dates they meet. */
const OUTCOMES: readonly BaseKind[] = ['roadmap-item', 'milestone'];

/** Days of finished work a map keeps behind today. */
export const MAP_DAYS = 90;

/** The most items read to find what waits on the reader. */
const WAIT_SCAN = 200;

export interface MapQuery {
  readonly mode: MapMode;
  /** A lane to open, by its id: its outcomes at every level. */
  readonly open?: string;
  /** Days of finished work kept behind today. */
  readonly days?: number;
}

/** A lane: a program, by its scope's id, or a space that serves none, as `space:<slug>`. */
export interface MapLane {
  readonly id: string;
  readonly text: string;
  readonly kind: 'program' | 'space';
  /** Open items of any kind in it, drawn or not. */
  readonly work: number;
  /** Its items this map draws. */
  readonly drawn: number;
}

export interface MapData extends RoadmapData {
  /** Whose map: the reader's own, or a space's. */
  readonly whose: { readonly kind: 'person' | 'space'; readonly space: string; readonly name: string };
  readonly mode: MapMode;
  readonly open?: string;
  readonly lanes: readonly MapLane[];
  /** The keys drawn that wait on the reader to act. */
  readonly waiting: readonly string[];
  /** Items past the cap, left out. */
  readonly more: number;
}

/** Where an item sits, as the lane resolver reads it. */
interface Place {
  readonly scope: string | null;
  readonly program: string | null;
  readonly slug: string;
  readonly name: string;
}

/** The lane a place falls in: the nearest program scope at or above its scope, else the program its space serves, else its space. */
export function laneOf(place: Place, tree: Tree, names: ReadonlyMap<string, string>): Pick<MapLane, 'id' | 'text' | 'kind'> {
  const seen = new Set<string>();
  for (let at = place.scope; at && !seen.has(at); at = tree.parents.get(at) ?? null) {
    seen.add(at);
    if (tree.kinds.get(at)?.trim().toLowerCase() === 'program') return { id: at, text: names.get(at) ?? at, kind: 'program' };
  }
  if (place.program) return { id: place.program, text: names.get(place.program) ?? place.program, kind: 'program' };
  return { id: `space:${place.slug}`, text: place.name, kind: 'space' };
}

/** The people and teams a space's grants name, its owner among them; a grant to the whole organization names nobody. */
async function peopleOf(ctx: AppContext, ws: AccessibleWorkspace): Promise<{ users: string[]; teams: string[] }> {
  const rows = await ctx.dbRead.query<{ kind: 'user' | 'team'; id: string }>(
    `select 'user' as kind, g.subject_id as id from grants g where g.workspace_id = $1 and g.subject_kind = 'user'
     union select 'user', tm.user_id from grants g join team_members tm on tm.team_id = g.subject_id where g.workspace_id = $1 and g.subject_kind = 'team'
     union select 'team', g.subject_id from grants g where g.workspace_id = $1 and g.subject_kind = 'team'
     union select 'user', w.owner_user_id from workspaces w where w.id = $1 and w.owner_user_id is not null`,
    [ws.id],
  );
  return { users: rows.filter((r) => r.kind === 'user').map((r) => r.id), teams: rows.filter((r) => r.kind === 'team').map((r) => r.id) };
}

/** Where the map's plan lives: the person's spaces, or the space's scope (else the space alone). */
async function placeOf(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, person: boolean): Promise<FindQuery> {
  if (person) return { workspaces: (await memberWorkspaces(ctx.db, p)).map((w) => w.id) };
  return ws.scope ? { scope: ws.scope } : { workspaces: [ws.id] };
}

/** The map of a space: its owner's own map for a personal space, else the space's. */
export async function mapOf(ctx: AppContext, p: Principal, slug: string, q: MapQuery): Promise<MapData> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const person = ws.kind === 'personal';
  if (person && ws.owner_user_id !== p.userId) throw forbidden("a person's map is their own");
  if (ws.kind === 'area') throw badRequest('a restricted area has no map of its own; open its person\'s space');
  const days = Math.max(0, Math.min(q.days ?? MAP_DAYS, 3650));
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const reach = await reachOf(ctx, p);
  const place = await placeOf(ctx, p, ws, person);
  const waits = person ? (await waitingOnMe(ctx, p, WAIT_SCAN)).keys : [];
  const done: FindQuery = { classes: ['done'], dates: [{ field: 'moved', from: since }] };
  const whom: FindQuery = person
    ? { any: [{ involves: { users: [p.userId], teams: [...p.teamIds] } }, { working: 'me' }, { resuming: 'me' }, ...(waits.length ? [{ keys: waits }] : [])] }
    : { involves: await peopleOf(ctx, ws) };
  // A person's Mine is the work that names them in the spaces they belong to: an admin's reach is never their plan.
  const mine: FindQuery = person ? { ...place, ...whom } : whom;
  const tree = await treeOf(ctx.dbRead, p.orgId);
  const names = new Map((await ctx.dbRead.query<{ id: string; name: string }>('select id, name from scopes where org_id = $1', [p.orgId])).map((r) => [r.id, r.name]));
  // The lanes come from the place's open work, so a lane with work and no outcomes still shows.
  const lanes = await laneWork(ctx, p, reach, q.mode === 'mine' ? mine : place, tree, names);
  const opened = q.open ? lanes.get(q.open) : undefined;
  if (q.open && !opened) throw badRequest(`${q.open} is not a lane of this map; its lanes are ${[...lanes.keys()].join(', ') || 'none'}`);
  // Far out only the top outcomes; an opened lane draws every level with the parts under each.
  const find: FindQuery = q.mode === 'mine' ? mine : { ...place, ...(opened ? {} : { bases: OUTCOMES, parent: 'none' }) };
  // An opened lane reads its spaces; an item there that falls in another lane is left out below.
  const narrowed: FindQuery = opened ? { ...find, workspaces: [...new Set(opened.places)] } : find;
  const { where, params } = await itemWhere(ctx, p, { ...narrowed, not: [{ not: [{ any: [{ open: true }, done] }] }] }, reach);
  const kinds = await ctx.dbRead.query<KindRow>(`select * from item_kinds where id in (select distinct i.kind_id from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')})`, params);
  // Open work is drawn first and finished work fills the room left, so the cap never hides open work behind done.
  const title = { prefix: '', name: person ? 'Your map' : `${ws.name} map` };
  const ahead = await drawRoadmap(ctx, p, reach, kinds, { ...narrowed, open: true }, undefined, title);
  const behind = await drawRoadmap(ctx, p, reach, kinds, { ...narrowed, ...done }, undefined, title);
  const room = Math.max(0, ROADMAP_MAX - ahead.items.length);
  const data = { ...ahead, items: [...ahead.items, ...behind.items.slice(0, room)], more: ahead.more + behind.more + Math.max(0, behind.items.length - room) };
  const placed = await placesOf(ctx, data.items.map((i) => i.key));
  const items = data.items
    .map((i) => {
      const at = placed.get(i.key);
      return { ...i, lane: at ? laneOf(at, tree, names).id : '' };
    })
    .filter((i) => !opened || i.lane === q.open);
  const count = new Map<string, number>();
  for (const i of items) count.set(i.lane, (count.get(i.lane) ?? 0) + 1);
  for (const i of items) if (!lanes.has(i.lane) && placed.get(i.key)) lanes.set(i.lane, { ...laneOf(placed.get(i.key)!, tree, names), work: 0, places: [] });
  const shown = [...lanes.entries()]
    .filter(([id]) => !opened || id === q.open)
    .map(([id, l]) => ({ id, text: l.text, kind: l.kind, work: l.work, drawn: count.get(id) ?? 0 }))
    .sort((a, b) => a.text.localeCompare(b.text));
  const keys = new Set(items.map((i) => i.key));
  // The plan's own gaps (VAN-3126) read the spaces its open work lives in, for the lanes it draws.
  const drawnLanes = [...lanes.values()].filter((l) => !opened || l.id === q.open);
  const gaps = await planGaps(ctx, p.orgId, reach, { milestones: data.milestones ?? (data.milestone ? [data.milestone] : []), lanes: drawnLanes, workspaces: [...new Set(drawnLanes.flatMap((l) => l.places))], today: data.today });
  return {
    ...data,
    author: false,
    byHorizon: false,
    // Far out each lane is a place, its top items as bars; an opened lane draws its outcomes.
    ...(opened ? {} : { byPlace: true }),
    items,
    lanes: shown,
    whose: { kind: person ? 'person' : 'space', space: ws.slug, name: person ? 'you' : ws.name },
    mode: q.mode,
    ...(q.open ? { open: q.open } : {}),
    waiting: waits.filter((k) => keys.has(k)),
    ...(gaps.length ? { gaps } : {}),
  };
}

interface LaneWork extends Pick<MapLane, 'id' | 'text' | 'kind' | 'work'> {
  /** The spaces whose items fall in it, by id, for opening it. */
  readonly places: readonly string[];
  /** The day its newest open item last changed. */
  readonly last?: string;
}

/** Each lane the open work under `base` falls in, with how much. */
async function laneWork(ctx: AppContext, p: Principal, reach: Awaited<ReturnType<typeof reachOf>>, base: FindQuery, tree: Tree, names: ReadonlyMap<string, string>): Promise<Map<string, LaneWork>> {
  const { where, params } = await itemWhere(ctx, p, { ...base, open: true }, reach);
  const rows = await ctx.dbRead.query<Place & { workspace: string; n: string; last: string | null }>(
    `select coalesce(i.scope, w.scope) as scope, w.program, w.slug, w.name, w.id as workspace, count(*) as n, max(i.updated_at)::date::text as last
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where ${where.join(' and ')} group by 1, 2, 3, 4, 5`,
    params,
  );
  const out = new Map<string, LaneWork>();
  for (const r of rows) {
    const lane = laneOf(r, tree, names);
    const was = out.get(lane.id);
    const last = [was?.last, r.last ?? undefined].filter((d): d is string => d !== undefined).sort().at(-1);
    out.set(lane.id, { ...lane, work: (was?.work ?? 0) + Number(r.n), places: [...(was?.places ?? []), r.workspace], ...(last ? { last } : {}) });
  }
  return out;
}

/** Where each item sits, by key. */
async function placesOf(ctx: AppContext, keys: readonly string[]): Promise<Map<string, Place>> {
  if (!keys.length) return new Map();
  const rows = await ctx.dbRead.query<Place & { key: string }>(
    'select i.key, coalesce(i.scope, w.scope) as scope, w.program, w.slug, w.name from items i join workspaces w on w.id = i.workspace_id where i.key = any($1::text[])',
    [[...keys]],
  );
  return new Map(rows.map((r) => [r.key, r]));
}
