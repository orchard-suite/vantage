/**
 * Orchestrate (VAN-3126, VAN-3180): the roadmap of a scope, a person's or a space's, on
 * one timeline with a lane per program. A person's Mine is the work they
 * own, hold, or asked for, what their agents work, and what waits on them,
 * in the spaces they belong to; their Ours is the plan of every program
 * they belong to; their Everything is the plan of every program they may
 * see. A team or program space has two: its Ours is the work that serves
 * it, at every level, never its members' own work elsewhere, and its
 * Everything is the plan under its scope. A plan far out draws only the
 * initiatives, and an opened lane draws its initiatives, with their parts,
 * at every level. Each lane counts the open work it holds, so a program with
 * work and no initiatives shows as one. It reads through the one item filter,
 * so it holds only what the reader may see.
 */
import { spaceName } from '../web/library.ts';
import type { RoadmapData } from '@vantage/layout';
import { workspaceById } from '../workspace-by-id.ts';
import { scopeRows } from '../scopes/repo.ts';
import type { BaseKind } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, requireWorkspace, type AccessibleWorkspace } from '../authz.ts';
import { badRequest, forbidden } from '../http.ts';
import { reachOf } from './access.ts';
import { itemWhere, type FindQuery } from './where.ts';
import type { KindRow } from './kinds.ts';
import { drawRoadmap, ROADMAP_MAX } from './roadmap-view.ts';
import { askedItems } from '../desk/held.ts';
import { treeOf, type Tree } from '../steering/rules.ts';
import { planGaps } from './map-gaps.ts';
import type { SchedulePlace } from './schedule.ts';

/** Mine draws a person's work; Ours and Everything draw places' plans. A space's Mine is its Ours. */
export type MapMode = 'mine' | 'ours' | 'everything';

/** The mode a map draws in: a space has no Mine, so its Mine is its Ours. */
export const modeFor = (asked: MapMode, person: boolean): MapMode => (!person && asked === 'mine' ? 'ours' : asked);

/** A mode asked for by name; anything else is Mine. */
export const mapModeOf = (asked: string | undefined): MapMode => (asked === 'ours' || asked === 'everything' ? asked : 'mine');

/** The kinds a far view draws: the initiatives and the dates they meet. */
const OUTCOMES: readonly BaseKind[] = ['roadmap-item', 'milestone'];

/** Days of finished work a map keeps behind today. */
export const MAP_DAYS = 90;

export interface MapQuery {
  readonly mode: MapMode;
  /** A lane to open, by its id: its initiatives at every level. */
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

/** Where the map's plan lives: a person's spaces (every space they may see, for Everything), or the space's scope (else the space alone). */
async function placeOf(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, person: boolean, mode: MapMode): Promise<FindQuery> {
  if (person) return mode === 'everything' ? {} : { workspaces: (await memberWorkspaces(ctx.db, p)).map((w) => w.id) };
  return ws.scope ? { scope: ws.scope } : { workspaces: [ws.id] };
}

/** What a map's lanes read: a person's own work for their Mine, else the place's. */
async function baseOf(ctx: AppContext, p: Principal, place: FindQuery, person: boolean, mode: MapMode): Promise<{ readonly base: FindQuery; readonly waits: readonly string[] }> {
  if (!person || mode !== 'mine') return { base: place, waits: [] };
  const waits = await askedItems(ctx, p);
  // A person's Mine is the work that names them in the spaces they belong to: an admin's reach is never their plan.
  return { base: { ...place, any: [{ involves: { users: [p.userId], teams: [...p.teamIds] } }, { working: 'me' }, { resuming: 'me' }, ...(waits.length ? [{ keys: waits }] : [])] }, waits };
}

/** The map of a space: its owner's own map for a personal space, else the space's. */
export async function mapOf(ctx: AppContext, p: Principal, slug: string, q: MapQuery): Promise<MapData> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const person = ws.kind === 'personal';
  if (person && ws.owner_user_id !== p.userId) throw forbidden("a person's Orchestrate is their own");
  if (ws.kind === 'area') throw badRequest('an area has no Orchestrate of its own; open its space');
  const days = Math.max(0, Math.min(q.days ?? MAP_DAYS, 3650));
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const mode = modeFor(q.mode, person);
  const reach = await reachOf(ctx, p);
  const place = await placeOf(ctx, p, ws, person, mode);
  const { base, waits } = await baseOf(ctx, p, place, person, mode);
  // What waits on a person shows in every mode, so a plan never hides their move.
  const asks = person && mode !== 'mine' ? await askedItems(ctx, p) : waits;
  const done: FindQuery = { classes: ['done'], dates: [{ field: 'moved', from: since }] };
  // A person's Mine and a space's Ours draw every level; a space's Ours is the work that serves it, never its members' work elsewhere.
  const deep = mode === 'mine' || (mode === 'ours' && !person);
  const tree = await treeOf(ctx.dbRead, p.orgId);
  const names = new Map((await scopeRows(ctx.dbRead, p.orgId)).map((r) => [r.id, r.name]));
  // The lanes come from the place's open work, so a lane with work and no initiatives still shows.
  const lanes = await laneWork(ctx, p, reach, base, tree, names);
  const opened = q.open ? lanes.get(q.open) : undefined;
  if (q.open && !opened) throw badRequest(`${q.open} is not a lane of this map; its lanes are ${[...lanes.keys()].join(', ') || 'none'}`);
  // Far out only the initiatives; an opened lane draws every level with the parts under each.
  const find: FindQuery = deep ? base : { ...place, ...(opened ? {} : { bases: OUTCOMES, parent: 'none' }) };
  // An opened lane reads its spaces; an item there that falls in another lane is left out below.
  const narrowed: FindQuery = opened ? { ...find, workspaces: [...new Set(opened.places)] } : find;
  const { where, params } = await itemWhere(ctx, p, { ...narrowed, not: [{ not: [{ any: [{ open: true }, done] }] }] }, reach);
  const kinds = await ctx.dbRead.query<KindRow>(`select * from item_kinds where id in (select distinct i.kind_id from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')})`, params);
  // Open work is drawn first and finished work fills the room left, so the cap never hides open work behind done.
  const title = { prefix: '', name: person ? 'Orchestrate' : `Orchestrate for ${ws.name}` };
  const ahead = await drawRoadmap(ctx, p, reach, kinds, { ...narrowed, open: true }, undefined, title);
  const behind = await drawRoadmap(ctx, p, reach, kinds, { ...narrowed, ...done }, undefined, title);
  const room = Math.max(0, ROADMAP_MAX - ahead.items.length);
  const data = { ...ahead, items: [...ahead.items, ...behind.items.slice(0, room)], more: ahead.more + behind.more + Math.max(0, behind.items.length - room) };
  const placed = await placesOf(ctx, p.orgId, data.items.map((i) => i.key));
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
    // Far out each lane is a place, its top items as bars; an opened lane draws its initiatives.
    ...(opened ? {} : { byPlace: true }),
    items,
    lanes: shown,
    whose: { kind: person ? 'person' : 'space', space: ws.slug, name: person ? 'you' : ws.name },
    mode,
    ...(q.open ? { open: q.open } : {}),
    waiting: asks.filter((k) => keys.has(k)),
    ...(gaps.length ? { gaps } : {}),
  };
}

