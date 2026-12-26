/**
 * Orchestrate as one page that zooms (VAN-3180 point 1, VAN-0032): all
 * programs, one program, an epic or a sprint, one item. The zoom lives in
 * the address as `at` (a program's place, or an item's key), with the look
 * and the stop of the loop in view. The page reads one schedule of every
 * place (VAN-3166), and beside it what the schedule cannot hold: each
 * place's sprints, shipped epics, shelf, and last touch; the lineup of the
 * highest scope that steers; the house's builder limit; the reader's goals;
 * and the trays of Take in, Shape, and Prove from the programs' facts.
 */
import type { ScheduleData } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { QUIET_PROGRAM_DAYS } from '../tracking/map-gaps.ts';
import { mapPlaces, type MapMode } from '../tracking/scope-map.ts';
import { scheduleOf, type SchedulePlace } from '../tracking/schedule.ts';
import { buildersStanding } from '../tracking/fuse.ts';
import { goalsOf, itemsById, ownOrders, placeFacts, type ShelfRow, type ZoomSprint } from '../tracking/zoom-read.ts';
import { programFactsOf } from '../program/facts.ts';
import { steeringOf, treeOf } from '../steering/rules.ts';
import { scopeRows } from '../scopes/repo.ts';
import { itemUrl } from './work-views.ts';
import { planPageOf, type PlanPageModel } from './plan-page.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { spaceName } from './library.ts';
import { dayOf } from '../day.ts';
import { LENSES, terrainOf, type Lens, type ZoomTerrain } from './orchestrate-terrain.ts';

export const ZOOMS = ['all', 'program', 'epic', 'sprint', 'item'] as const;
export type Zoom = (typeof ZOOMS)[number];
/** The loop's seven stops and the shelf (VAN-0032), each a tray. */
export const STOPS = ['takein', 'shape', 'lineup', 'plan', 'run', 'prove', 'review', 'shelf'] as const;
export type Stop = (typeof STOPS)[number];
/** The three looks (VAN-3180): the planning face, the building face, and when. */
export const LOOKS = ['epics', 'builders', 'timeline'] as const;
export type Look = (typeof LOOKS)[number];

/** A row of a tray read from the programs' facts. */
export interface ZoomRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly lane?: string;
  /** One line under it, in words. */
  readonly says?: string;
  /** In Prove: its work shipped and nobody has looked, so a person may say it works. */
  readonly works?: true;
}

export interface ZoomTray {
  /** Every row there is, past the ones listed. */
  readonly total: number;
  readonly rows: readonly ZoomRow[];
}

/** A place the page draws: a program, or a space that serves none. */
export interface ZoomLane {
  readonly id: string;
  readonly name: string;
  readonly program: boolean;
  /** It keeps a roadmap, so it is read in epics. Any other place keeps plain lists, and is read in items. */
  readonly roadmap: boolean;
  /** Epics it finished in the last SHIPPED_DAYS; its items where it keeps no roadmap. */
  readonly shipped: number;
  /** Days since anyone touched its open work, when that passes its quiet line. */
  readonly quiet?: number;
}

/** The thing in view at the epic or item zoom. */
export interface ZoomThing {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly state: string;
  readonly size?: string;
}

/** A department or a team above the programs drawn, which folds the programs under it at the all zoom. */
export interface ZoomFold {
  readonly id: string;
  readonly name: string;
  /** The scope's own kind word: department, team. */
  readonly kind: string;
  /** The fold above it, by id; none at the top. */
  readonly parent?: string;
}

