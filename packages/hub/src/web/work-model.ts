/**
 * The Work tab's model (VAN-5017): settles the reader's display for the
 * place (the address, then theirs, then the space's default, then the
 * kind's own), reads the rows that display needs through the tracking
 * verbs, so a person sees what an agent or a module would, and hands the
 * list engine its source. A board by state reads each state as its own
 * column, its done columns what its view's done query holds, this week's
 * finished work by default (VAN-3060); a tree reads each
 * top row's parts; Schedule, Ranked, and Timeline are the roadmap surface,
 * mounted, and read nothing here (VAN-3168). A board's
 * columns are the lifecycle, and a shared view of it narrows and shapes it
 * for everyone alike (VAN-3101). Focus reads what waits on the reader, what
 * moves, and what is up, a few rows each, and counts the rest (work-focus.ts).
 */
import { startersOf } from '../tracking/standing.ts';
import { agentLabels } from '../auth/agents.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { kindAmong, kindSlug, type KindRow } from '../tracking/kinds.ts';
import { levelOf, spaceSteps } from '../tracking/steps.ts';
import type { FindQuery } from '../tracking/where.ts';
import type { RoadmapLook } from '@vantage/model';
import { find, type Row } from '../tracking/read.ts';
import { allOf, parseQuery } from '../tracking/query.ts';
import { columnsFor, forecastsFor, runQuery } from '../tracking/query-read.ts';
import { DUE_FILTERS, type DueFilter } from '../tracking/due.ts';
import { factNamed, factsOf } from '../tracking/facts.ts';
import { viewsIn } from '../tracking/saved-query.ts';
import { BUILT_VIEWS } from './work-saved.ts';
import type { Sort } from '../tracking/query.ts';
import { readPrefs } from '../prefs/repo.ts';
import { mineAt, placeOf, sharedAt } from '../prefs/display.ts';
import { floorRuns } from '../floor/read.ts';
import { money } from '../floor/words.ts';
import { whoOf } from './work-who.ts';
import { filtersOf } from './work-bulk.ts';
import { roadmapMountOf } from './work-views.ts';
import { escapeHtml } from './html.ts';
import { focusOf, type Focus } from './work-focus.ts';
import { viewHref, viewsOf } from './work-head.ts';
import type { WorkTabModel } from './work-page.ts';
import { isMounted, isView, MOUNTED, resolveDisplay, VIEW_TEXT, type Display, type ViewId } from './list/display.ts';
import type { ListSource } from './list/model.ts';
import { itemGroupings, itemOptions, itemProps, itemRowOf, type ItemRow } from './work-source.ts';
import { boardViewsFor, foldColumns, MINE_QUERY, withView } from './work-board-views.ts';
import { DONE_WINDOW } from '../prefs/board-views.ts';

/** How many rows a page reads at most, and how many each column of a board or section of a list by state. */
const PAGE = 100;
const PER_STATE: Partial<Record<ViewId, number>> = { board: 25, list: 20 };
/** How many top rows of a tree have their parts read, and how many parts each. */
const TREE_PARENTS = 30;
const TREE_PARTS = 40;

/** A view a link made before named with `look`: the roadmap's lanes are the board now. */
const LEGACY: Readonly<Record<string, ViewId>> = { list: 'list', roadmap: 'board', lanes: 'board', board: 'board', timeline: 'timeline', path: 'timeline', schedule: 'schedule', builders: 'schedule', initiatives: 'initiatives', ranked: 'ranked' };

/** The item query's order for each ordering the Display popover offers. */
const sortOf = (order: string): { by: Sort; desc: boolean } | undefined => (['rank', 'updated', 'created', 'age', 'key', 'forecast'].includes(order) ? { by: order as Sort, desc: false } : undefined);

/** How deep a walk up the scope tree goes before it stops. */
const SCOPE_DEPTH = 64;

/**
 * Where a space stands among the scopes (VAN-3086): the department it opens
 * on (its owner scope, when scopes sit under it and the space serves no
 * program; a program's space opens on its own work), and the scope whose lineup
 * its Lineup look shows (its owner scope when that steers, else the nearest
 * steering scope above it).
 */
async function scopesOf(ctx: AppContext, orgId: string, workspace: string): Promise<{ dept?: string; steer?: string }> {
  const r = await ctx.dbRead.query<{ dept: string | null; steer: string | null }>(
    `with recursive up (id, parent, depth) as (
       select s.id, s.parent, 0 from scopes s join workspaces w on w.org_id = s.org_id and w.scope = s.id where w.org_id = $1 and w.slug = $2
       union all
       select s.id, s.parent, up.depth + 1 from scopes s join up on s.id = up.parent where s.org_id = $1 and up.depth < ${SCOPE_DEPTH}
     )
     select (select w.scope from workspaces w where w.org_id = $1 and w.slug = $2 and w.program is null and exists (select 1 from scopes s where s.org_id = $1 and s.parent = w.scope)) as dept,
            (select up.id from up join steering st on st.org_id = $1 and st.scope = up.id order by up.depth limit 1) as steer`,
    [orgId, workspace],
  );
  const row = r[0];
  return { ...(row?.dept ? { dept: row.dept } : {}), ...(row?.steer ? { steer: row.steer } : {}) };
}

