/**
 * Orchestrate as one page that zooms (VAN-3180 point 1, VAN-0032): all
 * programs, one program, an epic or a sprint, one item. The zoom lives in
 * the address as `at` (a program's place, or an item's key), with the look
 * and the stop of the loop in view. The page reads in two parts. Its head
 * is what every look draws: the open work as thin rows (orchestrate-work.ts),
 * each place's sprints, shipped epics, shelf, and last touch, the lineup of
 * the highest scope that steers, the house's builders, and the reader's
 * goals. Its board is the schedule of every place (VAN-3166), its started work,
 * and the trays of Take in, Shape, and Prove. The List never reads the
 * board, and the map draws from the head while its board is on the way.
 */
import type { ScheduleData } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { QUIET_PROGRAM_DAYS } from '../tracking/map-gaps.ts';
import { mapPlaces, type MapMode } from '../tracking/scope-map.ts';
import { scheduleOf, type SchedulePlace } from '../tracking/schedule.ts';
import { outlineOf } from '../tracking/schedule-outline.ts';
import { buildersStanding } from '../tracking/fuse.ts';
import { goalsOf, itemsById, ownGos, placeFacts, type ShelfRow, type ZoomSprint } from '../tracking/zoom-read.ts';
import { trayFactsOf, type TrayFacts } from '../program/facts.ts';
import { steeringOf, treeOf } from '../steering/rules.ts';
import { scopeRows } from '../scopes/repo.ts';
import { itemUrl } from './work-views.ts';
import { planPageOf, type PlanPageModel } from './plan-page.ts';
import { planBands, type PlanBands } from './plan-bands.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { isMine, spaceName } from './library.ts';
import { dayOf } from '../day.ts';
import { planChoices } from '../tracking/plans.ts';
import { barAt, plansOf, SHARED_ACTS, type BulkBar, type FilterBar } from './work-bulk.ts';
import { LENSES, type Lens, type OrchestrateWork, type WorkRow } from './orchestrate-work-model.ts';
import { readsYours, workOf } from './orchestrate-work.ts';
import { factsOf } from '../widgets/applies.ts';
import { readPrefs } from '../prefs/repo.ts';

export const ZOOMS = ['all', 'program', 'epic', 'sprint', 'item'] as const;
export type Zoom = (typeof ZOOMS)[number];
/** The loop's seven stops and the shelf (VAN-0032), each a tray. */
export const STOPS = ['takein', 'shape', 'lineup', 'plan', 'run', 'prove', 'review', 'shelf'] as const;
export type Stop = (typeof STOPS)[number];
/** The four looks (VAN-3180, VAN-5044 point 4): the map and its epics, the builders, when, and every open item as a list. */
export const LOOKS = ['epics', 'builders', 'timeline', 'list'] as const;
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

/** What only the schedule can say: who builds what and when, and the tray of each stop. */
export interface OrchestrateBoard {
  readonly schedule: ScheduleData;
  /** The epics and items started one at a time that hold an open go of their own, by key: Stop pauses it. */
  readonly gos: readonly string[];
  readonly trays: { readonly takein: ZoomTray; readonly shape: ZoomTray; readonly prove: ZoomTray };
  /** The sprint in view as its own page reads it (VAN-3211), which the sprint zoom draws under its level lines. */
  readonly plan?: PlanPageModel;
  /** Every plan of the places in three bands, running, up next, and past, with the work started outside a plan (plan-bands.ts). */
  readonly bands: PlanBands;
}

