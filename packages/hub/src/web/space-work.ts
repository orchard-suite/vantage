/**
 * A space's own Work page (VAN-5073): the one work list, over this space.
 * It is the page Orchestrate's Work draws (orchestrate-page-model.ts),
 * read the same way, with the space's own people's tasks and risks in it
 * too, the views saved in the space, and the display the space set for
 * everyone. A department's space reads every program under it. The board
 * keeps a page of its own (work-page.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { dayOf } from '../day.ts';
import { mineAt, placeOf, sharedAt, viewsKept, viewsShared } from '../prefs/display.ts';
import { readPrefs } from '../prefs/repo.ts';
import { listedLanes } from '../catalog/lane-list.ts';
import { declinesByLine } from '../tracking/align.ts';
import { spaceLanes } from '../tracking/lanes.ts';
import { isRequest } from '../tracking/risk.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { viewsIn } from '../tracking/saved-query.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { mapPlaces } from '../tracking/scope-map.ts';
import { goalsOf } from '../tracking/zoom-read.ts';
import { isMine, plural, spaceName } from './library.ts';
import { filtersOf, plansOf } from './work-bulk.ts';
import { planLines } from './orchestrate-plans.ts';
import { firstAsk, keptAsk, savedViews, treeAbove, type PageAsk } from './orchestrate-page.ts';
import type { Kept, OrchestratePage, PageLane } from './orchestrate-page-model.ts';
import type { OrchestrateWork, WorkSite } from './orchestrate-work-model.ts';
import { workOf } from './orchestrate-work.ts';
import { orchestrateOf } from './work-head.ts';
import { viewNamed } from './orchestrate-filter.ts';
import { scopesOf } from './work-model.ts';
import { isView } from './list/display.ts';
import type { SpaceHead } from './space-head.ts';

/** A line a request's decline quoted, how often, and the declined requests that quote it (VAN-3149). */
export interface DeclineLine {
  readonly ref: string;
  readonly quote: string;
  readonly n: number;
  readonly keys: readonly { readonly key: string; readonly href: string }[];
}

export interface SpaceWorkView {
  readonly head: SpaceHead;
  readonly page: OrchestratePage;
  /** What the space holds, in a few quiet words beside the title. */
  readonly words: string;
  /** Where this space's work is planned and handed out (VAN-3180 point 1). */
  readonly orchestrate: { readonly text: string; readonly href: string };
  /** A scope at or above the space steers it, so its lineup is one of the looks (VAN-3086). */
  readonly lineup?: true;
  /** The space keeps no work list yet: where to make one. */
  readonly none?: { readonly href: string };
  /** The space's request kind, by its address, and the lines its declines quote: its front door stands under a list of requests (VAN-3029). */
  readonly door?: { readonly kind: string; readonly declines: readonly DeclineLine[]; /** A list in the catalog holds a group of its askers, so mail from people no list knows may wait for its team (VAN-3163). */ readonly held?: true };
  /** The reader last had the board open, and now the list: the page remembers it. */
  readonly remember?: true;
}

const baseOf = (ws: Pick<AccessibleWorkspace, 'slug'>): string => `/w/${encodeURIComponent(ws.slug)}`;

/** The place the space's work is read from: the space alone, or every program under a department. */
async function placesOf(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, dept: string | undefined): Promise<readonly SchedulePlace[]> {
  if (dept && ws.kind === 'team') {
    const { places } = await mapPlaces(ctx, p, ws.slug, 'ours');
    if (places.length) return places;
  }
  return [{ id: ws.program ?? ws.scope ?? `space:${ws.slug}`, name: spaceName(ws, p.userId), workspaces: [ws.id], open: 0 }];
}

