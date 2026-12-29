/**
 * Orchestrate as one page of three tabs (VAN-3180): a person's plans, a
 * list of all the open work, and a map of it. What is in view lives in the
 * address (orchestrate-page-model.ts). Each tab reads what it draws: Plans
 * reads its list and the one plan in view, or the builders at work, and
 * never the open work; Work and Map read the same rows
 * (orchestrate-work.ts), so a tile and a count never disagree.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { isPlan } from '../tracking/plans.ts';
import { QUIET_PROGRAM_DAYS } from '../tracking/map-gaps.ts';
import { mapPlaces, type MapMode } from '../tracking/scope-map.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { buildersStanding } from '../tracking/fuse.ts';
import { goalsOf, itemsById, placeFacts } from '../tracking/zoom-read.ts';
import { ownSaved, type SavedQuery } from '../tracking/saved-query.ts';
import { steeringOf, treeOf } from '../steering/rules.ts';
import { maySteer } from '../steering/text.ts';
import { scopeRows } from '../scopes/repo.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { factsOf } from '../widgets/applies.ts';
import { dayOf } from '../day.ts';
import { isMine, spaceName } from './library.ts';
import { planPageOf, type PlanPageModel } from './plan-page.ts';
import { plansOf } from './work-bulk.ts';
import { narrowedBy, orderIn, viewNamed } from './orchestrate-filter.ts';
import { countOf } from './orchestrate-found.ts';
import { atWorkNow, planLines } from './orchestrate-plans.ts';
import { LENSES, type Lens, type OrchestrateWork } from './orchestrate-work-model.ts';
import { planViews, viewBatch } from './orchestrate-views.ts';
import { freeEpic } from './free-builders.ts';
import { readsYours, workOf, type WorkAsk } from './orchestrate-work.ts';
import { shapeOf } from './worklist-model.ts';
import { ORCHESTRATE_PLACE, viewsKept } from '../prefs/display.ts';
import { readPrefs } from '../prefs/repo.ts';
import type { Roots } from '../tracking/open-rows.ts';
import { NOW, TABS, viewOf, type Kept, type OrchestratePage, type PageAt, type PageFold, type PageLane, type SavedView, type Tab } from './orchestrate-page-model.ts';

/** The most saved views the page counts. */
const COUNTED = 12;

/** What an address asks, each part as typed. */
export type PageAsk = { readonly [K in keyof PageAt]?: string };

const oneOf = <T extends string>(of: readonly T[], v: string | undefined): T | undefined => of.find((x) => x === v);

/** A plan as its own page reads it. */
async function planAt(ctx: AppContext, p: Principal, key: string): Promise<PlanPageModel> {
  const f = await findItem(ctx, p, key);
  if (!isPlan(f.kind.definition)) throw new HttpError(404, `${f.item.key} is not a plan`);
  const space = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.id === f.item.workspaceId);
  if (!space) throw new HttpError(404, `no plan ${key} that you may see`);
  return planPageOf(ctx, p, f, { slug: space.slug, name: spaceName(space, p.userId) });
}

/** The reader's saved views, each with how much it finds in the places drawn. */
export async function savedViews(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], saved: readonly SavedQuery[], roots: Roots = 'work'): Promise<readonly SavedView[]> {
  const spaces = [...new Set(places.flatMap((x) => x.workspaces))].sort();
  return Promise.all(saved.map(async (q, i): Promise<SavedView> => {
    const n = i < COUNTED ? await countOf(ctx, p, spaces, q.text, roots) : undefined;
    return { slug: q.slug, name: q.name, query: q.text, ...(n === undefined ? {} : { count: n }), ...(q.plans ? { plans: true as const } : {}), ...(q.space ? { space: q.space } : {}), ...(q.mine ? {} : { theirs: true as const }) };
  }));
}

/** What the list opens on, as its rows are read: the whole query, the view's own rule, and how the view is drawn. */
export function firstAsk(ask: PageAsk, saved: readonly SavedQuery[], kept: Kept, program?: string): Pick<WorkAsk, 'query' | 'all'> & { readonly first: NonNullable<WorkAsk['first']> } {
  const n = narrowedBy(ask.view, ask.query, saved.map((q) => ({ slug: q.slug, query: q.text })));
  const shape = shapeOf(n.view, ask, kept.mine[n.view], kept.shared[n.view], orderIn(n.query).sort);
  return { query: n.query, ...(ask.all ? { all: true } : {}), first: { shape, ...(viewNamed(n.view)?.only ? { view: n.view } : {}), ...(program ? { program } : {}) } };
}

