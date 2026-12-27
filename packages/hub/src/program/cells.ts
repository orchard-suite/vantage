/**
 * What the program read keeps for each scope read and space (VAN-3123,
 * points 2, 3, and 7, and its Design on facts that span many items): each
 * paged part's count and first rows, the roadmap's counts and open rows,
 * the pulse, the closing lags, and the agents' load, worked out for one
 * space at a time as the space's own members read it. A reader takes the
 * rows of only the spaces they may open and merges them, so a page reads
 * what was kept and never counts.
 *
 * A change marks the spaces it touched (the item facts mark the space an
 * item was in, is in, and sits under; a change to the scope tree or a
 * space's place marks every space of its organization). The read model
 * works the marked spaces out in the feed's order, behind the item facts;
 * the cells pass works out what a change off the feed marked, and every
 * space again when the day turns, since a part may read the day.
 *
 * Each part reads its rows by the one spec the live read sends
 * (parts.ts), and a page's first rows of each space merge by the key its
 * order makes (scope-set.ts), so the kept answer is the live one.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { openToNamed } from '../in-service.ts';
import { visibleWhere } from '../tracking/access.ts';
import { reached, keptSql, positionOf, type Model } from '../models/model.ts';
import { ownWrite } from '../desk/held.ts';
import { scopeRows } from '../scopes/repo.ts';
import { FACTS_MODEL } from '../tracking/item-facts.ts';
import { CLOSING_DAYS, FILED_DAYS, PULSE_DAYS } from '../tracking/item-parts.ts';
import { LINES_UP } from '../tracking/kinds.ts';
import { RISKS, REQUESTS, type RequestRow, type RiskRow } from '../tracking/risk.ts';
import { cellRead, compareKeys, keySql, orderSql, ownLabel, pagesIn, scopeSetOf, type PartSpec, type ScopeSet, type SetPage, type SetRead } from '../tracking/scope-set.ts';
import { INSIGHTS, type InsightRow } from '../insights/insight.ts';
import { LINEUP_KINDS, workLineups } from './lineups.ts';
import { LEAD_DAYS } from '../web/room-words.ts';
import { AGING, ASKS, BASIC, line, OPEN, ORPHANS, OVERDUE, OVERRUNS, PROPOSALS, ROADMAP_ORDER, ROOT, STRAY, UNPROVEN, WAITS, WORK } from './parts.ts';
import type { ClosingLag, ProgramFacts, RoadmapHorizon } from './facts.ts';
import { horizonSql } from '../tracking/item-facts.ts';

export const CELLS_MODEL = 'program-cells';
/** The shape of the kept rows; a change works every space out again. */
const CELLS_VERSION = 2;
/** The most rows a part keeps for one space, the most a page shows. */
export const CELL_ROWS = 20;
/** Marks the cells pass reads at once. */
const MARKS = 5_000;

/** Each paged part a cell keeps, by its name in the program read. */
const PAGES = { stray: STRAY, waits: WAITS, overdue: OVERDUE, aging: AGING, overruns: OVERRUNS, orphan: ORPHANS, unproven: UNPROVEN, asks: ASKS, proposals: PROPOSALS, risks: RISKS, requests: REQUESTS, insights: INSIGHTS } as const;
type PageName = keyof typeof PAGES;

/** A row as its part selected it, with the key its order sorts by. */
type Raw = Record<string, unknown> & { readonly key_: readonly unknown[] };
interface Kept {
  readonly rows: readonly Raw[];
  readonly total: number;
}