export interface OrchestrateZoom {
  readonly zoom: Zoom;
  /** What the address asked to zoom to: a place's id or an item's key. */
  readonly at?: string;
  readonly mode: MapMode;
  readonly look: Look;
  readonly stop: Stop;
  /** How the map colors its tiles: state, sitting, blocked, or friction (VAN-3180 point 10). */
  readonly lens: Lens;
  /** What the map reads beside the schedule; only every program's Epics look draws it. */
  readonly terrain?: ZoomTerrain;
  /** The page's own path, which every zoom's address starts from. */
  readonly base: string;
  /** The place in view, from the program zoom in. */
  readonly lane?: string;
  /** The epic in view, at the epic and item zooms. */
  readonly epic?: ZoomThing;
  /** The item in view, at the item zoom. */
  readonly item?: ZoomThing;
  /** The sprint in view, by key. */
  readonly sprint?: string;
  /** The sprint in view as its own page reads it (VAN-3211), which the sprint zoom draws under its level lines. */
  readonly plan?: PlanPageModel;
  readonly crumbs: readonly { readonly label: string; readonly href?: string }[];
  readonly schedule: ScheduleData;
  readonly lanes: readonly ZoomLane[];
  readonly sprints: readonly ZoomSprint[];
  readonly shelf: readonly ShelfRow[];
  /** The lineup of the highest scope that steers, as item keys in order (VAN-3086); absent when none keeps one. */
  readonly lineup?: { readonly scope: string; readonly name: string; readonly keys: readonly string[] };
  /** The scope a lineup move writes to: the lineup's own, the place in view, else the top of the tree. */
  readonly steer?: string;
  /** The top of the tree above every place drawn, as the all zoom names it. */
  readonly top?: { readonly id: string; readonly name: string };
  /** The departments and teams between the top and the programs, parents first; none when programs sit right under the top. */
  readonly folds: readonly ZoomFold[];
  /** The fold each place sits right under, by place id. */
  readonly foldOf: Readonly<Record<string, string>>;
  /** The open order of its own that carries an epic or an item started one at a time, by its key: Stop stops it. */
  readonly orders: Readonly<Record<string, string>>;
  /** Builders at work, and the most the house lets run at once. */
  readonly house: { readonly at: number; readonly of?: number };
  readonly goals: readonly { readonly key: string; readonly title: string; readonly href: string }[];
  readonly trays: { readonly takein: ZoomTray; readonly shape: ZoomTray; readonly prove: ZoomTray };
}

export interface ZoomAsk {
  readonly at?: string;
  readonly look?: string;
  readonly stop?: string;
  readonly lens?: string;
}

const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
const TRAY_ROWS = 8;

/** The address of a zoom of this page, keeping its mode; the look and stop go along only when they are not the page's own. */
export function zoomHref(base: string, mode: MapMode, to: { readonly at?: string; readonly look?: Look; readonly stop?: Stop }): string {
  const q = new URLSearchParams();
  if (mode !== 'mine') q.set('mode', mode);
  if (to.at) q.set('at', to.at);
  if (to.look && to.look !== 'epics') q.set('look', to.look);
  if (to.stop) q.set('stop', to.stop);
  return q.size ? `${base}?${q.toString()}` : base;
}

interface Chain {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly root: string | null;
  readonly size: string | null;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly depth: number;
  /** Other items are part of it. */
  readonly parts: boolean;
}

/** An item and every item above it, nearest first. */
async function chainOf(ctx: AppContext, id: string): Promise<Chain[]> {
  return ctx.dbRead.query<Chain>(
    `with recursive up(id, depth) as (select $1::text, 0 union all select i.parent_id, up.depth + 1 from items i join up on i.id = up.id where i.parent_id is not null and up.depth < 12)
     select i.key, i.title, i.state, k.root, i.labels ->> 'size' as size, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, up.depth, exists (select 1 from items c where c.parent_id = i.id) as parts
       from up join items i on i.id = up.id join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id order by up.depth`,
    [id],
  );
}

const thing = (c: Chain): ZoomThing => ({ key: c.key, title: c.title, href: itemUrl(c.workspace, c.key), state: c.state, ...(c.size ? { size: c.size } : {}) });

/** The place an item falls in. */
const placeOfItem = (places: readonly SchedulePlace[], c: Pick<Chain, 'workspace_id' | 'scope'>): string | undefined =>
  places.find((x) => x.workspaces.includes(c.workspace_id) && (!x.holds || x.holds(c.workspace_id, c.scope)))?.id;

