/**
 * Analytics, read (VAN-3081): the counted facts summed for one zoom and one
 * week. A zoom is a workspace or a scope of the tree (a program), `~` for
 * every workspace the reader belongs to, or `estate` for every workspace,
 * which is for Platform admins and org readers. Whatever the zoom, only facts in workspaces the
 * reader may open count, so a person and an admin read the same view over
 * what each may see. `mine` keeps the facts the reader's own runs and
 * agents made. The text space and the Analytics tab draw the same answer.
 *
 * Commits on default branches (VAN-3098) count in the totals and each day
 * as context, never a target.
 *
 * Numbers by person (the people breakdown with its commits, and the Load table) count only
 * the people the reader may see there (VAN-3094): everyone in a workspace
 * where they hold an analytics grant, and themselves and their reports
 * everywhere.
 */
import { personLabels } from '../auth/people.ts';
import { scopeRows } from '../scopes/repo.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, personReach, type PersonReach } from '../authz.ts';
import { HttpError, badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { agentLabels } from '../auth/agents.ts';
import { whereOf } from '../tracking/runs.ts';
import { weekStart } from '../insights/work-facts.ts';
import { refreshFacts } from './count.ts';
import { costOf, type Cost } from './spend.ts';
import { byLoad, loadsOf, type Load } from '../people/load.ts';
import { searchLines, type Counted, type SearchLine, type SearchLines } from '../searches/read.ts';

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** The most rows a breakdown shows in the whole answer; its part reads up to PART_ROWS. */
export const BREAKDOWN_ROWS = 8;
export const PART_ROWS = 100;
/** The breakdowns a part may name. */
export const BREAKDOWNS = ['agents', 'people', 'scopes', 'workspaces'] as const;
export type Breakdown = (typeof BREAKDOWNS)[number];
/** What a part may read whole: a breakdown, the load table (VAN-3088), or what was searched for and what found nothing (VAN-3127). */
export const PARTS = [...BREAKDOWNS, 'load', 'searches', 'misses'] as const;
export type Part = (typeof PARTS)[number];

/** What the facts are summed over: its address, its name, and the workspaces it reads. */
export interface Zoom {
  readonly id: string;
  readonly kind: 'workspace' | 'scope' | 'mine' | 'estate';
  readonly name: string;
  readonly workspaces: readonly string[];
  /** For a scope: the facts of items under it. */
  readonly scope?: string;
  /** For a scope: it and every scope under it, from the held tree. */
  readonly under?: readonly string[];
}

/** A zoom by its address: `~`, `estate`, a workspace slug, or a scope id, resolved as runs resolve it; always inside what the reader may open. */
export async function zoomOf(ctx: AppContext, p: Principal, id: string): Promise<Zoom> {
  const where = await whereOf(ctx, p, id).catch((err: unknown) => {
    if (!(err instanceof HttpError)) throw err;
    if (err.status === 403 && !err.details?.['exists']) throw new HttpError(403, 'analytics/estate is for Platform admins and org readers; analytics/~ reads every space you belong to');
    throw err.status === 404 ? new HttpError(404, `${id} is neither a scope nor a space you can read; analytics/<scope> takes a scope id, a space slug, ~, or estate`) : err;
  });
  if (where.kind === 'workspace') return { id, kind: 'workspace', name: where.name, workspaces: [where.id] };
  if (where.kind === 'mine') return { id, kind: 'mine', name: where.name, workspaces: where.workspaceIds };
  const open = (await accessibleWorkspaces(ctx.db, p)).map((w) => w.id);
  if (where.kind === 'estate') return { id, kind: 'estate', name: where.name, workspaces: open };
  return { id, kind: 'scope', name: where.name, workspaces: open, scope: where.id, under: where.tree.under };
}

/** The seven days read, from their first, and whether only the reader's own facts count. */
export interface Lens {
  readonly week: string;
  readonly mine: boolean;
  /** A breakdown, the load table, or a list of searches read whole, in place of the whole answer. */
  readonly part?: Part;
}

/** The part of an address: `mine`, `week:YYYY-MM-DD`, and one breakdown, comma separated; the week under way and everyone's when it names none. */
export function lensOf(part: string | undefined, now = new Date()): Lens {
  let week = weekStart(dayOf(now));
  let mine = false;
  let only: Part | undefined;
  for (const bit of (part ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^week:(\d{4}-\d{2}-\d{2})$/.exec(bit);
    if (m && !Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) week = m[1]!;
    else if (bit === 'mine') mine = true;
    else if ((PARTS as readonly string[]).includes(bit)) only = bit as Part;
    else throw badRequest(`${bit} is not a part of analytics; name mine, week:YYYY-MM-DD, or one of ${PARTS.join(', ')}, comma separated`);
  }
  return { week, mine, ...(only ? { part: only } : {}) };
}

/** The lens as a part again, for the calls an answer names. */
export const lensPart = (l: Lens, over: { readonly week?: string; readonly mine?: boolean; readonly part?: Part | null } = {}): string => {
  const mine = over.mine ?? l.mine;
  const part = over.part === null ? undefined : (over.part ?? l.part);
  return [...(mine ? ['mine'] : []), `week:${over.week ?? l.week}`, ...(part ? [part] : [])].join(',');
};

/** Counts over a set of facts. Times are milliseconds. */
export interface Counts {
  readonly runs: number;
  readonly worked: number;
  readonly shipped: number;
  /** Claim to shipped, of the items shipped with a claim. */
  readonly ship50: number | null;
  readonly ship85: number | null;
  readonly releases: number;
  readonly cameBack: number;
  readonly asks: number;
  readonly approvals: number;
  /** The median wait of asks and approvals answered. */
  readonly wait50: number | null;
  /** How long asks and approvals waited, all told. */
  readonly waited: number;
  /** Commits that landed on default branches (VAN-3098). */
  readonly commits: number;
}

/** One row of a breakdown: who or where, and its counts. */
export interface Row extends Counts {
  readonly id: string | null;
  readonly name: string;
  /** For an agent: its machine. */
  readonly machine?: string;
}

export interface AnalyticsAnswer {
  readonly zoom: Zoom;
  readonly lens: Lens;
  readonly days: readonly string[];
  readonly totals: Counts;
  /** The seven days before, for the change. */
  readonly before: Counts;
  /** What AI cost, when the reader may see it here and the whole answer is read. */
  readonly cost?: Cost;
  readonly byDay: readonly (Counts & { readonly day: string })[];
  /** Items shipped each day in each workspace. */
  readonly shippedByDay: readonly { readonly day: string; readonly workspace: string; readonly n: number }[];
  /** Claim to shipped by size, under each kind that shipped, its sizes in the kind's own order: a size label means what its kind says, so two kinds' sizes never share a list. */
  readonly bySize: readonly KindSizes[];
  readonly agents: readonly Row[];
  readonly people: readonly Row[];
  readonly scopes: readonly Row[];
  readonly workspaces: readonly Row[];
  /** How many rows each breakdown and the load table have in all. */
  readonly sizes: Readonly<Record<Part, number>>;
  /** Each person who owns open work in the zoom, the heaviest first: a fact a steward reads when they want it, never a finding (VAN-3088). */
  readonly load: readonly Load[];
  /** What was searched for this week, and what found nothing, the most often first (VAN-3127); none on the reader's own lens, since a search keeps no asker. */
  readonly searches: readonly SearchLine[];
  readonly misses: readonly SearchLine[];
  /** Whose numbers by person the reader sees here (VAN-3094). */
  readonly reach: PersonReach;
}

/** One kind's items shipped this week, by its own sizes in their order, then items with no size. */
export interface KindSizes {
  readonly address: string;
  readonly name: string;
  readonly sizes: readonly { readonly size: string; readonly n: number; readonly p50: number | null; readonly p85: number | null }[];
}

interface AggRow {
  readonly g: number;
  readonly day: string | null;
  readonly agent_id: string | null;
  readonly user_id: string | null;
  readonly scope: string | null;
  readonly workspace_id: string | null;
  readonly kind_id: string | null;
  readonly size: string | null;
  readonly runs: string;
  readonly worked: string;
  readonly shipped: string;
  readonly ship50: number | null;
  readonly ship85: number | null;
  readonly releases: string;
  readonly came_back: string;
  readonly asks: string;
  readonly approvals: string;
  readonly wait50: number | null;
  readonly waited: number | null;
  readonly commits: string;
}

const AGG = `count(distinct ref) filter (where fact = 'run') as runs,
  count(distinct ref) filter (where fact = 'worked') as worked,
  count(*) filter (where fact = 'shipped') as shipped,
  percentile_cont(0.5) within group (order by value) filter (where fact = 'shipped') as ship50,
  percentile_cont(0.85) within group (order by value) filter (where fact = 'shipped') as ship85,
  count(distinct ref) filter (where fact = 'release') as releases,
  count(*) filter (where fact = 'came-back') as came_back,
  count(*) filter (where fact = 'ask') as asks,
  count(*) filter (where fact = 'approval') as approvals,
  percentile_cont(0.5) within group (order by value) filter (where fact in ('ask', 'approval')) as wait50,
  sum(value) filter (where fact in ('ask', 'approval')) as waited,
  count(distinct ref) filter (where fact = 'commit') as commits`;

const counts = (r: AggRow | undefined): Counts => ({
  runs: Number(r?.runs ?? 0),
  worked: Number(r?.worked ?? 0),
  shipped: Number(r?.shipped ?? 0),
  ship50: r?.ship50 ?? null,
  ship85: r?.ship85 ?? null,
  releases: Number(r?.releases ?? 0),
  cameBack: Number(r?.came_back ?? 0),
  asks: Number(r?.asks ?? 0),
  approvals: Number(r?.approvals ?? 0),
  wait50: r?.wait50 ?? null,
  waited: Number(r?.waited ?? 0),
  commits: Number(r?.commits ?? 0),
});

/** Whether a row holds nothing but commits: an agent's breakdown leaves such a row out, since no agent lands a commit. */
const onlyCommits = (c: Row): boolean => c.commits > 0 && !c.runs && !c.worked && !c.shipped && !c.releases && !c.cameBack && !c.asks && !c.approvals;


/** The condition every read of a zoom puts on `work_facts f`, from parameter `next`. */
export function factsWhere(p: Pick<Principal, 'orgId' | 'userId'>, z: Zoom, l: Pick<Lens, 'mine'>, next: number): { sql: string; params: unknown[] } {
  const params: unknown[] = [p.orgId, [...z.workspaces]];
  // A person's hours read on their timesheet, and by person only behind the analytics grant (VAN-3094); these counts leave them out.
  let sql = `f.org_id = $${next} and f.workspace_id = any($${next + 1}::text[]) and f.fact <> 'time'`;
  if (z.scope) {
    params.push([...(z.under ?? [])]);
    sql += ` and f.scope = any($${next + params.length - 1}::text[])`;
  }
  if (l.mine) {
    params.push(p.userId);
    sql += ` and f.user_id = $${next + params.length - 1}`;
  }
  return { sql, params };
}

/** The condition that keeps a fact by person to the people the reader may see, from parameter `next`; none when they see everyone. */
export function personWhere(r: PersonReach, next: number): { sql: string; params: unknown[] } {
  if (r.everyone) return { sql: 'true', params: [] };
  return { sql: `(f.workspace_id = any($${next}::text[]) or f.user_id = any($${next + 1}::text[]))`, params: [[...r.workspaces], [...r.people]] };
}

/** The load of the people the reader may see: everyone's in the workspaces they hold a grant on, and their own and their reports' over the whole zoom. */
async function loadSeen(ctx: AppContext, p: Principal, z: Zoom, l: Lens, r: PersonReach): Promise<Load[]> {
  const where = { ...(z.scope ? { scope: z.scope } : {}), ...(l.mine ? { users: [p.userId] } : {}) };
  const now = new Date();
  if (r.everyone) return loadsOf(ctx.dbRead, p.orgId, now, { ...where, workspaces: z.workspaces });
  const own = await loadsOf(ctx.dbRead, p.orgId, now, { ...where, workspaces: z.workspaces, users: l.mine ? [p.userId] : r.people });
  const granted = r.workspaces.length && !l.mine ? await loadsOf(ctx.dbRead, p.orgId, now, { ...where, workspaces: r.workspaces }) : [];
  const seen = new Set(own.map((x) => x.userId));
  return [...own, ...granted.filter((x) => !seen.has(x.userId))].sort(byLoad);
}

// The groupings one read takes, by the bits grouping() gives over (day, agent, person, scope, workspace, kind, size): a 1 marks a column left out.
const G_TOTAL = 0b1111111;
const G_DAY = 0b0111111;
const G_AGENT = 0b1011111;
const G_USER = 0b1101111;
const G_SCOPE = 0b1110111;
const G_WORKSPACE = 0b1111011;
const G_KIND_SIZE = 0b1111100;
const G_DAY_WORKSPACE = 0b0111011;

/** The facts of a zoom in a week, summed every way the view draws them. Brings the facts up to the log first. */
export async function analyticsOf(ctx: AppContext, p: Principal, z: Zoom, l: Lens): Promise<AnalyticsAnswer> {
  await refreshFacts(ctx.db, p.orgId);
  const days = Array.from({ length: 7 }, (_, i) => addDays(l.week, i));
  const w = factsWhere(p, z, l, 3);
  const reach = await personReach(ctx.dbRead, p, z.workspaces);
  const pw = personWhere(reach, 3 + w.params.length);
  const byUser = await ctx.dbRead.query<AggRow>(`select ${G_USER} as g, f.user_id, ${AGG} from work_facts f where f.day >= $1::date and f.day < $2::date and ${w.sql} and ${pw.sql} group by f.user_id`, [l.week, addDays(l.week, 7), ...w.params, ...pw.params]);
  const rows = await ctx.dbRead.query<AggRow>(
    `select grouping(to_char(f.day, 'YYYY-MM-DD'), f.agent_id, f.user_id, f.scope, f.workspace_id, f.kind_id, f.size) as g, to_char(f.day, 'YYYY-MM-DD') as day, f.agent_id, f.user_id, f.scope, f.workspace_id, f.kind_id, f.size, ${AGG}
       from work_facts f where f.day >= $1::date and f.day < $2::date and ${w.sql}
      group by grouping sets ((), (to_char(f.day, 'YYYY-MM-DD')), (f.agent_id), (f.user_id), (f.scope), (f.workspace_id), (f.kind_id, f.size), (to_char(f.day, 'YYYY-MM-DD'), f.workspace_id))`,
    [l.week, addDays(l.week, 7), ...w.params],
  );
  const before = await ctx.dbRead.query<AggRow>(`select 0 as g, ${AGG} from work_facts f where f.day >= $1::date and f.day < $2::date and ${w.sql}`, [addDays(l.week, -7), l.week, ...w.params]);
  const cost = l.part ? undefined : await costOf(ctx, p, z, l, reach);
  // The rows by person come from the read kept to whom the reader may see, never the whole one.
  const of = (g: number): AggRow[] => (g === G_USER ? byUser : rows).filter((r) => Number(r.g) === g);
  const names = await namesOf(ctx, p.orgId, [...rows, ...byUser]);
  const rank = (a: Row, b: Row): number => b.runs + b.shipped - (a.runs + a.shipped) || a.name.localeCompare(b.name);
  const rowsOf = (g: number, key: 'agent_id' | 'user_id' | 'scope' | 'workspace_id', name: (id: string | null) => { name: string; machine?: string }): Row[] =>
    of(g).map((r) => ({ id: r[key], ...name(r[key]), ...counts(r) })).sort(rank);
  const agents = rowsOf(G_AGENT, 'agent_id', (id) => (id ? (names.agents.get(id) ?? { name: 'an agent' }) : { name: 'no agent' })).filter((r) => !onlyCommits(r));
  const people = rowsOf(G_USER, 'user_id', (id) => ({ name: id ? (names.people.get(id) ?? 'a person') : 'nobody' }));
  const scopes = rowsOf(G_SCOPE, 'scope', (id) => ({ name: id ? (names.scopes.get(id) ?? id) : 'no scope' }));
  const workspaces = rowsOf(G_WORKSPACE, 'workspace_id', (id) => ({ name: id ? (names.workspaces.get(id) ?? 'a workspace') : 'none' }));
  const byDay = days.map((day) => ({ day, ...counts(of(G_DAY).find((r) => r.day === day)) }));
  const cut = <T>(list: readonly T[], b: Part): T[] => list.slice(0, l.part === b ? PART_ROWS : BREAKDOWN_ROWS);
  // Load counts what is open now in the zoom's workspaces, the reader's own under Mine; it is no week's fact.
  const load = await loadSeen(ctx, p, z, l, reach);
  const searched = async (c: Counted): Promise<SearchLines> => (l.mine ? { rows: [], all: 0 } : searchLines(ctx, p, z, c, { from: l.week, before: addDays(l.week, 7) }, l.part === c ? PART_ROWS : BREAKDOWN_ROWS));
  const searches = await searched('searches');
  const misses = await searched('misses');
  return {
    zoom: z,
    lens: l,
    days,
    totals: counts(of(G_TOTAL)[0]),
    before: counts(before[0]),
    ...(cost ? { cost } : {}),
    byDay,
    shippedByDay: of(G_DAY_WORKSPACE).filter((r) => Number(r.shipped) > 0).map((r) => ({ day: r.day!, workspace: names.workspaces.get(r.workspace_id ?? '') ?? 'a workspace', n: Number(r.shipped) })),
    bySize: await sizesByKind(ctx, of(G_KIND_SIZE).filter((r) => Number(r.shipped) > 0)),
    agents: cut(agents, 'agents'),
    people: cut(people, 'people'),
    scopes: cut(scopes, 'scopes'),
    workspaces: cut(workspaces, 'workspaces'),
    sizes: { agents: agents.length, people: people.length, scopes: scopes.length, workspaces: workspaces.length, load: load.length, searches: searches.all, misses: misses.all },
    load: cut(load, 'load'),
    searches: searches.rows,
    misses: misses.rows,
    reach,
  };
}

/** Items shipped by size under each kind, the sizes in the order the kind's own size label lists them, items with no size last; the kind that shipped most first. */
async function sizesByKind(ctx: AppContext, rows: readonly AggRow[]): Promise<KindSizes[]> {
  const ids = [...new Set(rows.flatMap((r) => (r.kind_id ? [r.kind_id] : [])))];
  const kinds = ids.length ? await ctx.dbRead.query<{ id: string; address: string; name: string; choices: unknown }>("select id, address, name, (select l -> 'choices' from jsonb_array_elements(coalesce(definition -> 'labels', '[]'::jsonb)) l where l ->> 'name' = 'size' limit 1) as choices from item_kinds where id = any($1::text[])", [ids]) : [];
  return kinds
    .map((k) => {
      const order = Array.isArray(k.choices) ? k.choices.map(String) : [];
      const at = (size: string | null): number => (size === null ? Number.MAX_SAFE_INTEGER : order.indexOf(size) < 0 ? order.length : order.indexOf(size));
      const sizes = rows
        .filter((r) => r.kind_id === k.id)
        .sort((a, b) => at(a.size) - at(b.size) || (a.size ?? '').localeCompare(b.size ?? ''))
        .map((r) => ({ size: r.size ?? 'none', n: Number(r.shipped), p50: r.ship50, p85: r.ship85 }));
      return { address: k.address, name: k.name, sizes };
    })
    .sort((a, b) => b.sizes.reduce((n, s) => n + s.n, 0) - a.sizes.reduce((n, s) => n + s.n, 0) || a.address.localeCompare(b.address));
}

/** The names behind the ids a read groups by. */
async function namesOf(ctx: AppContext, orgId: string, rows: readonly AggRow[]): Promise<{ agents: Map<string, { name: string; machine?: string }>; people: Map<string, string>; scopes: Map<string, string>; workspaces: Map<string, string> }> {
  const ids = (k: 'agent_id' | 'user_id' | 'scope' | 'workspace_id'): string[] => [...new Set(rows.flatMap((r) => (r[k] ? [r[k]!] : [])))];
  const a = ids('agent_id');
  const found = a.length ? await ctx.dbRead.query<{ id: string; name: string; host: string | null }>('select id, name, host from agents where id = any($1::text[])', [a]) : [];
  const labels = await agentLabels(ctx.dbRead, a);
  const u = ids('user_id');
  const people = [...(await personLabels(ctx.dbRead, u))].map(([id, label]) => ({ id, label }));
  const s = ids('scope');
  const scopes = s.length ? (await scopeRows(ctx.dbRead, orgId)).filter((r) => s.includes(r.id)) : [];
  const ws = ids('workspace_id');
  const spaces = ws.length ? await ctx.dbRead.query<{ id: string; name: string }>('select id, name from workspaces where id = any($1::text[])', [ws]) : [];
  return {
    agents: new Map(found.map((r) => [r.id, { name: r.name || labels.get(r.id) || 'an agent', ...(r.host ? { machine: r.host } : {}) }])),
    people: new Map(people.map((r) => [r.id, r.label])),
    scopes: new Map(scopes.map((r) => [r.id, r.name])),
    workspaces: new Map(spaces.map((r) => [r.id, r.name])),
  };
}