/** What one scope read holds in one space. */
interface CellData {
  pages: Partial<Record<PageName, Kept>>;
  /** The roadmap's items by horizon and state, and each horizon's first open rows. */
  roadmap?: { counts: { h: string; state: string; n: number }[]; open: Record<string, Raw[]> };
  /** The pulse's counts, and each lead in seconds. */
  pulse?: { shipped: number; filed: number; closed: number; acted: number; leads: number[] };
  /** Each kind's closing lags, in days. */
  closing?: Record<string, number[]>;
  /** Each agent's live claims, by the agent's id. */
  claimed?: Record<string, string[]>;
  delegated?: number;
  /** The kinds of its roadmap items that line up, whose lineups it reads (lineups.ts). */
  lines?: string[];
}

/** The scope reads a space's items can count under: every scope and program of the organization, whole and its own work. */
async function labelsOf(db: Db, orgId: string): Promise<ScopeSet> {
  const [scopes, programs] = await Promise.all([scopeRows(db, orgId), db.query<{ program: string }>('select distinct program from workspaces where org_id = $1 and program is not null', [orgId])]);
  const all = [...new Set([...scopes.map((s) => s.id), ...programs.map((p) => p.program)])].sort();
  return scopeSetOf(db, orgId, all.flatMap((scope) => [{ label: scope, scope, own: false }, { label: ownLabel(scope), scope, own: true }]));
}

/** The rows of a statement that answers a `top` on each, by top. */
async function byTop<R extends { top: string }>(db: Db, r: SetRead, sql: string): Promise<Map<string, R[]>> {
  const out = new Map<string, R[]>();
  for (const row of await db.query<R>(sql, r.params)) out.set(row.top, [...(out.get(row.top) ?? []), row]);
  return out;
}

/** Everything one space holds for each scope read, by its label; a label it holds nothing of is left out. */
async function cellsOf(db: Db, r: SetRead, today: string): Promise<Map<string, CellData>> {
  const out = new Map<string, CellData>();
  const cell = (top: string): CellData => out.get(top) ?? (out.set(top, { pages: {} }), out.get(top)!);
  for (const [name, spec] of Object.entries(PAGES) as unknown as [PageName, PartSpec<unknown>][]) {
    const pages = await pagesIn<Raw>(db, r, { part: spec.part, cond: spec.cond(today), order: orderSql(spec.order), select: spec.select, limit: CELL_ROWS, key: keySql(spec.order) });
    for (const [top, pg] of pages) if (pg.total > 0) cell(top).pages[name] = { rows: pg.rows, total: pg.total };
  }
  const road = `${r.items('roadmap')} and ${ROOT} = 'roadmap-item'`;
  for (const [top, rows] of await byTop<{ top: string; h: string | null; state: string; n: number }>(db, r, `select tops.top, ${horizonSql('i')} as h, i.state, count(*)::int as n from ${road} group by 1, 2, 3`))
    cell(top).roadmap = { counts: rows.map((x) => ({ h: x.h ?? '', state: x.state, n: Number(x.n) })), open: {} };
  const open = await byTop<{ top: string; h: string | null } & Raw>(
    db,
    r,
    `select * from (select tops.top, ${horizonSql('i')} as h, ${BASIC}, ${keySql(ROADMAP_ORDER)} as key_, row_number() over (partition by tops.top, ${horizonSql('i')} order by ${orderSql(ROADMAP_ORDER)}) as n_ from ${road} and ${OPEN}) x where n_ <= ${CELL_ROWS} order by top, n_`,
  );
  for (const [top, rows] of open) for (const { top: _t, h, n_: _n, ...row } of rows as ({ top: string; h: string | null; n_: unknown } & Raw)[]) (cell(top).roadmap!.open[h ?? ''] ??= []).push(row as Raw);
  const done = `i.class = 'done' and i.state_since > now() - make_interval(days => ${PULSE_DAYS})`;
  for (const [top, [x]] of await byTop<{ top: string; shipped: number; filed: number; closed: number; acted: number; leads: number[] | null }>(
    db,
    r,
    `select tops.top, count(*) filter (where ${done} and ${WORK})::int as shipped, count(*) filter (where i.created_at > now() - make_interval(days => ${FILED_DAYS}) and ${WORK})::int as filed, count(*) filter (where ${done} and ${LINES_UP})::int as closed, count(*) filter (where ${done} and ${ROOT} = 'insight')::int as acted,
       array_agg(extract(epoch from i.state_since - i.created_at)::float8) filter (where i.class = 'done' and i.state_since > now() - make_interval(days => ${LEAD_DAYS}) and ${WORK}) as leads
       from ${r.items('recent')} and (i.state_since > now() - make_interval(days => ${Math.max(PULSE_DAYS, LEAD_DAYS)}) or i.created_at > now() - make_interval(days => ${FILED_DAYS})) group by 1`,
  ))
    if (x && (x.shipped || x.filed || x.closed || x.acted || x.leads?.length)) cell(top).pulse = { shipped: Number(x.shipped), filed: Number(x.filed), closed: Number(x.closed), acted: Number(x.acted), leads: x.leads ?? [] };
  for (const [top, rows] of await byTop<{ top: string; kind: string; lags: number[] }>(db, r, `select x.top, x.address as kind, array_agg(x.lag) as lags from (${CLOSING_LAGS(r)}) x group by 1, 2`)) cell(top).closing = Object.fromEntries(rows.map((x) => [x.kind, x.lags]));
  for (const [top, rows] of await byTop<{ top: string; agent: string; keys: string[] }>(db, r, `select tops.top, i.claim_agent as agent, array_agg(i.key order by i.key) as keys from ${r.items('claimed')} and ${OPEN} and i.claim_agent is not null and i.claim_until > now() group by 1, 2`))
    cell(top).claimed = Object.fromEntries(rows.map((x) => [x.agent, x.keys]));
  for (const [top, [x]] of await byTop<{ top: string; n: number }>(db, r, `select tops.top, count(*)::int as n from ${r.items('delegated')} and ${OPEN} and i.delegated_by is not null group by 1`)) if (x) cell(top).delegated = Number(x.n);
  for (const [top, rows] of await byTop<{ top: string; id: string }>(db, r, `select distinct tops.top, i.kind_id as id from ${r.items('roadmap')} and ${LINES_UP} order by 1, 2`)) cell(top).lines = rows.map((x) => x.id);
  return out;
}