/** The part of an address a page keeps as it was typed. */
export function keptAsk(ask: PageAsk): Pick<PageAt, 'query' | 'sort' | 'group' | 'cols' | 'rows' | 'all'> {
  return Object.fromEntries((['query', 'sort', 'group', 'cols', 'rows', 'all'] as const).flatMap((k) => (ask[k]?.trim() ? [[k, ask[k]!.trim()]] : [])));
}

/** The tree above the places drawn: its top, the departments and teams between, the lineup of the highest scope that steers, and each place's own where another steers it. */
export async function treeAbove(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], program: string | undefined): Promise<Pick<OrchestratePage, 'lineup' | 'lineups' | 'steer' | 'top' | 'folds' | 'foldOf'> & { readonly quietLine: (id: string) => number }> {
  const [steering, tree, scopes] = await Promise.all([steeringOf(ctx.dbRead, p.orgId), treeOf(ctx.dbRead, p.orgId), scopeRows(ctx.dbRead, p.orgId)]);
  const steers = [...steering.values()].filter((s) => s.lineup.length);
  const depth = (scope: string): number => {
    let n = 0;
    for (let up = tree.parents.get(scope); up; up = tree.parents.get(up)) n++;
    return n;
  };
  const highest = [...steers].sort((a, b) => depth(a.scope) - depth(b.scope) || a.scope.localeCompare(b.scope));
  /** What steers one place: its own lineup, else the highest over it. */
  const over = (place: string): (typeof steers)[number] | undefined => {
    const up = new Set<string>();
    for (let at: string | null | undefined = place; at; at = tree.parents.get(at)) up.add(at);
    return highest.find((s) => s.scope === place) ?? highest.find((s) => up.has(s.scope));
  };
  const first = program ? over(program) : highest[0];
  // With every place in view, each keeps the order it has when it is opened.
  const apart = program || !first ? [] : places.map((x) => ({ id: x.id, by: over(x.id) })).filter((x) => x.by !== first);
  const named = new Map((await itemsById(ctx, p, [...new Set([first, ...apart.map((x) => x.by)].flatMap((s) => s?.lineup ?? []))])).map((l) => [l.id, l.key]));
  const keysOf = (s: (typeof steers)[number] | undefined): readonly string[] => (s?.lineup ?? []).flatMap((id) => named.get(id) ?? []);
  const lined = keysOf(first);
  const byId = new Map(scopes.map((r) => [r.id, r]));
  const chains = places.filter((x) => byId.has(x.id)).map((x) => {
    const up: string[] = [];
    for (let at: string | null | undefined = tree.parents.get(x.id); at; at = tree.parents.get(at)) up.unshift(at);
    return { id: x.id, up };
  });
  const root = chains[0]?.up[0] !== undefined && chains.every((c) => c.up[0] === chains[0]!.up[0]) ? chains[0]!.up[0] : undefined;
  const folds: PageFold[] = [...new Set(chains.flatMap((c) => c.up.filter((u) => u !== root)))].map((id) => {
    const parent = tree.parents.get(id);
    return { id, name: byId.get(id)?.name ?? id, kind: (byId.get(id)?.kind ?? '').toLowerCase(), ...(parent && parent !== root ? { parent } : {}) };
  });
  const steer = first?.scope ?? program ?? root;
  return {
    ...(first && lined.length ? { lineup: { scope: first.scope, name: byId.get(first.scope)?.name ?? first.scope, keys: lined } } : {}),
    ...(apart.length ? { lineups: Object.fromEntries(apart.map((x) => [x.id, keysOf(x.by)])) } : {}),
    ...(steer ? { steer } : {}),
    ...(root && (await maySteer(ctx, p, root)) ? { top: { id: root, name: byId.get(root)?.name ?? root } } : {}),
    folds,
    foldOf: Object.fromEntries(chains.flatMap((c) => (c.up.length && c.up.at(-1) !== root ? [[c.id, c.up.at(-1)!]] : []))),
    quietLine: (id) => {
      for (let up: string | null | undefined = id; up; up = tree.parents.get(up)) {
        const d = steering.get(up)?.rules.quiet_days;
        if (d !== undefined) return d;
      }
      return QUIET_PROGRAM_DAYS;
    },
  };
}

/** Every open row of an Orchestrate, for a page that opened on the first of them (orchestrate-rest.ts). */
export async function orchestrateRows(ctx: AppContext, p: Principal, slug: string, mode: MapMode): Promise<OrchestrateWork> {
  const [{ person, places }, applies] = await Promise.all([mapPlaces(ctx, p, slug, mode), factsOf(ctx, p)]);
  return workOf(ctx, p, places, { person, ...(person && mode === 'mine' && readsYours(applies) ? { yours: true } : {}) });
}

