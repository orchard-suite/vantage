/**
 * The Work tab's model (VAN-5017): settles the reader's display for the
 * place (the address, then theirs, then the space's default, then the
 * kind's own), reads the rows that display needs through the tracking
 * verbs, so a person sees what an agent or a module would, and hands the
 * list engine its source. A board by state reads each state as its own
 * column, its done columns what its view's done query holds, this week's
 * finished work by default (VAN-3060). A space's own list and lineup are
 * the one work list (space-work.ts), never read here. A board's columns are
 * the lifecycle, and a shared view of it narrows and shapes it for everyone
 * alike (VAN-3101). The list opens by the day filed, each day whole
 * (VAN-5073), and the facets count the space's items by kind, filer, and
 * state. A saved query is read the same way, wherever its items are
 * (VAN-3042): its text is the bar's query and what the facets count, it
 * shows the timeline and the flow of waits beside the list and the board,
 * and each row names the work behind it (query-source.ts).
 */
import { agentShort } from '../auth/agent-shown.ts';
import { startersOf } from '../tracking/standing.ts';
import { agentLabels } from '../auth/agents.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { jobOf, kindAmong, kindNamed, kindSlug, rootOf, type KindRow } from '../tracking/kinds.ts';
import { levelOf, spaceSteps } from '../tracking/steps.ts';
import type { FindQuery } from '../tracking/where.ts';
import { find, people, type Row } from '../tracking/read.ts';
import { allOf, parseQuery } from '../tracking/query.ts';
import { columnsFor, forecastsFor, runQuery } from '../tracking/query-read.ts';
import { titlesOf } from '../insights/named.ts';
import { viewsIn, type SavedQuery } from '../tracking/saved-query.ts';
import { workBehind } from '../tracking/work-behind.ts';
import { QUERY_VIEWS, WORK_PROP, queryHref, queryOptions, queryPlace, withWorkSay, workGrouping } from './query-source.ts';
import { BUILT_VIEWS, readsByStart } from './work-saved.ts';
import type { Sort } from '../tracking/query.ts';
import { readPrefs } from '../prefs/repo.ts';
import { mineAt, placeOf, sharedAt } from '../prefs/display.ts';
import { floorRuns } from '../floor/read.ts';
import { money } from '../floor/words.ts';
import { filtersOf, plansOf, type WorkFilters } from './work-bulk.ts';
import { planChoices } from '../tracking/plans.ts';
import { valueOf, whoOf, withClause } from './work-who.ts';
import { dayGrouping, foldDays, kindWords } from './work-day.ts';
import { dayOf } from '../day.ts';
import { roadmapMountOf } from './work-views.ts';
import { escapeHtml } from './html.ts';
import { isWorkKind, viewHref, viewsOf } from './work-head.ts';
import { OFF_THE_LIST } from './off-the-list.ts';
import type { WorkTabModel } from './work-page.ts';
import { isMounted, isView, MOUNTED, resolveDisplay, VIEW_TEXT, type Display, type ViewId } from './list/display.ts';
import type { ListSource } from './list/model.ts';
import { rowFacts } from '../tracking/row-facts.ts';
import { withFacts } from './list/row-flags.ts';
import { placeShaped, readsWork, itemGroupings, itemOptions, itemProps, itemRowOf, type ItemRow } from './work-source.ts';
import { startRows, type StartRow } from '../tracking/start-rows.ts';
import { runHref } from '../floor/words.ts';
import { namedKeys } from './work-features.ts';
import { factsOf } from '../catalog/features.ts';
import { boardViewsFor, foldColumns, MINE_QUERY, withView } from './work-board-views.ts';
import { boardSpan, foldSpan, type SpanCounts } from './work-board-span.ts';
import { DONE_WINDOW } from '../prefs/board-views.ts';

/** How many rows a page reads at most, and how many each column of a board or section of a list by state. */
const PAGE = 100;
const PER_STATE: Partial<Record<ViewId, number>> = { board: 25, list: 20 };

/** A view a link made before named with `look`: the roadmap's lanes are the board now, and Ranked is the list in its hand order. */
const LEGACY: Readonly<Record<string, ViewId>> = { list: 'list', roadmap: 'board', lanes: 'board', board: 'board', timeline: 'timeline', path: 'timeline', schedule: 'schedule', builders: 'schedule', initiatives: 'initiatives', ranked: 'list' };