/** The release time a release proof link carries: `release:<repository>@<tag>@<time>@<commit>`. */
const RELEASED_AT = "(regexp_match(l.target, '^release:[^@]+@[^@]+@([^@]+)@'))[1]::timestamptz";

/** Each released item's closing lag in days, by the scope it counts under and its kind's address: from the release that carried its last commit to its done move. */
export const CLOSING_LAGS = (r: SetRead): string => `select i.top, i.address, greatest(0, extract(epoch from d.at - max(${RELEASED_AT})) / 86400)::float8 as lag
    from (select tops.top, i.id, k.address from ${r.items('closing')} and i.class = 'done') i
    join item_links l on l.item_id = i.id and l.rel = 'proof' and l.target like 'release:%'
    cross join lateral (select max(e.at) as at from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'class' = 'done') d
   where d.at > now() - make_interval(days => ${CLOSING_DAYS})
   group by i.top, i.id, i.address, d.at`;

/** Works out these spaces again, each for `today`; a space gone loses its rows. */
async function workSpaces(tx: Db, spaces: readonly { readonly workspace_id: string; readonly org_id: string }[], today: string): Promise<void> {
  const sets = new Map<string, Promise<ScopeSet>>();
  for (const { workspace_id: ws, org_id: org } of [...new Map(spaces.map((s) => [s.workspace_id, s])).values()].sort((a, b) => a.workspace_id.localeCompare(b.workspace_id))) {
    await tx.query('delete from program_cells where workspace_id = $1', [ws]);
    if (!(await tx.query('select 1 as x from workspaces where id = $1', [ws])).length) {
      await tx.query('delete from program_cell_spaces where workspace_id = $1', [ws]);
      continue;
    }
    if (!sets.has(org)) sets.set(org, labelsOf(tx, org));
    const cells = await cellsOf(tx, cellRead(org, ws, await sets.get(org)!), today);
    if (cells.size)
      await tx.query('insert into program_cells (org_id, label, workspace_id, data) select $1, x.label, $2, x.data from jsonb_each($3::jsonb) x(label, data)', [org, ws, JSON.stringify(Object.fromEntries(cells))]);
    await tx.query('insert into program_cell_spaces (workspace_id, org_id, day) values ($1, $2, $3::date) on conflict (workspace_id) do update set org_id = excluded.org_id, day = excluded.day', [ws, org, today]);
  }
}