/** The page model of an address of Orchestrate, for a person's own (`slug` their space) or a space's. */
export async function orchestratePage(ctx: AppContext, p: Principal, slug: string, base: string, mode: MapMode, ask: PageAsk): Promise<OrchestratePage> {
  const today = dayOf();
  const [{ person, places }, applies, spaces] = await Promise.all([mapPlaces(ctx, p, slug, mode), factsOf(ctx, p), accessibleWorkspaces(ctx.db, p)]);
  // A person who leads no program and has no agent plans nothing: the page opens on their own work alone (VAN-5044 point 4); Everything still draws it all.
  const yours = person && mode === 'mine' && readsYours(applies);
  const tab: Tab = oneOf(TABS, ask.tab) ?? (yours ? 'work' : 'plans');
  const lens: Lens = oneOf(LENSES, ask.lens) ?? 'state';
  const program = ask.program && places.some((x) => x.id === ask.program) ? ask.program : undefined;
  // Each read starts as soon as what it needs is known: only a saved view's words wait on another.
  const listed = ownSaved(ctx, p);
  const standing = buildersStanding(ctx.dbRead, p.orgId, null);
  const at = ask.at ?? (tab === 'plans' ? NOW : undefined);
  const prefs = readPrefs(ctx.dbRead, p.userId);
  const [plans, views, house, tree, saved, plan, batch, now, work, facts, goals, epic] = await Promise.all([
    planLines(ctx, p, places, person && mode === 'mine', today, listed),
    tab === 'plans' ? listed.then((l) => planViews(ctx, p, places, l)) : [],
    standing,
    treeAbove(ctx, p, places, program),
    tab === 'plans' ? [] : listed.then((l) => savedViews(ctx, p, places, l)),
    tab === 'plans' && at && at !== NOW && !viewOf(at) ? planAt(ctx, p, at) : undefined,
    tab === 'plans' && at && viewOf(at) ? listed.then((l) => viewBatch(ctx, p, places, l, at)) : undefined,
    tab === 'plans' ? standing.then(({ work }) => atWorkNow(ctx, p, work, places.flatMap((x) => x.workspaces))) : undefined,
    tab === 'plans' ? undefined : Promise.all([listed, prefs]).then(([l, kept]) => {
      const { first, ...asks } = firstAsk(ask, l, { place: ORCHESTRATE_PLACE, mine: viewsKept(kept['display.list'], ORCHESTRATE_PLACE), shared: {} }, program);
      const { shape, ...narrow } = first;
      return workOf(ctx, p, places, { person, ...(yours ? { yours } : {}), ...asks, days: tab === 'map' && lens === 'done', first: { ...narrow, ...(tab === 'work' ? { shape } : {}) } });
    }),
    placeFacts(ctx, p, places),
    tab === 'plans' ? [] : goalsOf(ctx, p, places),
    at === NOW ? standing.then((s) => (s.of === undefined || s.at < s.of ? freeEpic(ctx, p, places) : undefined)) : undefined,
  ]);
  const mine = saved.find((q) => q.slug === ask.view);
  const lanes: PageLane[] = places.map((x) => {
    const last = facts.touched.get(x.id);
    const idle = last ? Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000) : undefined;
    return { id: x.id, name: x.name, program: !x.id.startsWith('space:'), roadmap: facts.roadmaps.has(x.id), shipped: facts.shipped.get(x.id) ?? 0, ...(x.open && idle !== undefined && idle >= tree.quietLine(x.id) ? { quiet: idle } : {}) };
  });
  const { quietLine: _line, ...above } = tree;
  // A space's plans go in its own Plans list, for whoever may write there; anyone else's go in their own.
  const here = person ? undefined : spaces.find((w) => w.slug === slug && w.role !== 'viewer');
  const home = here ?? spaces.find((w) => isMine(w, p.userId));
  return {
    tab,
    ...(at ? { at } : {}),
    ...(program ? { program } : {}),
    ...(ask.in?.trim() ? { in: ask.in.trim() } : {}),
    ...keptAsk(ask),
    ...(ask.view && (mine || viewNamed(ask.view)) ? { view: ask.view } : {}),
    mode,
    base,
    space: slug,
    lens,
    lanes,
    ...above,
    house: { at: house.at, ...(house.of !== undefined ? { of: house.of } : {}), ...(now ? { you: now.you.rows.length + (now.you.more ?? 0) } : {}) },
    plans,
    views,
    ...(plan ? { plan } : {}),
    ...(batch ? { batch } : {}),
    ...(now && at === NOW ? { now: { ...now, ...(epic ? { epic } : {}) } } : {}),
    ...(work ? { work } : {}),
    saved,
    kept: { place: ORCHESTRATE_PLACE, mine: viewsKept((await prefs)['display.list'], ORCHESTRATE_PLACE), shared: {} },
    goals,
    ...(home ? { newPlan: plansOf(home.slug) } : {}),
    ...(yours ? { yours: true as const } : {}),
  };
}