/** What every look draws. */
export interface OrchestrateHead {
  readonly zoom: Zoom;
  /** What the address asked to zoom to: a place's id or an item's key. */
  readonly at?: string;
  readonly mode: MapMode;
  readonly look: Look;
  /** The looks this reader may open: a person who leads no program and has no agent has the List and the Timeline of their own work. */
  readonly looks: readonly Look[];
  readonly stop: Stop;
  /** The address named the stop, so its tray is open. */
  readonly stopped?: true;
  /** What the map's tiles and the List's rows show (VAN-3180 point 10). */
  readonly lens: Lens;
  /** The open work in view, and what of it waits on the reader. */
  readonly work: OrchestrateWork;
  /** The bar that narrows the work drawn, keeping the zoom in view. */
  readonly filter: FilterBar;
  /** What the picked tiles and rows may take beside a start: the reader's own sprints, and where a new one goes. */
  readonly acts: BulkBar;
  /** The page's own path, which every zoom's address starts from. */
  readonly base: string;
  /** The space whose Orchestrate this is, by slug: the reader's own for theirs. */
  readonly space: string;
  /** The place in view, from the program zoom in. */
  readonly lane?: string;
  /** The epic in view, at the epic and item zooms. */
  readonly epic?: ZoomThing;
  /** The item in view, at the item zoom. */
  readonly item?: ZoomThing;
  /** The sprint in view, by key. */
  readonly sprint?: string;
  readonly crumbs: readonly { readonly label: string; readonly href?: string }[];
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
  /** Builders at work in the house, and the most it lets run at once. */
  readonly house: { readonly at: number; readonly of?: number };
  readonly goals: readonly { readonly key: string; readonly title: string; readonly href: string }[];
  /** How many things wait at the stops the programs' facts count. */
  readonly waits: { readonly takein: number; readonly shape: number; readonly prove: number };
}

/** The head with its board: what the zooms of the epics, the Builders, the Timeline, and the trays draw. */
export interface OrchestrateZoom extends OrchestrateHead, OrchestrateBoard {}

/** The page as it opens: its board comes along where the look cannot draw without it. */
export interface OrchestratePage extends OrchestrateHead {
  readonly board?: OrchestrateBoard;
}

export interface ZoomAsk {
  readonly at?: string;
  readonly look?: string;
  readonly stop?: string;
  readonly lens?: string;
  /** An item query that narrows the work drawn. */
  readonly query?: string;
}

const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
const TRAY_ROWS = 8;