/** Every open row of a space's Work, for a page that opened on the first of them. */
export async function spaceRows(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<OrchestrateWork> {
  const { dept } = await scopesOf(ctx, p.orgId, ws.slug);
  return workOf(ctx, p, await placesOf(ctx, p, ws, dept), { person: false, roots: 'listed' });
}

/** Whether an address asks for the list itself: a view of it, or how its rows are ordered, grouped, or drawn, which the board never reads. */
const namesList = (q: Readonly<Record<string, string | undefined>>): boolean => (q['view'] ? q['view'] !== 'board' : ['sort', 'group', 'cols', 'rows', 'all'].some((k) => q[k]));

/** Whether the space opens on its board: what the address names, then what its reader last opened, then what the space set for everyone. */
export async function opensOnBoard(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, q: Readonly<Record<string, string | undefined>>): Promise<boolean> {
  if (q['view'] === 'board') return true;
  if (namesList(q)) return false;
  const place = placeOf(ws.slug, undefined);
  return (mineAt(await readPrefs(ctx.dbRead, p.userId), place).view ?? sharedAt(ws.settings, place)?.view) === 'board';
}

/** The address an old link means now: a kind, an owner, a holder, a scope, or a label is a clause, a saved query is its view, the lineup is an order, and an empty query is everything. Nothing for one that stands as it is. */
export function movedWork(ws: Pick<AccessibleWorkspace, 'slug'>, q: Readonly<Record<string, string>>, kindAt: string | undefined): string | undefined {
  const { kind, look, view, query: asked, owner, holder, scope, label, ...rest } = q;
  const query = filtersOf(q).query ?? asked;
  if (view === 'board' || look === 'board' || look === 'roadmap') return look ? `${baseOf(ws)}?${new URLSearchParams({ ...rest, ...(kind ? { kind } : {}), ...(query ? { query } : {}), view: 'board' })}` : undefined;
  const named = /^saved: ?([a-z0-9][a-z0-9-]*)$/.exec(query?.trim() ?? '')?.[1];
  const old = [owner, holder, scope, label].some((x) => x !== undefined) || kind !== undefined || look !== undefined || query === '' || named !== undefined || (view !== undefined && isView(view) && view !== 'list');
  if (!old) return undefined;
  const text = [...(kindAt ? [`kind: ${kindAt}`] : []), ...(named || !query ? [] : [query]), ...(kindAt && !query ? ['state: open'] : [])].join(' ');
  const to = new URLSearchParams({ ...rest, view: named ?? (query === '' && !kindAt ? 'all' : view && !isView(view) ? view : 'list'), ...(text ? { query: text } : {}), ...(look === 'lineup' ? { sort: 'lineup' } : {}) });
  return `${baseOf(ws)}?${to}`;
}

/** What a space holds, in words: its items, and the domains and features its open work names. */
function wordsOf(n: number, sites: Readonly<Record<string, WorkSite>>): string {
  const answered = Object.entries(sites).filter(([, s]) => s.href !== undefined || s.status !== undefined);
  const domains = new Set(answered.flatMap(([, s]) => (s.name.includes(' › ') ? [s.name.split(' › ')[0]] : [])));
  const features = answered.filter(([id]) => !id.startsWith('domain:')).length;
  return [plural(n, 'item'), ...(domains.size ? [plural(domains.size, 'domain')] : []), ...(features ? [plural(features, 'feature')] : [])].join(' · ');
}

/** A space's Work page, for the list and the lineup. */
export async function spaceWorkView(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, kinds: readonly KindRow[], head: SpaceHead, ask: PageAsk): Promise<SpaceWorkView> {
  const place = placeOf(ws.slug, undefined);
  const today = dayOf();
  const [prefs, listed, { dept, steer }, spaces] = await Promise.all([readPrefs(ctx.dbRead, p.userId), viewsIn(ctx, p, ws.id), scopesOf(ctx, p.orgId, ws.slug), accessibleWorkspaces(ctx.db, p)]);
  const kept: Kept = { place, mine: viewsKept(prefs['display.list'], place), shared: viewsShared(ws.settings, place) };
  const places = await placesOf(ctx, p, ws, dept);
  const program = ask.program && places.some((x) => x.id === ask.program) ? ask.program : undefined;
  const scope = program ?? dept ?? ws.program ?? ws.scope ?? undefined;
  const request = kinds.find((k) => isRequest(k.definition));
  const [work, tree, saved, plans, goals, declines, board] = await Promise.all([
    workOf(ctx, p, places, { person: false, roots: 'listed', ...firstAsk(ask, listed, kept, program) }),
    scope ? treeAbove(ctx, p, places, scope) : undefined,
    savedViews(ctx, p, places, listed, 'listed'),
    planLines(ctx, p, places, false, today),
    goalsOf(ctx, p, places),
    request && ws.role === 'author' ? declinesByLine(ctx.dbRead, [ws.id], request.id) : [],
    opensOnBoard(ctx, p, ws, {}),
  ]);
  const lanes: PageLane[] = places.map((x) => ({ id: x.id, name: x.name, program: !x.id.startsWith('space:'), roadmap: true, shipped: 0 }));
  const home = ws.role === 'viewer' ? spaces.find((w) => isMine(w, p.userId)) : ws;
  // An address may still name a look the list no longer has; it opens the list.
  const { view, ...rest } = ask;
  const page: OrchestratePage = {
    tab: 'work',
    ...(program ? { program } : {}),
    ...keptAsk(rest),
    ...(view && (viewNamed(view) || saved.some((s) => s.slug === view)) ? { view } : {}),
    mode: 'ours',
    base: baseOf(ws),
    space: ws.slug,
    lens: 'state',
    lanes,
    folds: [],
    foldOf: {},
    ...(tree?.lineup ? { lineup: tree.lineup } : {}),
    ...(tree?.steer ? { steer: tree.steer } : {}),
    house: { at: 0 },
    plans,
    views: [],
    work,
    saved,
    kept,
    of: { name: head.name, ...(ws.role === 'author' ? { sharedApi: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}/displays/all` } : {}), ...(board ? { board: true as const } : {}) },
    goals,
    ...(home ? { newPlan: plansOf(home.slug) } : {}),
  };
  return {
    head,
    page,
    words: wordsOf(work.everything ?? work.rows.length, work.sites),
    orchestrate: orchestrateOf(ws),
    ...(dept !== undefined || steer !== undefined ? { lineup: true as const } : {}),
    ...(!kinds.length && dept === undefined && steer === undefined ? { none: { href: `${baseOf(ws)}/flow/new` } } : {}),
    ...(request ? { door: { kind: request.address, declines: declines.slice(0, 5).map((d) => ({ ref: d.ref, quote: d.quote, n: d.declines, keys: d.keys.slice(0, 6).map((key) => ({ key, href: `/w/${encodeURIComponent(ws.slug)}/work/${encodeURIComponent(key)}` })) })), ...(ws.role === 'author' && listedLanes(spaceLanes(ws)).length ? { held: true as const } : {}) } } : {}),
    ...(board && namesList(ask) ? { remember: true as const } : {}),
  };
}