/** Whether a person's query names the scope itself: then a lineup follows theirs. */
function namesScope(query: string | undefined): boolean {
  if (!query) return false;
  try {
    return parseQuery(query).clauses.some((c) => c.field === 'scope' && !c.not);
  } catch {
    return false;
  }
}

/** The live stream of the document that defines the kind, told of the kind's items: an open roadmap reads again when they move. */
async function eventsOf(ctx: AppContext, kind: KindRow): Promise<string | undefined> {
  const doc = await ctx.dbRead.query<{ ws: string; slug: string }>('select w.slug as ws, d.slug from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [kind.document_id]);
  const d = doc[0];
  return d ? `/w/${encodeURIComponent(d.ws)}/${encodeURIComponent(d.slug)}/api/events?kinds=${encodeURIComponent(kind.address)}` : undefined;
}

export async function workTabModel(ctx: AppContext, p: Principal, kinds: readonly KindRow[], q: Readonly<Record<string, string>>, ws: AccessibleWorkspace): Promise<WorkTabModel> {
  const filters = filtersOf(q);
  const saved = await viewsIn(ctx, p, ws.id);
  const { dept, steer } = await scopesOf(ctx, p.orgId, ws.slug);
  const empty: WorkTabModel = { kinds, place: placeOf(ws.slug, undefined), sharedWords: '', all_items: 0, matched: 0, factCounts: {}, counts: {}, author: ws.role === 'author', filters, saved };
  if (!kinds.length && !dept && !steer) return empty;
  const current = q['kind'] ? ((await kindAmong(ctx.dbRead, p.orgId, kinds, q['kind'], ws.slug)) ?? kinds[0]) : undefined;
  const def = current?.definition;
  const place = placeOf(ws.slug, current?.address);
  const author = ws.role === 'author';
  // The Lineup look: every open item under the steering scope in the order it steers them, its drag writing the lineup.
  // A query that names a scope keeps its own; with no steering at or above the space, the look says so and reads nothing.
  const lineupLook = !current && (dept !== undefined || steer !== undefined) && q['look'] === 'lineup';
  const lineup = lineupLook && steer !== undefined;
  const lineupBase = namesScope(filters.query) ? 'state: open sort: lineup' : `scope: ${steer} state: open sort: lineup`;
  const base = current ? '' : lineup ? lineupBase : lineupLook ? `scope: ${dept} state: open` : dept ? `scope: ${dept} parent: none` : `workspace: ${ws.slug} parent: none`;

  const views = [...viewsOf(current)];
  const props = itemProps(def);
  const check = levelOf('check', def?.steps, spaceSteps(ws.settings));
  const options = itemOptions(current, views, props, itemGroupings(def, [], { check }));
  // A link made before Backlog became Ranked (VAN-3168) opens Ranked.
  const asked = (q['view'] === 'backlog' ? 'ranked' : q['view']) ?? (q['look'] ? LEGACY[q['look']] : undefined);
  const prefs = await readPrefs(ctx.db, p.userId);
  const mine = mineAt(prefs, place);
  const shared = sharedAt(ws.settings, place);
  const settled = resolveDisplay(options, { view: asked, mine, shared });
  // A board opens on a shared view, or the whole board, and the reader's own slice when they ask (VAN-3101).
  const boardViews = settled.view === 'board' && !lineup ? await boardViewsFor(ctx, ws, place, current, q, prefs) : undefined;
  const display = withView(settled, options, boardViews?.active, mine.views?.board?.density);
  const everyone = resolveDisplay(options, { shared });
  const groupText = (d: Display): string => options.groups.find((g) => g.id === d.group)?.text.toLowerCase() ?? d.group;
  const sharedWords = `${VIEW_TEXT[everyone.view]}${everyone.view === 'board' || everyone.view === 'list' ? `, by ${groupText(everyone)}` : ''}`;
  const remember = isView(asked) && options.views.includes(asked) && asked !== (mine.view ?? everyone.view) ? asked : undefined;

  // The narrowing in force: a kind's state, due date, and fact chips, then the query (VAN-3042).
  const state = def?.states.some((s) => s.id === q['state']) ? q['state'] : undefined;
  const due = def && (DUE_FILTERS as readonly string[]).includes(q['due'] ?? '') ? (q['due'] as DueFilter) : undefined;
  const facts = def ? factsOf(def) : [];
  const named = q['fact'] ? factNamed(q['fact']) : undefined;
  const fact = named && facts.includes(named) ? named : undefined;
  const within: FindQuery = current ? { kinds: [current.address], ...(state ? { state } : {}), ...(due ? { due } : {}), ...(fact ? { fact } : {}) } : {};
  const sort = sortOf(display.order);
  let error: string | undefined;
  const read = async (extra: FindQuery, limit: number, more?: string): Promise<{ rows: readonly Row[]; total: number }> => {
    const q2: FindQuery = { ...within, ...extra, ...(sort && !lineup ? { sort } : {}) };
    const text = allOf(base, boardViews?.active?.query, boardViews?.mine ? MINE_QUERY : undefined, filters.query, more);
    if (!text) return find(ctx, p, { ...q2, limit });
    return runQuery(ctx, p, text, { within: q2, limit }).catch(async (err: unknown) => {
      error = (err as Error).message;
      return base ? runQuery(ctx, p, base, { within: q2, limit }).catch(() => ({ rows: [], total: 0 })) : find(ctx, p, { ...q2, limit });
    });
  };

  const counts = current ? ((await find(ctx, p, { kinds: [current.address], countBy: 'state' })).counts ?? {}) : {};
  const allItems = current ? Object.values(counts).reduce((s, x) => s + x, 0) : (await runQuery(ctx, p, base, { limit: 1 }).catch(() => ({ total: 0 }))).total;
  const factCounts = current ? Object.fromEntries(await Promise.all(facts.map(async (f) => [f, (await find(ctx, p, { kinds: [current.address], fact: f, limit: 1 })).total] as const))) : {};
  const dueCounts = current ? { overdue: (await find(ctx, p, { kinds: [current.address], due: 'overdue', limit: 1 })).total, soon: (await find(ctx, p, { kinds: [current.address], due: 'soon', limit: 1 })).total } : undefined;
  const matched = (await read({}, 1)).total;
  // How many each view the hub keeps holds, in the kind or the space, before the filter in force.
  const kindWithin: FindQuery = current ? { kinds: [current.address] } : {};
  const viewCounts: Record<string, number> = { all: allItems };
  for (const b of BUILT_VIEWS) if (b.count && b.query) viewCounts[b.id] = (await runQuery(ctx, p, allOf(base, b.query), { within: kindWithin, limit: 1 }).catch(() => ({ total: 0 }))).total;

  // The rows the display draws.
  // A board's done columns hold what its view's done query says, this week's finished work by default (VAN-3060).
  const doneQuery = boardViews?.active?.done ?? DONE_WINDOW;
  const byState = current && display.group === 'state' && PER_STATE[display.view] !== undefined;
  let rows: Row[] = [];
  const parts = new Map<string, string>();
  const stateCounts: Record<string, number> = {};
  let focus: Focus | undefined;
  if (lineupLook || isMounted(display.view)) rows = [];
  else if (display.view === 'focus') ({ focus, rows } = await focusOf(ctx, p, ws, current, kinds, read));
  else if (byState && current) {
    const each = await Promise.all(current.definition.states.map(async (s) => {
      const recent = display.view === 'board' && s.class === 'done';
      const got = await read({ state: s.id }, PER_STATE[display.view]!, recent ? doneQuery : undefined);
      stateCounts[s.id] = got.total;
      return got.rows;
    }));
    rows = each.flat();
  } else rows = [...(await read({}, PAGE)).rows];
  if (display.view === 'tree') {
    const cols = await columnsFor(ctx, p, rows.map((r) => r.key), ['parts']);
    const withParts = rows.filter((r) => (cols.get(r.key)?.['parts'] ?? 'none') !== 'none').slice(0, TREE_PARENTS);
    const below = await Promise.all(withParts.map(async (r) => ({ parent: r.key, rows: (await find(ctx, p, { parent: r.key, limit: TREE_PARTS })).rows })));
    const have = new Set(rows.map((r) => r.key));
    for (const b of below) for (const c of b.rows) if (!have.has(c.key)) { have.add(c.key); rows.push(c); parts.set(c.key, b.parent); }
  }
  const keys = rows.map((r) => r.key);
  const [cols, forecasts] = await Promise.all([columnsFor(ctx, p, keys, ['parent', 'parts', 'waits-on', 'moved']), forecastsFor(ctx, p, keys)]);
  // The runs at work on these items, read as the Floor reads them, for each row's step and spend.
  const working = new Map<string, NonNullable<ItemRow['working']>>();
  if (rows.some((r) => r.run)) {
    for (const r of await floorRuns(ctx, p, { workspace: ws.id })) {
      if (r.state !== 'working' || !r.claimed || !r.item || working.has(r.item.key)) continue;
      const step = r.last?.what.split('\n')[0]?.slice(0, 120);
      working.set(r.item.key, { ms: Math.max(0, Date.now() - Date.parse(r.started)), ...(step ? { step } : {}), ...(r.spend ? { spend: money(r.spend.amount, r.spend.currency) } : {}) });
    }
  }
  const items: ItemRow[] = rows.map((r) => {
    const c = { ...cols.get(r.key) };
    if (parts.has(r.key)) c['parent'] = parts.get(r.key)!;
    const f = forecasts.get(r.key);
    const run = working.get(r.key);
    return { ...r, columns: c, ...(f ? { forecast: f } : {}), ...(run ? { working: run } : {}) };
  });

  const keep = { query: filters.query, due, fact };
  const who = await whoOf(ctx, p, current ? [current.address] : kinds.map((k) => k.address));
  const groupings = itemGroupings(def, items, {
    ...(byState ? { stateCounts } : {}),
    ...(current ? { stateTotals: counts } : {}),
    ...(current ? { stateMore: (s: string) => viewHref(ws, current.address, 'list', { ...keep, state: s }) } : {}),
    ...(byState && display.view === 'board' ? { weekNote: doneQuery === DONE_WINDOW ? 'Finished this week' : `Holds ${doneQuery}` } : {}),
    check,
  });
  const events = current ? await eventsOf(ctx, current) : undefined;
  const mountQuery = current ? { ...(state ? { state } : {}), ...(due ? { due } : {}), ...(fact ? { fact } : {}), ...(filters.query && !error ? { query: filters.query } : {}) } : { query: error ? base : allOf(base, filters.query) };
  const mounted = { address: current?.address ?? '', name: current ? current.name : `${ws.name} work` };
  const mount = Object.fromEntries(MOUNTED.filter((v) => options.views.includes(v)).map((v) => [v, { ...roadmapMountOf(mounted, v, mountQuery, events, author, { space: ws.slug }), view: true as const }]));
  const ranked = Boolean(current) && display.order === 'rank' && !/\bsort:/.test(filters.query ?? '');
  const drawn: ListSource = {
    label: current ? `Views of ${current.address}` : 'Views of the work',
    rows: items.map((r) => itemRowOf(def, r, kinds)),
    total: matched,
    props,
    groupings,
    options,
    author,
    pick: author && Boolean(current),
    ...(author && current ? { add: { kind: current.address, start: current.definition.states[0]?.id ?? '' } } : {}),
    ranked,
    mount,
    empty: { html: allItems ? (filters.query || state || due || fact ? 'No item you may see matches the filter.' : 'No item here yet.') : current ? `<b>${escapeHtml(current.address)} has no items yet.</b> Agents make one with <code>vantage_write</code> to <code>${escapeHtml(current.address)}</code>.` : 'No work here yet.' },
    ...(byState || focus ? {} : { more: `${Math.max(0, matched - items.length)} more; narrow it with the filter.` }),
    ...(focus ? { focus } : {}),
  };
  const source = current && display.view === 'board' ? foldColumns(drawn, current, boardViews?.active, counts) : drawn;
  // Hand to agents shows only where a delegation covers the kind, and names the agent that starts (VAN-5043).
  const starter = author && current ? (await startersOf(ctx.dbRead, p.orgId, [current])).get(current.id) : undefined;
  const starts = starter ? { agent: starter, name: (await agentLabels(ctx.dbRead, [starter])).get(starter) ?? 'an agent' } : undefined;
  const lineupMount = lineup ? roadmapMountOf({ address: '', name: 'Lineup' }, 'lanes', { query: error ? base : allOf(base, filters.query) }, undefined, author) : undefined;
  return {
    kinds,
    ...(current ? { current } : { all: { query: base, ...(dept ? { dept } : {}), ...(steer ? { steer } : {}), ...(lineupLook ? { lineup: true as const } : {}) } }),
    source,
    display,
    ...(boardViews ? { boardViews } : {}),
    place,
    sharedWords,
    ...(author ? { sharedApi: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}/displays/${encodeURIComponent(current ? kindSlug(current) : 'all')}` } : {}),
    ...(remember ? { remember } : {}),
    ...(lineupMount ? { lineupMount } : {}),
    all_items: allItems,
    matched,
    state,
    due,
    ...(dueCounts ? { dueCounts } : {}),
    fact,
    factCounts,
    counts,
    who,
    author,
    ...(starts ? { starts } : {}),
    filters,
    saved,
    viewCounts,
    ...(error ? { error } : {}),
  };
}