/** The address of a zoom of this page, keeping its mode; the stop goes along only when it is asked. */
export function zoomHref(base: string, mode: MapMode, to: { readonly at?: string; readonly look?: Look; readonly stop?: Stop }): string {
  const q = new URLSearchParams();
  if (mode !== 'mine') q.set('mode', mode);
  if (to.at) q.set('at', to.at);
  if (to.look) q.set('look', to.look);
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

type Facts = ReadonlyMap<string, TrayFacts>;
type FactRow = { readonly key: string; readonly title: string; readonly note?: string; readonly asked?: string; readonly state?: string };
const programsIn = (places: readonly SchedulePlace[], lane?: string): string[] => places.filter((x) => !x.id.startsWith('space:') && (!lane || x.id === lane)).map((x) => x.id);

/** The trays of Take in, Shape, and Prove, from each program's facts. */
async function traysOf(ctx: AppContext, p: Principal, pf: Facts, programs: readonly string[]): Promise<OrchestrateBoard['trays']> {
  const rowsOf = (pick: (f: TrayFacts) => { readonly rows: readonly FactRow[]; readonly total: number }, says?: (r: FactRow) => string | undefined): { total: number; rows: Omit<ZoomRow, 'href'>[] } => {
    const rows: Omit<ZoomRow, 'href'>[] = [];
    let total = 0;
    for (const id of programs) {
      const f = pf.get(id);
      if (!f) continue;
      const part = pick(f);
      total += part.total;
      for (const r of part.rows) {
        const s = says?.(r);
        rows.push({ key: r.key, title: r.title, lane: id, ...(s ? { says: s } : {}) });
      }
    }
    return { total, rows };
  };
  const takein = rowsOf((f) => f.requests, (r) => (r.asked ? `Asked ${r.asked}` : undefined));
  const shape = rowsOf((f) => f.proposals, (r) => r.note);
  const done = rowsOf((f) => f.orphan, () => 'Shipped, and nobody has looked');
  const word = rowsOf((f) => f.unproven, () => 'Done on a word; its proof has not certified it');
  const prove = { total: done.total + word.total, rows: [...done.rows.map((r) => ({ ...r, works: true as const })), ...word.rows] };
  const where = await hrefsOf(ctx, p.orgId, [takein, shape, prove].flatMap((t) => t.rows.slice(0, TRAY_ROWS).map((r) => r.key)));
  const tray = (t: { readonly total: number; readonly rows: readonly Omit<ZoomRow, 'href'>[] }): ZoomTray => ({ total: t.total, rows: t.rows.slice(0, TRAY_ROWS).map((r) => ({ ...r, href: where.get(r.key)?.href ?? '' })) });
  return { takein: tray(takein), shape: tray(shape), prove: tray(prove) };
}

/** The sprint an address names, as its own page reads it. */
async function sprintPage(ctx: AppContext, p: Principal, key: string): Promise<PlanPageModel | undefined> {
  const f = await findItem(ctx, p, key);
  const space = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
  return space ? planPageOf(ctx, p, f, { slug: space.slug, name: spaceName(space, p.userId) }) : undefined;
}

/** The board of some places: the schedule, the gos that carry its work, the trays of the place in view, and the sprint in view. */
async function boardIn(ctx: AppContext, p: Principal, person: boolean, places: readonly SchedulePlace[], view: { readonly zoom: Zoom; readonly lane?: string; readonly sprint?: string }): Promise<OrchestrateBoard> {
  const programs = programsIn(places);
  const [schedule, trays, plan, bands] = await Promise.all([
    scheduleOf(ctx, p, places, { person }),
    trayFactsOf(ctx, p, programs).then((pf) => traysOf(ctx, p, pf, programsIn(places, view.lane))),
    view.sprint ? sprintPage(ctx, p, view.sprint) : undefined,
    planBands(ctx, p, places),
  ]);
  const started = schedule.programs.flatMap((x) => [...x.streams.map((st) => st.key), ...Object.values(x.cards).filter((c) => c.live || c.class === 'in-progress').map((c) => c.key)]);
  const gos = await ownGos(ctx, p, [...new Set(started)].slice(0, 500));
  // Every program but the one in view comes as an outline: its cards come with its zoom (VAN-3180). A sprint may run across programs, so its zoom keeps them all.
  const outline = view.zoom === 'all' || (view.zoom !== 'sprint' && view.lane !== undefined);
  return { schedule: outline ? outlineOf(schedule, view.lane) : schedule, gos, trays, bands, ...(plan ? { plan } : {}) };
}

/** Where an address zooms: a place by its id, or an item by its key, with every level above it. */
interface View {
  readonly zoom: Zoom;
  readonly lane?: string;
  readonly epic?: ZoomThing;
  readonly item?: ZoomThing;
  readonly sprint?: string;
  /** The levels from the top down to the thing in view, each with what `at` opens it. */
  readonly path: readonly { readonly label: string; readonly at?: string }[];
}

async function viewOf(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], at: string | undefined): Promise<View> {
  const names = new Map(places.map((x) => [x.id, x.name]));
  if (!at) return { zoom: 'all', path: [] };
  if (!KEY.test(at)) {
    if (!names.has(at)) throw new HttpError(404, `${at} is not a program this Orchestrate draws; it draws ${[...names.keys()].join(', ') || 'none'}`);
    return { zoom: 'program', lane: at, path: [{ label: names.get(at)!, at }] };
  }
  const f = await findItem(ctx, p, at);
  const chain = await chainOf(ctx, f.item.id);
  const self = chain[0]!;
  const lane = placeOfItem(places, self);
  const up = lane ? [{ label: names.get(lane) ?? lane, at: lane }] : [];
  const here = { label: self.title, at: self.key };
  if (self.root === 'plan') return { zoom: 'sprint', ...(lane ? { lane } : {}), sprint: self.key, path: [...up, here] };
  const top = [...chain].reverse().find((c) => c.root === 'roadmap-item') ?? chain.at(-1)!;
  const whole = top.key === self.key && self.parts;
  return {
    zoom: whole ? 'epic' : 'item',
    ...(lane ? { lane } : {}),
    // An item part of nothing, with no part of its own, stands under no epic.
    ...(top.key !== self.key || self.parts ? { epic: thing(top) } : {}),
    ...(whole ? {} : { item: thing(self) }),
    path: [...up, ...(top.key !== self.key ? [{ label: top.title, at: top.key }] : []), here],
  };
}

