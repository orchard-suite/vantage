/**
 * Plans from a view (VAN-3211): the views Orchestrate's Plans lists, and
 * the next batch of the one in view. A view is a query its person saved
 * and shows there, or one the hub keeps for each program: its ready work
 * of high priority. A batch is open work no plan holds and no builder is
 * at, in the view's own order and up to its limit, so planning one moves
 * the view on to the next. A view plans nothing by itself: a person
 * presses, and an agent checks the plan before it starts.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { reachOf, type Reach } from '../tracking/access.ts';
import { compileQuery } from '../tracking/query-compile.ts';
import { find, FIND_LIMIT } from '../tracking/read.ts';
import { READINESS_SQL } from '../tracking/item-facts.ts';
import type { SavedQuery } from '../tracking/saved-query.ts';
import type { SchedulePlace } from '../tracking/schedule.ts';
import { itemWhere, type FindQuery } from '../tracking/where.ts';
import { itemHref } from './item-href.ts';
import { MOST_PLANNED, orderIn } from './orchestrate-filter.ts';
import { HIGH_QUERY, highAt, highName, viewAt, viewOf, type BatchRow, type PlanView, type ViewBatch } from './orchestrate-page-model.ts';

/** Never a plan's work: what no builder takes, and a query that asks for one by its kind finds none. */
const NOT_PLANNED: FindQuery = { bases: ['order', 'plan', 'task', 'goal', 'milestone', 'insight', 'proposal', 'risk'] };

/** What of a view a plan could take: open, in no plan, no epic, and neither set aside nor at work. */
const FREE: FindQuery = {
  open: true,
  plan: 'none',
  any: [{ epic: 'any' }, { epic: 'none' }],
  not: [NOT_PLANNED, { readiness: ['aside', 'moving', 'incoming', 'done'] }],
};

/** A view's query narrowed to what a plan could take in some spaces, with its order. */
async function freeOf(ctx: AppContext, p: Principal, reach: Reach, spaces: readonly string[], query: string): Promise<FindQuery> {
  const { find: q } = await compileQuery(ctx, p, reach, query);
  const { sort, limit: _limit, offset: _offset, countBy: _count, after: _after, ...rest } = q;
  // Only where the reader edits: a plan takes no work its reader may not put there.
  return { ...FREE, workspaces: spaces.filter((id) => reach.roles.get(id) === 'author'), not: [...FREE.not!, { not: [rest] }], ...(sort ? { sort } : {}) };
}

const batchSize = (query: string): number => Math.min(orderIn(query).limit ?? MOST_PLANNED, MOST_PLANNED);
const spacesOf = (places: readonly SchedulePlace[]): string[] => [...new Set(places.flatMap((x) => x.workspaces))].sort();

/** Next 10 of 47, oldest first. */
function lineWords(n: number, total: number, order: string | undefined): string {
  if (!total) return 'Nothing new to plan';
  return `${n < total ? `Next ${n} of ${total.toLocaleString('en-US')}` : total === 1 ? 'Just 1' : `All ${total} of them`}${order ? `, ${order}` : ''}`;
}

/** The programs' ready work of high priority in no plan, by program, the highest first and then the oldest. */
async function highWork(ctx: AppContext, p: Principal, reach: Reach, places: readonly SchedulePlace[]): Promise<Map<string, string[]>> {
  const programs = places.filter((x) => !x.id.startsWith('space:'));
  const out = new Map<string, string[]>();
  if (!programs.length) return out;
  const { where, params } = await itemWhere(ctx, p, await freeOf(ctx, p, reach, spacesOf(programs), HIGH_QUERY), reach);
  const rows = await ctx.dbRead.query<{ key: string; workspace_id: string; scope: string | null }>(
    `select i.key, i.workspace_id, coalesce(i.scope, w.scope) as scope from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
      where ${where.join(' and ')} order by lower(i.labels ->> 'priority') = 'highest' desc, i.created_at, i.key`,
    params,
  );
  for (const r of rows) {
    const at = programs.find((x) => x.workspaces.includes(r.workspace_id) && (!x.holds || x.holds(r.workspace_id, r.scope)));
    if (at) out.set(at.id, [...(out.get(at.id) ?? []), r.key]);
  }
  return out;
}