/** Where each key lives, for a tray row's link. */
async function hrefsOf(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<Map<string, { href: string; workspace_id: string; scope: string | null }>> {
  if (!keys.length) return new Map();
  const rows = await ctx.dbRead.query<{ key: string; workspace: string; workspace_id: string; scope: string | null }>(
    'select i.key, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])',
    [orgId, [...keys]],
  );
  return new Map(rows.map((r) => [r.key, { href: itemUrl(r.workspace, r.key), workspace_id: r.workspace_id, scope: r.scope }]));
}

/** The page model of one zoom of Orchestrate, for a person's own (`slug` their space) or a space's. */
export async function orchestrateZoom(ctx: AppContext, p: Principal, slug: string, base: string, mode: MapMode, ask: ZoomAsk): Promise<OrchestrateZoom> {
  const look: Look = (LOOKS as readonly string[]).includes(ask.look ?? '') ? (ask.look as Look) : 'epics';
  const lens: Lens = (LENSES as readonly string[]).includes(ask.lens ?? '') ? (ask.lens as Lens) : 'state';
  const { person, places } = await mapPlaces(ctx, p, slug, mode);
  const [schedule, facts, house, goals, steering, tree, scopes] = await Promise.all([
    scheduleOf(ctx, p, places, { person }),
    placeFacts(ctx, p, places),
    buildersStanding(ctx.dbRead, p.orgId, null),
    goalsOf(ctx, p, places),
    steeringOf(ctx.dbRead, p.orgId),
    treeOf(ctx.dbRead, p.orgId),
    scopeRows(ctx.dbRead, p.orgId),
  ]);
  const names = new Map(places.map((x) => [x.id, x.name]));
  const href = (at?: string): string => zoomHref(base, mode, { ...(at ? { at } : {}), look });
  const crumbs: { label: string; href?: string }[] = [{ label: 'All programs', href: href() }];

  // The zoom: a place by its id, or an item by its key, with every level above it.
  let zoom: Zoom = 'all';
  let lane: string | undefined;
  let epic: ZoomThing | undefined;
  let item: ZoomThing | undefined;
  let sprint: string | undefined;
  let plan: PlanPageModel | undefined;
  const at = ask.at?.trim();
  if (at && KEY.test(at)) {
    const f = await findItem(ctx, p, at);
    const chain = await chainOf(ctx, f.item.id);
    const self = chain[0]!;
    lane = placeOfItem(places, self);
    if (lane) crumbs.push({ label: names.get(lane) ?? lane, href: href(lane) });
    if (self.root === 'plan') {
      zoom = 'sprint';
      sprint = self.key;
      const space = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
      if (space) plan = await planPageOf(ctx, p, f, { slug: space.slug, name: spaceName(space, p.userId) });
    } else {
      const top = [...chain].reverse().find((c) => c.root === 'roadmap-item') ?? chain.at(-1)!;
      if (top.key === self.key && self.parts) zoom = 'epic';
      else {
        zoom = 'item';
        item = thing(self);
      }
      // An item part of nothing, with no part of its own, stands under no epic.
      if (top.key !== self.key || self.parts) epic = thing(top);
      if (top.key !== self.key) crumbs.push({ label: top.title, href: href(top.key) });
    }
    crumbs.push({ label: self.title });
  } else if (at) {
    if (!names.has(at)) throw new HttpError(404, `${at} is not a program this Orchestrate draws; it draws ${[...names.keys()].join(', ') || 'none'}`);
    zoom = 'program';
    lane = at;
    crumbs.push({ label: names.get(at)! });
  }
  // A running sprint in view turns the tray to Run, a draft to Plan; else it opens on the lineup.
  const inView = sprint ? facts.sprints.find((s) => s.key === sprint) : undefined;
  const stop: Stop = (STOPS as readonly string[]).includes(ask.stop ?? '') ? (ask.stop as Stop) : inView?.state === 'running' || zoom === 'item' ? 'run' : inView ? 'plan' : 'lineup';

  // The lineup of the highest scope that steers; a program in view reads its own, else its department's.
  const steers = [...steering.values()].filter((s) => s.lineup.length);
  const depth = (scope: string): number => {
    let n = 0;
    for (let up = tree.parents.get(scope); up; up = tree.parents.get(up)) n++;
    return n;
  };
  const own = lane ? steering.get(lane) : undefined;
  const above = lane ? steers.filter((s) => { for (let up: string | null | undefined = lane; up; up = tree.parents.get(up)) if (up === s.scope) return true; return false; }) : steers;
  const top = own?.lineup.length ? own : [...above].sort((a, b) => depth(a.scope) - depth(b.scope) || a.scope.localeCompare(b.scope))[0];
  const lined = top ? await itemsById(ctx, p, top.lineup) : [];

  // Take in, Shape, and Prove come from each program's facts.
  const programs = places.filter((x) => !x.id.startsWith('space:')).map((x) => x.id);
  const pf = await programFactsOf(ctx, p, programs);
  const rowsOf = (pick: (f: NonNullable<ReturnType<typeof pf.get>>) => readonly { key: string; title: string; note?: string; asked?: string; state?: string }[], total: (f: NonNullable<ReturnType<typeof pf.get>>) => number, says?: (r: { note?: string; asked?: string; state?: string }) => string | undefined) => {
    const rows: { key: string; title: string; lane: string; says?: string }[] = [];
    let n = 0;
    for (const id of programs.filter((x) => !lane || x === lane)) {
      const f = pf.get(id);
      if (!f) continue;
      n += total(f);
      for (const r of pick(f)) {
        const s = says?.(r);
        rows.push({ key: r.key, title: r.title, lane: id, ...(s ? { says: s } : {}) });
      }
    }
    return { total: n, rows };
  };
  const takein = rowsOf((f) => f.requests.rows, (f) => f.requests.total, (r) => (r.asked ? `Asked ${r.asked}` : undefined));
  const shape = rowsOf((f) => f.proposals.rows, (f) => f.proposals.total, (r) => r.note);
  const proveDone = rowsOf((f) => f.orphan.rows, (f) => f.orphan.total, () => 'Shipped, and nobody has looked');
  const proveWord = rowsOf((f) => f.unproven.rows, (f) => f.unproven.total, () => 'Done on a word; its proof has not certified it');
  const listed = [...takein.rows, ...shape.rows, ...proveDone.rows, ...proveWord.rows].slice(0, 200);
  const where = await hrefsOf(ctx, p.orgId, listed.map((r) => r.key));
  const tray = (t: { total: number; rows: readonly { key: string; title: string; lane: string; says?: string; works?: true }[] }): ZoomTray => ({
    total: t.total,
    rows: t.rows
      .slice(0, TRAY_ROWS)
      .map((r) => ({ key: r.key, title: r.title, href: where.get(r.key)?.href ?? '', lane: r.lane, ...(r.says ? { says: r.says } : {}), ...(r.works ? { works: true as const } : {}) })),
  });

  const today = dayOf(new Date());
  const quietLine = (id: string): number => {
    for (let up: string | null | undefined = id; up; up = tree.parents.get(up)) {
      const d = steering.get(up)?.rules.quiet_days;
      if (d !== undefined) return d;
    }
    return QUIET_PROGRAM_DAYS;
  };
  const lanes: ZoomLane[] = places.map((x) => {
    const last = facts.touched.get(x.id);
    const idle = last ? Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000) : undefined;
    return { id: x.id, name: x.name, program: !x.id.startsWith('space:'), roadmap: facts.roadmaps.has(x.id), shipped: facts.shipped.get(x.id) ?? 0, ...(x.open && idle !== undefined && idle >= quietLine(x.id) ? { quiet: idle } : {}) };
  });

  // The tree above the places: its top, and the departments and teams that fold programs at the all zoom.
  const byId = new Map(scopes.map((r) => [r.id, r]));
  const chains = places.filter((x) => byId.has(x.id)).map((x) => {
    const up: string[] = [];
    for (let at: string | null | undefined = tree.parents.get(x.id); at; at = tree.parents.get(at)) up.unshift(at);
    return { id: x.id, up };
  });
  const root = chains[0]?.up[0] !== undefined && chains.every((c) => c.up[0] === chains[0]!.up[0]) ? chains[0]!.up[0] : undefined;
  const foldIds = [...new Set(chains.flatMap((c) => c.up.filter((u) => u !== root)))];
  const folds: ZoomFold[] = foldIds.map((id) => {
    const parent = tree.parents.get(id);
    return { id, name: byId.get(id)?.name ?? id, kind: (byId.get(id)?.kind ?? '').toLowerCase(), ...(parent && parent !== root ? { parent } : {}) };
  });
  const foldOf = Object.fromEntries(chains.flatMap((c) => (c.up.length && c.up.at(-1) !== root ? [[c.id, c.up.at(-1)!]] : [])));
  const steer = top?.scope ?? lane ?? root;
  const started = schedule.programs.flatMap((x) => [...x.streams.map((st) => st.key), ...Object.values(x.cards).filter((c) => c.live || c.class === 'in-progress').map((c) => c.key)]);
  const [orders, terrain] = await Promise.all([ownOrders(ctx, p, [...new Set(started)].slice(0, 500)), zoom === 'all' && look === 'epics' ? terrainOf(ctx, p, places, schedule) : undefined]);

  return {
    zoom,
    ...(at ? { at } : {}),
    mode,
    look,
    stop,
    lens,
    ...(terrain ? { terrain } : {}),
    base,
    ...(lane ? { lane } : {}),
    ...(epic ? { epic } : {}),
    ...(item ? { item } : {}),
    ...(sprint ? { sprint } : {}),
    ...(plan ? { plan } : {}),
    crumbs,
    schedule,
    lanes,
    sprints: facts.sprints,
    shelf: facts.shelf,
    ...(top && lined.length ? { lineup: { scope: top.scope, name: scopes.find((r) => r.id === top.scope)?.name ?? top.scope, keys: lined.map((l) => l.key) } } : {}),
    ...(steer ? { steer } : {}),
    ...(root ? { top: { id: root, name: byId.get(root)?.name ?? root } } : {}),
    folds,
    foldOf,
    orders,
    // At work counts the builders the schedule draws as lanes, one on its way among them, so the page never counts one it does not draw; the limit is the house's own.
    house: { at: new Set(schedule.programs.flatMap((x) => x.lanes.flatMap((l) => (l.builder ? [l.builder.run] : l.starting ? [l.id] : [])))).size, ...(house.of !== undefined ? { of: house.of } : {}) },
    goals,
    trays: { takein: tray(takein), shape: tray(shape), prove: tray({ total: proveDone.total + proveWord.total, rows: [...proveDone.rows.map((r) => ({ ...r, works: true as const })), ...proveWord.rows] }) },
  };
}