/** The item query's order for each ordering the Display popover offers. */
const sortOf = (order: string): { by: Sort; desc: boolean } | undefined => (['rank', 'updated', 'created', 'age', 'key', 'forecast', 'asked'].includes(order) ? { by: order as Sort, desc: false } : undefined);

/** How deep a walk up the scope tree goes before it stops. */
const SCOPE_DEPTH = 64;

/**
 * Where a space stands among the scopes (VAN-3086): the department it opens
 * on (its owner scope, when scopes sit under it and the space serves no
 * program; a program's space opens on its own work), and the scope whose lineup
 * its Lineup shows (its owner scope when that steers, else the nearest
 * steering scope above it). And whether it is a tracker's copy.
 */
export async function scopesOf(ctx: AppContext, orgId: string, workspace: string): Promise<{ dept?: string; steer?: string; copied?: true }> {
  const r = await ctx.dbRead.query<{ dept: string | null; steer: string | null; copied: boolean }>(
    `with recursive up (id, parent, depth) as (
       select s.id, s.parent, 0 from scopes s join workspaces w on w.org_id = s.org_id and w.scope = s.id where w.org_id = $1 and w.slug = $2
       union all
       select s.id, s.parent, up.depth + 1 from scopes s join up on s.id = up.parent where s.org_id = $1 and up.depth < ${SCOPE_DEPTH}
     )
     select (select w.scope from workspaces w where w.org_id = $1 and w.slug = $2 and w.program is null and exists (select 1 from scopes s where s.org_id = $1 and s.parent = w.scope)) as dept,
            (select up.id from up join steering st on st.org_id = $1 and st.scope = up.id order by up.depth limit 1) as steer,
            exists (select 1 from workspace_mirrors m join workspaces w on w.id = m.workspace_id where w.org_id = $1 and w.slug = $2) as copied`,
    [orgId, workspace],
  );
  const row = r[0];
  return { ...(row?.dept ? { dept: row.dept } : {}), ...(row?.steer ? { steer: row.steer } : {}), ...(row?.copied ? { copied: true } : {}) };
}

