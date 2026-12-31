/**
 * The counted facts as summarised tables (VAN-3081, ORC-0053): each one
 * table at the grain people ask about, answered as `{ columns, rows }` for
 * an estate's Orrery to define as a dataset read by a runner. Vantage keeps
 * no reports; saved reports, schedules, and sending stay in Orrery. A
 * table counts only workspaces its reader may open, as analytics does, so
 * an automation token reads at its maker's reach (VAN-2014). Each answer
 * stays under what one tool call carries: a table holds the newest weeks
 * that fit, and says how many it kept. A row names a person only when the
 * fact's scope shares its numbers by person and the reader may see that
 * person's numbers (VAN-3094); otherwise its counts go to a row with no
 * person, so the totals hold.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { dayOf, instantOf } from '../day.ts';
import { weekStart } from '../insights/work-facts.ts';
import { refreshFacts } from './count.ts';
import { personReach, readsEstate } from '../authz.ts';
import { factsWhere, personWhere, zoomOf, type Zoom } from './read.ts';
import { sharedScopes } from './sharing.ts';
import { NO_SPACE, SPEND_TABLES } from './spend-tables.ts';
import { SEARCH_TABLE } from './search-table.ts';

/** What one tool call carries (Orrery's dataset contract); a table stays under it with room to spare. */
export const TABLE_BYTES = 60_000;
export const DEFAULT_WEEKS = 12;
export const MAX_WEEKS = 52;

export type ColumnType = 'string' | 'number' | 'boolean' | 'datetime';

export interface Column {
  readonly id: string;
  readonly title: string;
  readonly type: ColumnType;
}

export type Cell = string | number | null;

export interface Table {
  readonly columns: readonly Column[];
  /** Each row's cells in the order of the columns. */
  readonly rows: readonly (readonly Cell[])[];
}

/** One table: its id, what it answers, its columns, and the query that fills it. */
export interface TableDef {
  readonly id: string;
  readonly title: string;
  readonly about: string;
  readonly columns: readonly Column[];
  /** The select over `work_facts f` for one week range; `$1` and `$2` bound the days, and the zoom's condition follows. `person` is true where a row may name its person. */
  readonly sql: (where: string, person: string) => string;
  /** Whether its rows name a person, so the sharing and the reader's reach decide that column. */
  readonly byPerson?: true;
  /** Whether it holds facts that stand on no workspace, which a reader of the whole estate alone reads. */
  readonly noSpace?: true;
}

const H = 3_600_000;
const WEEK = "to_char(date_trunc('week', f.day::timestamp), 'YYYY-MM-DD')";
const hours = (expr: string): string => `round((${expr} / ${H})::numeric, 1)`;

export const TABLES: readonly TableDef[] = [
  {
    id: 'vantage_runs_weekly',
    byPerson: true,
    title: 'Vantage runs by week and agent',
    about: 'Agent runs a week, by agent and the person it acts for: runs, items worked, items shipped, and items that came back.',
    columns: [
      { id: 'week', title: 'Week', type: 'datetime' },
      { id: 'agent', title: 'Agent', type: 'string' },
      { id: 'machine', title: 'Machine', type: 'string' },
      { id: 'person', title: 'Person', type: 'string' },
      { id: 'runs', title: 'Runs', type: 'number' },
      { id: 'items_worked', title: 'Items worked', type: 'number' },
      { id: 'shipped', title: 'Shipped', type: 'number' },
      { id: 'came_back', title: 'Came back', type: 'number' },
    ],
    sql: (where, person) => `select ${WEEK} as week, a.name as agent, a.host as machine, case when ${person} then coalesce(u.email, u.display_name, u.subject) end as person,
        count(distinct f.ref) filter (where f.fact = 'run') as runs, count(distinct f.ref) filter (where f.fact = 'worked') as items_worked,
        count(*) filter (where f.fact = 'shipped') as shipped, count(*) filter (where f.fact = 'came-back') as came_back
      from work_facts f join agents a on a.id = f.agent_id left join users u on u.id = f.user_id
      where f.day >= $1::date and f.day < $2::date and ${where} group by 1, 2, 3, 4 order by 1 desc, 5 desc, 2`,
  },
  {
    id: 'vantage_shipped_weekly',
    title: 'Vantage items shipped by week and scope',
    about: 'Items shipped a week, by scope: how many, claim to shipped at the median and the 85th percentile in hours, releases, and items that came back.',
    columns: [
      { id: 'week', title: 'Week', type: 'datetime' },
      { id: 'scope', title: 'Scope', type: 'string' },
      { id: 'shipped', title: 'Shipped', type: 'number' },
      { id: 'median_hours', title: 'Median hours, claim to shipped', type: 'number' },
      { id: 'p85_hours', title: '85% within hours', type: 'number' },
      { id: 'releases', title: 'Releases', type: 'number' },
      { id: 'came_back', title: 'Came back', type: 'number' },
    ],
    sql: (where) => `select ${WEEK} as week, coalesce(s.name, f.scope, 'no scope') as scope, count(*) filter (where f.fact = 'shipped') as shipped,
        ${hours("percentile_cont(0.5) within group (order by f.value) filter (where f.fact = 'shipped')")} as median_hours,
        ${hours("percentile_cont(0.85) within group (order by f.value) filter (where f.fact = 'shipped')")} as p85_hours,
        count(distinct f.ref) filter (where f.fact = 'release') as releases, count(*) filter (where f.fact = 'came-back') as came_back
      from work_facts f left join scopes s on s.org_id = f.org_id and s.id = f.scope
      where f.day >= $1::date and f.day < $2::date and f.fact in ('shipped', 'release', 'came-back') and ${where} group by 1, 2 order by 1 desc, 3 desc, 2`,
  },
  {
    id: 'vantage_waits_weekly',
    title: 'Vantage waits by week',
    about: 'Asks answered and approvals decided a week, by scope: how many, and how long they waited at the median and in all, in hours.',
    columns: [
      { id: 'week', title: 'Week', type: 'datetime' },
      { id: 'scope', title: 'Scope', type: 'string' },
      { id: 'asks', title: 'Asks', type: 'number' },
      { id: 'approvals', title: 'Approvals', type: 'number' },
      { id: 'median_hours', title: 'Median wait, hours', type: 'number' },
      { id: 'waited_hours', title: 'Waited in all, hours', type: 'number' },
    ],
    sql: (where) => `select ${WEEK} as week, coalesce(s.name, f.scope, 'no scope') as scope, count(*) filter (where f.fact = 'ask') as asks, count(*) filter (where f.fact = 'approval') as approvals,
        ${hours('percentile_cont(0.5) within group (order by f.value)')} as median_hours, ${hours('sum(f.value)')} as waited_hours
      from work_facts f left join scopes s on s.org_id = f.org_id and s.id = f.scope
      where f.day >= $1::date and f.day < $2::date and f.fact in ('ask', 'approval') and ${where} group by 1, 2 order by 1 desc, 2`,
  },
  ...SPEND_TABLES,
  SEARCH_TABLE,
];

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export interface TableAnswer extends Table {
  /** How many weeks the rows cover, newest first, and how many were asked for. */
  readonly weeks: { readonly kept: number; readonly asked: number };
}