/** The board of a zoom alone, for the page that opened without it. */
export async function orchestrateBoard(ctx: AppContext, p: Principal, slug: string, mode: MapMode, ask: Pick<ZoomAsk, 'at'>): Promise<OrchestrateBoard> {
  const { person, places } = await mapPlaces(ctx, p, slug, mode);
  return boardIn(ctx, p, person, places, await viewOf(ctx, p, places, ask.at?.trim()));
}

/** One program's open rows, which the page at the all zoom counts by tile and loads when the program opens. */
export type PlaceWork = Pick<OrchestrateWork, 'rows' | 'under' | 'kinds'>;

/** The open rows of one place of a zoom, for the page that drew it as counts. */
export async function orchestratePlaceWork(ctx: AppContext, p: Principal, slug: string, mode: MapMode, ask: Pick<ZoomAsk, 'at' | 'query'>): Promise<PlaceWork> {
  const at = ask.at?.trim();
  if (!at) throw new HttpError(400, "a place's work names the place: at=<a program's id>");
  const { person, places } = await mapPlaces(ctx, p, slug, mode);
  const { lane } = await viewOf(ctx, p, places, at);
  const query = ask.query?.trim();
  const work = await workOf(ctx, p, places, { person, ...(query ? { query } : {}), outline: { keep: (r) => r.lane === lane, sprints: Promise.resolve(new Set()) } });
  return { rows: work.rows.filter((r) => r.lane === lane), ...(work.under ? { under: work.under } : {}), kinds: work.kinds };
}

const oneOf = <T extends string>(of: readonly T[], v: string | undefined): T | undefined => of.find((x) => x === v);