/**
 * The places a schedule of a space draws (VAN-3166): the lanes its map
 * draws in that mode, each a program or a space, with the spaces whose
 * open work falls in it.
 */
export async function mapPlaces(ctx: AppContext, p: Principal, slug: string, mode: MapMode): Promise<{ readonly person: boolean; readonly places: readonly SchedulePlace[] }> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const person = ws.kind === 'personal';
  if (person && ws.owner_user_id !== p.userId) throw forbidden("a person's Orchestrate is their own");
  if (ws.kind === 'area') throw badRequest('an area has no Orchestrate of its own; open its space');
  const reach = await reachOf(ctx, p);
  const place = await placeOf(ctx, p, ws, person, modeFor(mode, person));
  const { base } = await baseOf(ctx, p, place, person, modeFor(mode, person));
  const tree = await treeOf(ctx.dbRead, p.orgId);
  const names = new Map((await scopeRows(ctx.dbRead, p.orgId)).map((r) => [r.id, r.name]));
  const lanes = await laneWork(ctx, p, reach, base, tree, names);
  const ids = [...new Set([...lanes.values()].flatMap((l) => l.places))];
  const homes = new Map((await Promise.all(ids.map((id) => workspaceById(ctx.dbRead, id)))).flatMap((w) => (w ? [[w.id, { id: w.id, program: w.program, slug: w.slug, name: spaceName(w, p.userId) }] as const] : [])));
  // The reader's own space goes by the name every page gives it.
  const texts = new Map([...homes.values()].map((h) => [`space:${h.slug}`, h.name]));
  // A space can serve several programs: each place holds only the items whose scope falls in its lane.
  const laneIn = (workspace: string, scope: string | null): string | undefined => {
    const home = homes.get(workspace);
    return home ? laneOf({ ...home, scope }, tree, names).id : undefined;
  };
  return {
    person,
    places: [...lanes.values()]
      .map((l) => ({ id: l.id, name: texts.get(l.id) ?? l.text, workspaces: [...new Set(l.places)], open: l.work, holds: (workspace: string, scope: string | null) => laneIn(workspace, scope) === l.id }))
      .sort((a, b) => b.open - a.open || a.name.localeCompare(b.name)),
  };
}

/** The place a kind's schedule draws: the program or space its own space falls in, its items alone, with how much is open there. */
export async function kindPlace(ctx: AppContext, p: Principal, kind: Pick<KindRow, 'workspace_id'>): Promise<SchedulePlace> {
  const [place, count] = await Promise.all([
    kindHome(ctx, p, kind),
    ctx.dbRead.query<{ n: string }>("select count(*) as n from items i where i.workspace_id = $1 and i.class in ('not-started', 'in-progress')", [kind.workspace_id]),
  ]);
  return { ...place, open: Number(count[0]?.n ?? 0) };
}

/** As `kindPlace`, without the count of what is open there. */
export async function kindHome(ctx: AppContext, p: Principal, kind: Pick<KindRow, 'workspace_id'>): Promise<Omit<SchedulePlace, 'open'>> {
  const tree = await treeOf(ctx.dbRead, p.orgId);
  const names = new Map((await scopeRows(ctx.dbRead, p.orgId)).map((r) => [r.id, r.name]));
  const at = await workspaceById(ctx.dbRead, kind.workspace_id);
  if (!at) throw badRequest('the kind has no space');
  const lane = laneOf(at, tree, names);
  return { id: lane.id, name: lane.text, workspaces: [kind.workspace_id] };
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
async function placesOf(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<Map<string, Place>> {
  if (!keys.length) return new Map();
  // A key is unique within its organization, and its index starts there.
  const rows = await ctx.dbRead.query<Place & { key: string }>(
    'select i.key, coalesce(i.scope, w.scope) as scope, w.program, w.slug, w.name from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])',
    [orgId, [...keys]],
  );
  return new Map(rows.map((r) => [r.key, r]));
}