/** Works out the marked spaces, every one with `all` and else a batch, and every space worked out for an earlier day; answers whether more marks wait. */
async function workMarked(tx: Db, today: string, all: boolean): Promise<{ readonly spaces: number; readonly more: boolean }> {
  const marks = await tx.query<{ id: string; workspace_id: string | null; kind_id: string | null; org_id: string }>(`select id::text, workspace_id, kind_id, org_id from program_cell_marks order by id${all ? '' : ` limit ${MARKS}`}`);
  const old = await tx.query<{ workspace_id: string; org_id: string }>('select workspace_id, org_id from program_cell_spaces where day < $1::date', [today]);
  const spaces = [...marks.flatMap((m) => (m.workspace_id ? [{ workspace_id: m.workspace_id, org_id: m.org_id }] : [])), ...old];
  await workSpaces(tx, spaces, today);
  await workLineups(tx, marks.flatMap((m) => (m.kind_id ? [{ kind_id: m.kind_id, org_id: m.org_id }] : [])));
  if (marks.length) await tx.query('delete from program_cell_marks where id <= $1::bigint', [marks[marks.length - 1]!.id]);
  return { spaces: new Set(spaces.map((s) => s.workspace_id)).size, more: !all && marks.length === MARKS };
}

/** The read model: each stretch of the feed works out the spaces the item facts marked for it, so a reader who waits for their own write finds it. */
export const programCells: Model = {
  name: CELLS_MODEL,
  version: CELLS_VERSION,
  async fold(tx, _from, to) {
    // The item facts mark the spaces a stretch touched; until they reach it, the stretch waits.
    if ((await positionOf(tx, FACTS_MODEL)) < to) throw new Error(`the item facts have not reached ${to}`);
    await workMarked(tx, dayOf(), true);
  },
  async rebuild(tx) {
    await tx.query('delete from program_cells');
    await tx.query('delete from program_cell_spaces');
    await tx.query('delete from program_cell_marks');
    await tx.query('delete from program_lineups');
    await workSpaces(tx, await tx.query<{ workspace_id: string; org_id: string }>('select id as workspace_id, org_id from workspaces order by id'), dayOf());
    await workLineups(tx, await tx.query<{ kind_id: string; org_id: string }>(LINEUP_KINDS));
    await tx.exec('analyze program_cells; analyze program_cell_spaces; analyze program_lineups');
  },
};

/**
 * The cells pass: the spaces a change off the feed marked, and every space
 * when the day turned. It holds the model's bookmark while it works, so it
 * never runs beside a fold. Before the model is first built, there is
 * nothing to keep.
 */
export async function cellsPass(db: Db): Promise<{ readonly spaces: number; readonly more: boolean }> {
  return db.transaction(async (tx) => {
    const mark = await tx.query('select 1 as x from feed_bookmarks where name = $1 and version = $2 for update', [CELLS_MODEL, CELLS_VERSION]);
    if (!mark.length) return { spaces: 0, more: false };
    return workMarked(tx, dayOf(), false);
  });
}