/** The page model of one zoom of Orchestrate, for a person's own (`slug` their space) or a space's. */
export async function orchestrateZoom(ctx: AppContext, p: Principal, slug: string, base: string, mode: MapMode, ask: ZoomAsk): Promise<OrchestratePage> {
  const at = ask.at?.trim() || undefined;
  const [{ person, places }, prefs, applies] = await Promise.all([mapPlaces(ctx, p, slug, mode), readPrefs(ctx.dbRead, p.userId), factsOf(ctx, p)]);
  const view = await viewOf(ctx, p, places, at);
  // A person who leads no program and has no agent reads their own work alone, as a list or by when (VAN-5044 point 4); Everything still draws it all.
  const yours = person && mode === 'mine' && readsYours(applies);
  const looks: readonly Look[] = yours ? ['list', 'timeline'] : LOOKS;
  const kept = oneOf(looks, ask.look) ?? oneOf(looks, prefs['orchestrate.look']) ?? (applies.programs || !person ? 'epics' : 'list');
  // One item is nothing to list: its own zoom draws it.
  const look: Look = kept === 'list' && view.zoom === 'item' ? 'epics' : kept;
  const asked = oneOf(STOPS, ask.stop);
  const programs = programsIn(places);
  const query = ask.query?.trim();
  const inline = asked !== undefined || look === 'builders' || look === 'timeline' || (look === 'epics' && (view.zoom === 'sprint' || view.zoom === 'item'));
  const placed = placeFacts(ctx, p, places);
  // Past the reader's own work, the page sends the rows of the place in view and counts the rest by tile: a program's rows load when it opens.
  const shown = (r: WorkRow): boolean => (view.lane !== undefined && r.lane === view.lane) || r.epic === view.epic?.key || (view.sprint !== undefined && r.plan === view.sprint) || r.key === view.item?.key;
  const named = steeringOf(ctx.dbRead, p.orgId).then((st) => new Set([...st.values()].flatMap((s) => s.lineup)));
  const outline = yours ? {} : { outline: { keep: shown, sprints: placed.then((f) => new Set(f.sprints.filter((s) => s.state !== 'closed').map((s) => s.key))), lined: named } };
  const [work, facts, house, goals, steering, tree, scopes, pf, plans, own, board] = await Promise.all([
    workOf(ctx, p, places, { person, ...(yours ? { yours } : {}), ...(query ? { query } : {}), ...outline }),
    placed,
    buildersStanding(ctx.dbRead, p.orgId, null),
    goalsOf(ctx, p, places),
    steeringOf(ctx.dbRead, p.orgId),
    treeOf(ctx.dbRead, p.orgId),
    scopeRows(ctx.dbRead, p.orgId),
    trayFactsOf(ctx, p, programs),
    planChoices(ctx, p, { owner: p.userId }),
    accessibleWorkspaces(ctx.db, p).then((all) => all.find((w) => isMine(w, p.userId))),
    inline ? boardIn(ctx, p, person, places, view) : undefined,
  ]);
  const { lane } = view;
  const href = (to?: string): string => zoomHref(base, mode, { ...(to ? { at: to } : {}), look });
  const path = [{ label: yours ? 'Your work' : 'All programs' }, ...view.path] as readonly { readonly label: string; readonly at?: string }[];
  const crumbs = path.map((c, i) => (i === path.length - 1 ? { label: c.label } : { label: c.label, href: href(c.at) }));
  // A running sprint in view turns the tray to Run, a draft to Plan; else it opens on the lineup.
  const inView = view.sprint ? facts.sprints.find((s) => s.key === view.sprint) : undefined;
  const stop: Stop = asked ?? (inView?.state === 'running' || view.zoom === 'item' ? 'run' : inView ? 'plan' : 'lineup');

  // The lineup of the highest scope that steers; a program in view reads its own, else its department's.
  const steers = [...steering.values()].filter((s) => s.lineup.length);
  const depth = (scope: string): number => {
    let n = 0;
    for (let up = tree.parents.get(scope); up; up = tree.parents.get(up)) n++;
    return n;
  };
  const steered = lane ? steering.get(lane) : undefined;
  const above = lane ? steers.filter((s) => { for (let up: string | null | undefined = lane; up; up = tree.parents.get(up)) if (up === s.scope) return true; return false; }) : steers;
  const top = steered?.lineup.length ? steered : [...above].sort((a, b) => depth(a.scope) - depth(b.scope) || a.scope.localeCompare(b.scope))[0];
  const lined = top ? await itemsById(ctx, p, top.lineup) : [];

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
  const lens = oneOf(LENSES, ask.lens) ?? 'everything';
  const keep = { ...(mode === 'mine' ? {} : { mode }), at, look, ...(lens === 'everything' ? {} : { lens }) };
  const filter = barAt(base, keep, query, 'Filter, or type a field like state:', [], { ...(query ? { clear: href(at) } : {}), error: work.filter?.error });
  const count = (n: (f: TrayFacts) => number): number => programsIn(places, lane).reduce((sum, id) => sum + (pf.get(id) ? n(pf.get(id)!) : 0), 0);

  return {
    zoom: view.zoom,
    ...(at ? { at } : {}),
    mode,
    look,
    looks,
    stop,
    ...(asked ? { stopped: true as const } : {}),
    lens,
    work,
    filter,
    acts: { ...SHARED_ACTS, plans, ...(own ? { newPlan: plansOf(own.slug) } : {}) },
    base,
    space: slug,
    ...(lane ? { lane } : {}),
    ...(view.epic ? { epic: view.epic } : {}),
    ...(view.item ? { item: view.item } : {}),
    ...(view.sprint ? { sprint: view.sprint } : {}),
    crumbs,
    lanes,
    sprints: facts.sprints,
    shelf: facts.shelf,
    ...(top && lined.length ? { lineup: { scope: top.scope, name: scopes.find((r) => r.id === top.scope)?.name ?? top.scope, keys: lined.map((l) => l.key) } } : {}),
    ...(steer ? { steer } : {}),
    ...(root ? { top: { id: root, name: byId.get(root)?.name ?? root } } : {}),
    folds,
    foldOf,
    house: { at: house.at, ...(house.of !== undefined ? { of: house.of } : {}) },
    goals,
    waits: { takein: count((f) => f.requests.total), shape: count((f) => f.proposals.total), prove: count((f) => f.orphan.total + f.unproven.total) },
    ...(board ? { board } : {}),
  };
}