/** The views Plans lists: the reader's own that they show there, then each program's high priority work, gone when it has none. */
export async function planViews(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], saved: readonly SavedQuery[]): Promise<readonly PlanView[]> {
  const reach = await reachOf(ctx, p);
  const spaces = spacesOf(places);
  const own = saved.filter((q) => q.plans).map(async (q): Promise<PlanView> => {
    const at = { at: viewAt(q.slug), name: q.name };
    try {
      const { where, params } = await itemWhere(ctx, p, await freeOf(ctx, p, reach, spaces, q.text), reach);
      const [r] = await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${where.join(' and ')}`, params);
      const total = r?.n ?? 0;
      const n = Math.min(total, batchSize(q.text));
      return { ...at, n, says: lineWords(n, total, orderIn(q.text).word) };
    } catch {
      return { ...at, n: 0, says: 'Its filter no longer reads' };
    }
  });
  const [mine, high] = await Promise.all([Promise.all(own), highWork(ctx, p, reach, places)]);
  return [...mine, ...places.flatMap((x): PlanView[] => (high.has(x.id) ? [{ at: highAt(x.id), name: highName(x.name), n: Math.min(high.get(x.id)!.length, MOST_PLANNED), says: 'Ready, and in no plan' }] : []))];
}

/** The next batch of the view an address names, as its reader sees it; a refusal for one they do not have. */
export async function viewBatch(ctx: AppContext, p: Principal, places: readonly SchedulePlace[], saved: readonly SavedQuery[], at: string): Promise<ViewBatch> {
  const { slug, high } = viewOf(at) ?? {};
  const reach = await reachOf(ctx, p);
  if (high !== undefined) {
    const place = places.find((x) => x.id === high);
    if (!place) throw new HttpError(404, 'that program is not on this page');
    const keys = (await highWork(ctx, p, reach, [place])).get(high) ?? [];
    return { at, name: highName(place.name), query: HIGH_QUERY, total: keys.length, order: 'the highest first', rows: await batchRows(ctx, p, reach, keys.slice(0, MOST_PLANNED)) };
  }
  const q = saved.find((x) => x.slug === slug);
  if (!q) throw new HttpError(404, `you have no saved view ${slug}`);
  const order = orderIn(q.text).word;
  const r = await find(ctx, p, { ...(await freeOf(ctx, p, reach, spacesOf(places), q.text)), limit: Math.min(batchSize(q.text), FIND_LIMIT) }, reach);
  return { at, name: q.name, slug: q.slug, ...(q.space ? { space: q.space } : {}), query: q.text, total: r.total, ...(order ? { order } : {}), rows: await batchRows(ctx, p, reach, r.rows.map((x) => x.key)) };
}

/** Work by key as a batch draws it, in the order given, each with the open work it waits on. */
async function batchRows(ctx: AppContext, p: Principal, reach: Reach, keys: readonly string[]): Promise<BatchRow[]> {
  if (!keys.length) return [];
  const { where, params } = await itemWhere(ctx, p, { keys: [...keys] }, reach);
  const rows = await ctx.dbRead.query<{ key: string; title: string; workspace: string; type: string | null; size: string | null; ready: string; waits: string[] }>(
    `select i.key, i.title, w.slug as workspace, i.labels ->> 'type' as type, i.labels ->> 'size' as size, ${READINESS_SQL} as ready,
            coalesce((select array_agg(o.key order by o.key) from item_links l join items o on o.id = l.target where l.item_id = i.id and l.rel = 'waits-on' and o.class not in ('done', 'parked')), '{}') as waits
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${where.join(' and ')}`,
    params,
  );
  const by = new Map(rows.map((r) => [r.key, r]));
  return keys.flatMap((key): BatchRow[] => {
    const r = by.get(key);
    return r ? [{ key, title: r.title, href: itemHref(r.workspace, key), ...(r.type ? { type: r.type } : {}), ...(r.size ? { size: r.size } : {}), ...(r.ready === 'ready' ? {} : { waits: r.waits }) }] : [];
  });
}

/** What a plan filled from a view could still take from it, as its refresh is told: the view's name, and the next work it finds, up to the view's own limit less what the plan holds. */
export async function viewRoom(ctx: AppContext, p: Principal, saved: readonly SavedQuery[], from: string, spaces: readonly string[], held: number): Promise<{ readonly name: string; readonly limit: number; readonly keys: readonly string[] } | undefined> {
  const q = saved.find((x) => viewAt(x.slug) === from);
  if (!q) return undefined;
  const limit = batchSize(q.text);
  const room = limit - held;
  if (room <= 0) return { name: q.name, limit, keys: [] };
  const reach = await reachOf(ctx, p);
  const r = await find(ctx, p, { ...(await freeOf(ctx, p, reach, spaces, q.text)), limit: Math.min(room, FIND_LIMIT) }, reach);
  return { name: q.name, limit, keys: r.rows.map((x) => x.key) };
}