/** The program read's kept parts of one scope read. */
export type KeptParts = Pick<ProgramFacts, 'stray' | 'roadmap' | 'waits' | 'overdue' | 'aging' | 'overruns' | 'orphan' | 'closing' | 'unproven' | 'asks' | 'proposals' | 'risks' | 'requests' | 'insights' | 'pulse'> & {
  /** Each agent's live claims, by the agent's id, the most first. */
  readonly claimed: readonly { readonly agent: string; readonly keys: readonly string[] }[];
  readonly delegated: number;
  /** The kinds whose lineups the scope reads. */
  readonly lines: readonly string[];
};

/** The middle of some numbers, as `percentile_cont(0.5)` reads it. */
function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const at = (s.length - 1) / 2;
  const lo = Math.floor(at);
  return s[lo]! + (s[Math.ceil(at)]! - s[lo]!) * (at - lo);
}

/** The first rows of several spaces' pages, merged in their order. */
function merged(pages: readonly Kept[], limit: number): Kept {
  return { rows: pages.flatMap((p) => p.rows).sort((a, b) => compareKeys(a.key_, b.key_)).slice(0, limit), total: pages.reduce((n, p) => n + p.total, 0) };
}

const shown = <T>(spec: PartSpec<T>, k: Kept, today: string): SetPage<T> => ({ rows: k.rows.map((x) => spec.row(x, today)), total: k.total });
const HORIZONS = ['now', 'next', 'later', ''];
const horizonAt = (h: string): number => (HORIZONS.indexOf(h) < 0 ? 9 : HORIZONS.indexOf(h));

/** One scope read's parts, from its cells in every space the reader may open. */
function partsOf(cells: readonly CellData[], today: string, limit: number): KeptParts {
  const page = (name: PageName): Kept => merged(cells.flatMap((c) => (c.pages[name] ? [c.pages[name]!] : [])), limit);
  const counts = cells.flatMap((c) => c.roadmap?.counts ?? []);
  const roadmap: RoadmapHorizon[] = [...new Set(counts.map((x) => x.h))]
    .sort((a, b) => horizonAt(a) - horizonAt(b))
    .map((h) => {
      const mine = counts.filter((x) => x.h === h);
      const states: Record<string, number> = {};
      for (const x of mine) states[x.state] = (states[x.state] ?? 0) + x.n;
      const open = merged(cells.map((c) => ({ rows: c.roadmap?.open[h] ?? [], total: 0 })), limit).rows.map((o) => line(o));
      return { horizon: h || 'none', states, open, total: mine.reduce((n, x) => n + x.n, 0) };
    });
  const lags = new Map<string, number[]>();
  for (const c of cells) for (const [kind, xs] of Object.entries(c.closing ?? {})) lags.set(kind, [...(lags.get(kind) ?? []), ...xs]);
  const closing: ClosingLag[] = [...lags]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([kind, xs]) => ({ kind, items: xs.length, median: Math.round(median(xs) * 10) / 10, worst: Math.round(Math.max(...xs) * 10) / 10 }));
  const claims = new Map<string, string[]>();
  for (const c of cells) for (const [agent, keys] of Object.entries(c.claimed ?? {})) claims.set(agent, [...(claims.get(agent) ?? []), ...keys]);
  const claimed = [...claims]
    .map(([agent, keys]) => ({ agent, keys: keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) }))
    .sort((a, b) => b.keys.length - a.keys.length || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0))
    .slice(0, limit);
  const beats = cells.flatMap((c) => (c.pulse ? [c.pulse] : []));
  const leads = beats.flatMap((b) => b.leads);
  const sum = (k: 'shipped' | 'filed' | 'closed' | 'acted'): number => beats.reduce((n, b) => n + b[k], 0);
  return {
    stray: shown(STRAY, page('stray'), today),
    roadmap,
    waits: shown(WAITS, page('waits'), today),
    overdue: shown(OVERDUE, page('overdue'), today),
    aging: shown(AGING, page('aging'), today),
    overruns: shown(OVERRUNS, page('overruns'), today),
    orphan: shown(ORPHANS, page('orphan'), today),
    closing,
    unproven: shown(UNPROVEN, page('unproven'), today),
    asks: shown(ASKS, page('asks'), today),
    proposals: shown(PROPOSALS, page('proposals'), today),
    risks: shown<RiskRow>(RISKS, page('risks'), today),
    requests: shown<RequestRow>(REQUESTS, page('requests'), today),
    insights: shown<InsightRow>(INSIGHTS, page('insights'), today),
    claimed,
    delegated: cells.reduce((n, c) => n + (c.delegated ?? 0), 0),
    lines: [...new Set(cells.flatMap((c) => c.lines ?? []))].sort(),
    pulse: { shipped: sum('shipped'), filed: sum('filed'), closed: sum('closed'), acted: sum('acted'), ...(leads.length ? { lead: Math.round((median(leads) / 86_400) * 10) / 10 } : {}) },
  };
}