/** A table by its id for a zoom, the newest `weeks` weeks that fit; the zoom is everything the reader may open when it names none. */
export async function tableOf(ctx: AppContext, p: Principal, id: string, opts: { zoom?: string; weeks?: number } = {}): Promise<TableAnswer> {
  const def = TABLES.find((t) => t.id === id);
  if (!def) throw new HttpError(404, `no table ${id}; GET /api/v1/analytics/tables lists them`);
  const asked = opts.weeks ?? DEFAULT_WEEKS;
  if (!Number.isInteger(asked) || asked < 1 || asked > MAX_WEEKS) throw badRequest(`weeks is a whole number from 1 to ${MAX_WEEKS}`);
  const zoom: Zoom = await zoomOf(ctx, p, opts.zoom ?? (readsEstate(p) ? 'estate' : '~'));
  await refreshFacts(ctx.db, p.orgId);
  const thisWeek = weekStart(dayOf());
  const all = def.noSpace && !zoom.scope && zoom.kind === 'estate' ? { ...zoom, workspaces: [...zoom.workspaces, NO_SPACE] } : zoom;
  const w = factsWhere(p, all, { mine: false }, 3);
  const shared = 3 + w.params.length;
  const pw = def.byPerson ? personWhere(await personReach(ctx.dbRead, p, zoom.workspaces), shared + 1) : undefined;
  const person = pw ? `(f.scope = any($${shared}::text[]) and ${pw.sql})` : 'false';
  const extra = pw ? [await sharedScopes(ctx.dbRead, p.orgId), ...pw.params] : [];
  const rows = await ctx.dbRead.query<Record<string, unknown>>(def.sql(w.sql, person), [addDays(thisWeek, -7 * (asked - 1)), addDays(thisWeek, 7), ...w.params, ...extra]);
  const cells = rows.map((r) => def.columns.map((c) => cellOf(c, r[c.id])));
  // Newest first, as many as fit. The week, or the day, is every table's first column.
  const out: Cell[][] = [];
  let bytes = JSON.stringify({ columns: def.columns, rows: [] }).length;
  let kept = 0;
  for (const week of [...new Set(cells.map((c) => String(c[0])))]) {
    const these = cells.filter((c) => c[0] === week);
    const size = these.reduce((n, r) => n + JSON.stringify(r).length + 1, 0);
    if (bytes + size > TABLE_BYTES) break;
    out.push(...these);
    bytes += size;
    kept++;
  }
  return { columns: def.columns, rows: out, weeks: { kept: cells.length === out.length ? asked : kept, asked } };
}

function cellOf(c: Column, v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (c.type === 'number') return Number(v);
  if (c.type === 'datetime') return instantOf(Date.parse(`${String(v)}T00:00:00Z`)).toISOString();
  return String(v);
}