/** The live stream of the document that defines the kind, told of the kind's items: an open roadmap reads again when they move. */
async function eventsOf(ctx: AppContext, kind: KindRow): Promise<string | undefined> {
  const doc = await ctx.dbRead.query<{ ws: string; slug: string }>('select w.slug as ws, d.slug from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [kind.document_id]);
  const d = doc[0];
  return d ? `/w/${encodeURIComponent(d.ws)}/${encodeURIComponent(d.slug)}/api/events?kinds=${encodeURIComponent(kind.address)}` : undefined;
}

/** Whether every blocked item is on the page and all of them come after one item alone: then the sentence says so. */
function oneRootOf(items: readonly ItemRow[], blocked: number): boolean {
  const held = items.filter((r) => r.start?.stands === 'blocked');
  const first = held[0]?.start?.after[0];
  return held.length > 0 && held.length === blocked && !!first?.key && first.key !== held[0]?.key && held.every((r) => !r.start?.day && r.start?.after.length === 1 && r.start.after[0]?.key === first.key);
}

/** Where a list reads: a space's work, or one saved query's items wherever they are. */
export type WorkAt = { readonly ws: AccessibleWorkspace; readonly saved?: undefined } | { readonly saved: SavedQuery; readonly ws?: undefined };

export async function workTabModel(ctx: AppContext, p: Principal, kinds: readonly KindRow[], q: Readonly<Record<string, string>>, reads: WorkAt): Promise<WorkTabModel> {
  const { ws, saved: sq } = reads;
  // A kind is a clause of the query (VAN-5073); a link made before with ?kind= reads as that clause.
  const typed = filtersOf(q);
  // The list reads the kinds of the spaces under this one too, so the link may name a kind this space does not keep; the read still checks access.
  const legacy = ws && q['kind'] && !valueOf(typed.query, 'kind') ? ((await kindAmong(ctx.dbRead, p.orgId, kinds, q['kind'], ws.slug)) ?? (await kindNamed(ctx.dbRead, p.orgId, q['kind'], ws.slug))) : undefined;
  const given: WorkFilters = legacy ? { query: withClause(typed.query, ['kind'], `kind: ${legacy.address}`) } : typed;
  const named = valueOf(given.query, 'kind');
  const current = named ? (ws ? await kindAmong(ctx.dbRead, p.orgId, kinds, named, ws.slug) : await kindNamed(ctx.dbRead, p.orgId, named.toUpperCase())) : undefined;
  const saved = ws ? await viewsIn(ctx, p, ws.id) : [];
  const { dept, steer, copied } = ws ? await scopesOf(ctx, p.orgId, ws.slug) : {};
  const placeFor = (kind: string | undefined): string => (ws ? placeOf(ws.slug, kind) : queryPlace(sq.slug));
  const me = (await people(ctx, [p.userId])).get(p.userId) ?? '';
  const author = ws?.role === 'author';
  const empty: WorkTabModel = { kinds, place: placeFor(undefined), sharedWords: '', all_items: 0, matched: 0, counts: {}, author, filters: given, saved, me };
  if (ws && !kinds.length && !dept && !steer) return empty;
  const def = current?.definition;

  const views = sq ? [...QUERY_VIEWS] : [...viewsOf(current)];
  // A saved query, or a list of requests, reads the work behind each row: a request that waits on it reads its stage (VAN-3211).
  const behind = !!sq || (!!def && rootOf(def) === 'request');
  const props = [...itemProps(def), ...(behind ? [WORK_PROP] : [])];
  const check = levelOf('check', def?.steps, ws ? spaceSteps(ws.settings) : undefined);
  const choices = itemOptions(current, views, props, [...itemGroupings(def, [], { check, days: { id: 'created', text: 'Day filed', groups: [] } }), ...(behind ? [workGrouping] : [])], copied);
  // A query of the work around some items opens on the flow of its waits.
  const options = sq ? queryOptions(choices, parseQuery(sq.text).clauses.some((c) => c.field === 'around') ? 'flow' : 'list') : choices;
  const asked = q['view'] ?? (q['look'] ? LEGACY[q['look']] : undefined);
  const prefs = await readPrefs(ctx.db, p.userId);
  const whole = placeFor(current?.address);
  const opens = resolveDisplay(options, { view: asked, mine: mineAt(prefs, whole), shared: ws ? sharedAt(ws.settings, whole) : undefined });
  const filters: WorkFilters = sq && q['query'] === undefined ? { query: sq.text } : given;
  // A list read by what can start is a view with a shape of its own: grouped so, each row with its next step, and its reader's choices kept at a place of its own.
  const byStart = readsByStart(filters.query);
  const place = byStart ? `${whole}@start` : whole;
  const shapes: typeof options = byStart ? { ...options, fallback: { ...options.fallback, base: { ...options.fallback.base, group: 'start', order: 'rank', props: ['next'] } } } : options;
  const mine = mineAt(prefs, place);
  const shared = ws ? sharedAt(ws.settings, place) : undefined;
  const settled = resolveDisplay(shapes, { view: asked, mine, shared });
  // A board opens on a shared view, or the whole board, and the reader's own slice when they ask (VAN-3101).
  const boardViews = ws && settled.view === 'board' ? await boardViewsFor(ctx, ws, place, current, q, prefs) : undefined;
  // A view of a tracker's board that spans projects shows other kinds beside this one.
  const span = await boardSpan(ctx, p, current, boardViews?.active);
  const display = placeShaped(withView(settled, options, boardViews?.active, mine.views?.board?.density), Boolean(mine.views?.list?.props ?? shared?.views?.list?.props), options.props);
  // A space's list reads its top items, each with its parts; grouped by a place, hierarchy is the grouping (VAN-3211), so it reads the work, and an epic is a group, never a row.
  const baseOf = (work: boolean): string => `${dept ? `scope: ${dept}` : `workspace: ${ws?.slug}`} ${work ? '(epic: * or epic: none)' : 'parent: none'}`;
  const spaceBase = baseOf(readsWork(display.group));
  const base = current || !ws ? '' : spaceBase;
  // What the facets count, and what a query that will not compile falls back to: the space's work, or the saved query itself.
  const pool = sq ? sq.text : base;
  const everyone = resolveDisplay(shapes, { shared });
  const groupText = (d: Display): string => options.groups.find((g) => g.id === d.group)?.text.toLowerCase() ?? d.group;
  const sharedWords = `${VIEW_TEXT[everyone.view]}${everyone.view === 'board' || everyone.view === 'list' ? `, by ${groupText(everyone)}` : ''}`;
  const remember = isView(asked) && options.views.includes(asked) && asked !== (mine.view ?? everyone.view) ? asked : undefined;

  // Across kinds, the list reads only a space's work (VAN-3116, VAN-3201).
  const notWork: FindQuery = { not: [{ bases: [...OFF_THE_LIST] }] };
  // A saved query reads what it names, off the list or on it.
  const within: FindQuery = span ? span.find : current ? { kinds: [current.address] } : sq ? {} : notWork;
  // A list by the day filed reads newest first, so every day it shows is whole and its sentence counts all of it.
  const byDay = display.view === 'list' && display.group === 'created';
  const sort = byDay ? { by: 'created' as Sort, desc: false } : sortOf(display.order);
  let error: string | undefined = span?.problem;
  // What the open view and the reader narrow the list to; a span's parts hold the view's own query already, and its kinds stand in place of the bar's.
  const mineOnly = boardViews?.mine ? MINE_QUERY : undefined;
  const listText = span ? allOf(mineOnly, withClause(filters.query, ['kind'])) : allOf(base, boardViews?.active?.query, mineOnly, filters.query);
  const read = async (extra: FindQuery, limit: number, more?: string): Promise<{ rows: readonly Row[]; total: number; counts?: Readonly<Record<string, number>> }> => {
    const q2: FindQuery = { ...within, ...extra, ...(sort ? { sort } : {}) };
    const text = allOf(listText, more);
    if (!text) return find(ctx, p, { ...q2, publicly: true, limit });
    return runQuery(ctx, p, text, { within: q2, publicly: true, limit }).catch(async (err: unknown) => {
      error = (err as Error).message;
      // A view is never shown wider than its own query, whatever clause would not run.
      const safe = !span && boardViews?.active?.query ? allOf(base, boardViews.active.query) : pool;
      return safe ? runQuery(ctx, p, safe, { within: q2, publicly: true, limit }).catch(() => ({ rows: [], total: 0 })) : find(ctx, p, { ...q2, publicly: true, limit });
    });
  };
  // How many of the space's items each value of a field holds, before the query narrows them: every field from one read.
  const stated = current ? 'state' : 'class';
  const fields: NonNullable<FindQuery['countBy']>[] = [stated, ...(current ? [] : ['kind' as const]), 'asker', 'type', 'plan', 'epic', 'owner'];
  const ofKind: FindQuery = span ? { kinds: [current!.address] } : within;
  const facets = (pool ? await runQuery(ctx, p, pool, { within: { ...ofKind, countsBy: fields }, publicly: true }).catch(() => undefined) : await find(ctx, p, { ...ofKind, countsBy: fields, publicly: true }))?.facets ?? {};
  const countOf = (by: NonNullable<FindQuery['countBy']>): Readonly<Record<string, number>> => facets[by]?.counts ?? {};
  const [counts, kindCounts, askerCounts, typeCounts, planCounts, epicCounts, ownerCounts] = [countOf(stated), countOf('kind'), countOf('asker'), countOf('type'), countOf('plan'), countOf('epic'), countOf('owner')];
  // The places every piece of work stands in (VAN-3211), each plan and epic by its title.
  const placed = Object.fromEntries([...(await titlesOf(ctx.dbRead, p.orgId, [...Object.keys(planCounts), ...Object.keys(epicCounts)].filter((k) => k !== 'none')))].map(([k, n]) => [k, n.title]));
  const allItems = Object.values(counts).reduce((s, x) => s + x, 0);
  const narrowed = Boolean(filters.query && filters.query !== `kind: ${current?.address}` && filters.query !== sq?.text);
  // Every view opens with the shape of what it holds, by state: the whole list as much as a narrowed one.
  // When the list reads just what the facets count, its tally is theirs.
  const tallied = !span && listText === pool && facets[stated] && !sq ? { total: facets[stated].total, counts: facets[stated].counts } : await read({ countBy: span ? 'class' : stated }, 1);
  const matched = tallied.total;
  // How many each view the hub keeps holds, across the space's work: counted by class, so no row is read or ordered.
  const viewCounts: Record<string, number> = {};
  const counted = ws ? [...BUILT_VIEWS.map((b) => [b.id, b.counts ?? b.query, baseOf(readsByStart(b.query) || readsWork(display.group))] as const), ['today', 'created: today', spaceBase] as const] : [];
  await Promise.all(counted.map(async ([id, query, from]) => (viewCounts[id] = (await runQuery(ctx, p, allOf(from, query), { within: { ...notWork, countBy: 'class' }, limit: 1 }).catch(() => ({ total: 0 }))).total)));

  // The rows the display draws.
  // A board's done columns hold what its view's done query says, this week's finished work by default (VAN-3060).
  const doneQuery = boardViews?.active?.done ?? DONE_WINDOW;
  const byState = current && display.group === 'state' && PER_STATE[display.view] !== undefined;
  let rows: Row[] = [];
  const stateCounts: Record<string, number> = {};
  const spanCounts: Record<string, SpanCounts[string]> = {};
  // A list by what can start reads each group by itself, so every group shows its first rows and counts all it holds.
  const byStand = display.view === 'list' && display.group === 'start';
  let startCounts: Readonly<Record<string, number>> | undefined;
  let earlier: string | undefined;
  if (isMounted(display.view)) rows = [];
  else if (byState && span) {
    const each = await Promise.all(span.columns.map(async (c) => {
      const got = await read(c.find, PER_STATE.board!);
      // A limit counts every card of the column, whatever the reader narrows it to.
      const all = c.limit !== undefined && listText ? (await find(ctx, p, { ...c.find, limit: 1 })).total : got.total;
      spanCounts[c.id] = { shown: got.total, all };
      return got.rows;
    }));
    rows = each.flat();
  } else if (byState && current) {
    const each = await Promise.all(current.definition.states.map(async (s) => {
      const recent = display.view === 'board' && s.class === 'done';
      const got = await read({ state: s.id }, PER_STATE[display.view]!, recent ? doneQuery : undefined);
      stateCounts[s.id] = got.total;
      return got.rows;
    }));
    rows = each.flat();
  } else if (byStand) {
    const grouped = await read({ groupsOf: { by: 'readiness', each: PER_STATE.list! } }, PER_STATE.list!);
    startCounts = grouped.counts ?? {};
    rows = [...grouped.rows];
  } else {
    const got = await read({}, PAGE);
    rows = [...got.rows];
    // A page by the day filed ends on a whole day: the last, cut short by the page, waits for Show earlier.
    const last = rows[rows.length - 1]?.created;
    if (byDay && last && got.total > rows.length && rows.some((r) => r.created !== last)) {
      rows = rows.filter((r) => r.created !== last);
      earlier = rows[rows.length - 1]!.created;
    }
  }
  const keys = rows.map((r) => r.key);
  const [cols, forecasts, work, stands, rowFlags] = await Promise.all([columnsFor(ctx, p, keys, ['parent', 'epic', 'plan', 'parts', 'waits-on', 'moved', ...(display.props.includes('asked') ? (['asked'] as const) : [])]), forecastsFor(ctx, p, keys), behind ? workBehind(ctx, p, keys) : new Map(), display.group === 'start' || display.props.includes('next') ? startRows(ctx, p, keys) : new Map<string, StartRow>(), rowFacts(ctx, p, keys)]);
  // The runs at work on these items, read as the Floor reads them, for each row's step and spend.
  const working = new Map<string, NonNullable<ItemRow['working']>>();
  if (rows.some((r) => r.run)) {
    for (const r of await floorRuns(ctx, p, ws ? { workspace: ws.id } : {})) {
      if (r.state !== 'working' || !r.claimed || !r.item || working.has(r.item.key)) continue;
      const step = r.last?.what.split('\n')[0]?.slice(0, 120);
      working.set(r.item.key, { ms: Math.max(0, Date.now() - Date.parse(r.started)), href: runHref(r.id), ...(step ? { step } : {}), ...(r.spend ? { spend: money(r.spend.amount, r.spend.currency) } : {}) });
    }
  }
  // Each epic and each plan the rows sit in, with its title, for the groups of the Epic and Plan groupings; a top item with parts on the page is an epic too.
  const sitsIn = [...new Set([...cols.values()].flatMap((c) => [c['epic'], c['plan']]).filter((k): k is string => !!k && k !== 'none'))];
  const titles = new Map([...(await titlesOf(ctx.dbRead, p.orgId, sitsIn))].map(([k, n]) => [k, n.title] as const));
  for (const r of rows) if (!titles.has(r.key)) titles.set(r.key, r.title);
  const items: ItemRow[] = rows.map((r) => {
    const f = forecasts.get(r.key);
    const run = working.get(r.key);
    const w = work.get(r.key);
    const st = stands.get(r.key);
    return { ...r, columns: { ...cols.get(r.key) }, ...(f ? { forecast: f } : {}), ...(run ? { working: run } : {}), ...(w ? { work: w } : {}), ...(st ? { start: st } : {}) };
  });

  // Where each row sits in the product, by name, read live from the catalog where any row names a feature or a domain (VAN-3211).
  const sited = namedKeys(items);
  const facts = await factsOf(ctx, p, sited.features, sited.domains);

  // A department's list reads the spaces under it, so its Kind facet names their kinds too.
  const others = (await Promise.all(Object.keys(kindCounts).filter((a) => !kinds.some((k) => k.address === a)).map((a) => kindNamed(ctx.dbRead, p.orgId, a)))).filter((k): k is KindRow => k !== undefined);
  const every = [...new Map([...kinds, ...others, ...(span?.kinds ?? [])].map((k) => [k.address, k])).values()];
  const listed = sq ? every : every.filter((k) => isWorkKind(k.definition));
  const at = (query: string | undefined, view?: ViewId): string => (ws ? viewHref(ws, undefined, view ?? display.view, { query }) : queryHref(sq.slug, view ?? display.view, query === sq.text ? undefined : (query ?? '')));
  const who = await whoOf(ctx, p, current ? [current.address] : listed.map((k) => k.address));
  const today = dayOf();
  // A filer's name, in a day's sentence or on a row, narrows the list to what they filed.
  const askerHref = (asker: string): string => at(withClause(filters.query, ['asker'], `asker: ${asker === me ? 'me' : asker}`));
  const dayGroups = dayGrouping(items.map((r) => ({ created: r.created, asker: r.asker, kind: kindWords(r.kindName, jobOf(every.find((k) => k.address === r.kind)?.definition ?? {})), agent: r.agentShown && agentShort(r.agentShown) })), today, me, askerHref, Boolean(valueOf(filters.query, 'asker')));
  // A day past DAY_ROWS folds to a link to the whole day, unless the query already asks for one day.
  const oneDay = /^(today|yesterday|\d{4}-\d{2}-\d{2})$/.test(valueOf(filters.query, 'created') ?? '');
  const days = sq ? withWorkSay(dayGroups, items) : dayGroups;
  const folded = byDay && !oneDay ? foldDays(items, days, (day) => at(withClause(filters.query, ['created'], `created: ${day}`))) : { rows: items, grouping: days };
  const weekNote = doneQuery === DONE_WINDOW ? 'Finished this week' : `Holds ${doneQuery}`;
  const groupings = itemGroupings(def, folded.rows, {
    ...(byState ? { stateCounts } : {}),
    ...(current ? { stateTotals: counts } : {}),
    ...(current ? { stateMore: (s: string) => at(withClause(filters.query, ['state', 'class'], `state: ${s}`), 'list') } : {}),
    ...(byState && display.view === 'board' ? { weekNote } : {}),
    days: folded.grouping,
    ...(startCounts ? { startCounts, startMore: (s: string) => at(withClause(filters.query, ['start'], `start: ${s}`), 'list') } : {}),
    titles,
    check,
    facts,
  }).concat(behind ? [workGrouping] : []);
  const events = current ? await eventsOf(ctx, current) : undefined;
  const mountQuery = current ? (filters.query && !error ? { query: filters.query } : {}) : { query: error ? pool : allOf(base, filters.query) };
  const mounted = { address: current?.address ?? '', name: current ? current.name : ws ? `${ws.name} work` : sq.name };
  const mount = Object.fromEntries(MOUNTED.filter((v) => options.views.includes(v)).map((v) => [v, { ...roadmapMountOf(mounted, v, mountQuery, events, author, ws ? { space: ws.slug } : {}), view: true as const }]));
  const ranked = Boolean(current) && display.order === 'rank' && !byDay && !/\bsort:/.test(filters.query ?? '');
  const drawn: ListSource = {
    label: current ? `Views of ${current.address}` : sq ? `Views of ${sq.name}` : 'Views of the work',
    rows: folded.rows.map((r) => {
      const row = withFacts(itemRowOf(span ? every.find((k) => k.address === r.kind)?.definition : def, r, every, today, facts), rowFlags.get(r.key));
      const by = row.cells['asker'];
      return by?.kind === 'person' ? { ...row, cells: { ...row.cells, asker: { ...by, href: askerHref(by.who), ...(by.who === me ? { you: true as const } : {}) } } } : row;
    }),
    total: matched,
    props,
    groupings,
    options,
    author,
    // Across kinds the list picks too: its acts are the ones every kind shares (work-bulk.ts).
    pick: author && (Boolean(current) || display.view === 'list'),
    fixed: [...(current || valueOf(filters.query, 'kind') ? ['kind'] : []), ...(valueOf(filters.query, 'asker') ? ['asker'] : [])],
    ...(author && current ? { add: { kind: current.address, start: current.definition.states[0]?.id ?? '' } } : {}),
    ranked,
    mount,
    empty: { html: sq && !narrowed ? 'No item you may see matches it.' : allItems ? (narrowed ? 'Nothing matches. Take a filter out of the bar.' : 'No item here yet.') : current ? `<b>${escapeHtml(current.address)} has no items yet.</b> Agents make one with <code>vantage_write</code> to <code>${escapeHtml(current.address)}</code>.` : 'No work here yet.' },
    ...(byState || byStand ? {} : earlier ? { more: 'Show earlier days', moreHref: at(withClause(filters.query, ['created'], `created: <${earlier}`)) } : matched > items.length ? { more: `${matched - items.length} more. Narrow the list with the bar.` } : {}),
  };
  const source = span && byState ? foldSpan(drawn, span, spanCounts, weekNote) : current && display.view === 'board' ? foldColumns(drawn, current, boardViews?.active, counts) : drawn;
  // Hand to agents shows only where a delegation covers the kind, and names the agent that starts (VAN-5043): for each kind the rows hold.
  const held = span ? span.kinds : current ? [current] : listed.filter((k) => items.some((r) => r.kind === k.address));
  const starters = author ? await startersOf(ctx.dbRead, p.orgId, held) : new Map<string, string>();
  const names = starters.size ? await agentLabels(ctx.dbRead, [...new Set(starters.values())]) : new Map<string, string>();
  const starts = Object.fromEntries(held.flatMap((k) => (starters.has(k.id) ? [[k.address, { agent: starters.get(k.id)!, name: names.get(starters.get(k.id)!) ?? 'an agent' }]] : [])));
  const plans = author && ws ? await planChoices(ctx, p, { workspaceId: ws.id }) : [];
  const answered = new Set([...facts.domains.keys(), ...[...facts.features.values()].flatMap((f) => (f.domain ? [f.domain.key] : []))]);
  return {
    ...(facts.features.size || answered.size ? { sited: { domains: answered.size, features: facts.features.size } } : {}),
    kinds: listed,
    ...(current ? { current } : { all: { query: base, ...(dept ? { dept } : {}), ...(steer ? { steer } : {}) } }),
    source,
    display,
    ...(boardViews ? { boardViews } : {}),
    ...(span ? { across: span.kinds } : {}),
    place,
    sharedWords,
    ...(author && ws && !byStart ? { sharedApi: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}/displays/${encodeURIComponent(current ? kindSlug(current) : 'all')}` } : {}),
    ...(remember ? { remember } : {}),
    all_items: allItems,
    matched,
    ...(tallied.counts ? { tally: tallied.counts } : {}),
    ...(startCounts ? { stands: { counts: startCounts, oneRoot: oneRootOf(items, startCounts['blocked'] ?? 0) } } : {}),
    counts,
    facetCounts: { kinds: kindCounts, askers: askerCounts, states: counts, types: typeCounts, plans: planCounts, epics: epicCounts, owners: ownerCounts, titles: placed },
    who,
    me,
    author,
    starts,
    ...(plans.length ? { plans } : {}),
    ...(author && ws ? { newPlan: plansOf(ws.slug) } : {}),
    filters,
    saved,
    viewCounts,
    ...(error ? { error } : {}),
  };
}