/**
 * The kept parts of each scope read in `w`, by label, for `today`; none
 * when they cannot answer for this reader, and the read is made live: the
 * model is not kept, the reader reads past the spaces they may open (an
 * app, a showcase run, an item that names them, a goal they manage or
 * steward, in a space they do not hold), a space was not worked out for today yet, or
 * the model has not reached the reader's own write in time.
 */
export async function keptParts(ctx: AppContext, p: Principal, w: SetRead, today: string, limit = CELL_ROWS): Promise<Map<string, KeptParts> | undefined> {
  const r = w.reach;
  if (!w.kept || r.appKinds || r.pieces?.length || limit > CELL_ROWS) return undefined;
  const spaces = [...r.roles.keys()];
  // A manager and a steward read goals past their spaces (access.ts): only where there are such goals is the read made live.
  const vis = r.manages || r.stewards?.length ? visibleWhere(r, 6) : undefined;
  const goals = vis ? `exists (select 1 from items i where i.org_id = $1 and i.kind_id = any(array(select gk.id from item_kinds gk where gk.org_id = $1 and gk.root = 'goal')) and i.workspace_id <> all($2::text[]) and ${vis.sql})` : 'false';
  // Each space past theirs is one probe of the subject's index: a scan of every row that names them reads the whole table once the plan is generic.
  const [gate] = await ctx.dbRead.query<{ kept: boolean; stale: boolean; past: boolean }>(
    `select ${keptSql({ name: CELLS_MODEL, version: CELLS_VERSION })} as kept,
       exists (select 1 from program_cell_spaces s where s.workspace_id = any($2::text[]) and s.day <> $3::date) as stale,
       exists (select 1 from workspaces nw where nw.org_id = $1 and nw.id <> all($2::text[]) and ${openToNamed('nw.id')}
         and (exists (select 1 from item_named n where n.subject_kind = 'user' and n.subject_id = $4 and n.workspace_id = nw.id)
           or exists (select 1 from item_named n where n.subject_kind = 'team' and n.subject_id = any($5::text[]) and n.workspace_id = nw.id))) or ${goals} as past`,
    [w.orgId, spaces, today, r.userId, [...r.teamIds], ...(vis?.params ?? [])],
  );
  if (!gate?.kept || gate.stale || gate.past) return undefined;
  if (!(await reached(ctx.dbRead, CELLS_MODEL, await ownWrite(ctx, p)))) return undefined;
  const rows = await ctx.dbRead.query<{ label: string; data: CellData }>('select label, data from program_cells where org_id = $1 and label = any($2::text[]) and workspace_id = any($3::text[])', [w.orgId, w.set.scopes, spaces]);
  const by = new Map<string, CellData[]>(w.set.scopes.map((s) => [s, []]));
  for (const x of rows) by.get(x.label)?.push(x.data);
  return new Map([...by].map(([label, cells]) => [label, partsOf(cells, today, limit)]));
}
