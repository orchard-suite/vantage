/**
 * A plan's page (VAN-3211): its work in its order, where each open row
 * stands in the plan's graph (it starts at once, or what it waits on and
 * why), whether it fits, the backlog it fills from, and the plans beside it.
 * A plan is filled by hand: a row is dragged to a new place, a backlog card
 * dragged in or added last, a key or a title typed, or a query run with
 * `| plan:`. Only a person runs one, stops it, puts it away, or brings it back.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { userWho, type Who } from '../auth/address.ts';
import { findItem, reachOf, visibleWhere, type Found } from '../tracking/access.ts';
import { frontierOf, type WaitOn } from '../tracking/frontier.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { people } from '../tracking/item-turn.ts';
import { fitLine, fitOf, hoursText, needsOf, workdays, type FitItem } from '../tracking/plan-fit.ts';
import { addDays } from '../tracking/plan-run.ts';
import { planChoices, planName } from '../tracking/plans.ts';
import { timeSetting } from '../time/settings.ts';
import { calendarDay, dayOf } from '../day.ts';
import { itemUrl } from './work-views.ts';
import { sprintFacts, type SprintFacts } from './sprint-page.ts';

/** The most backlog cards the page draws; the count says how many more there are. */
export const BACKLOG_SHOWN = 30;
/** What a plan holds that a page draws in one list. */
const PLAN_ROWS = 300;
/** Kinds whose items are never in a plan's backlog: they are no work. */
const NOT_WORK = ['plan', 'order', 'goal', 'milestone', 'insight', 'proposal', 'risk'];

/** What its reader may do with a plan: start it, stop it back to a draft, put it away, or bring it back from there or from finished. */
export type PlanMove = 'run' | 'stop' | 'away' | 'back';
/** Where a plan is in its life. One put away keeps its work and is read as a draft is. */
export type PlanState = 'draft' | 'running' | 'closed' | 'aside';

/** One piece of work, as a row of the plan or a card of the backlog. */
export interface PlanRow {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  /** Story, bug, or task, from its `type`. */
  readonly type?: string;
  /** Its domain and feature, once its work names one. */
  readonly feature?: { readonly domain: string; readonly name: string };
  readonly owner?: Who;
  /** Its size in hours, as its kind's finished items of its size took; else its size as written. */
  readonly size?: string;
  readonly done?: true;
  /** A plan's open row, in its graph: it waits on nothing, as a builder's work or as a person's own, it waits, or someone has it already. */
  readonly starts?: 'now' | 'own' | 'waits' | 'working';
  /** What it waits on, each with who set it and why, and whether that work is outside the plan. */
  readonly waits?: readonly WaitOn[];
}

/** A plan of the same list, as a card of the strip. */
export interface PlanCard {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  readonly state: PlanState;
  readonly line: string;
  readonly moves: readonly PlanMove[];
  /** The page is this plan's own. */
  readonly self?: true;
}

export interface PlanPageModel {
  readonly key: string;
  readonly title: string;
  readonly state: PlanState;
  readonly space: string;
  readonly owner?: Who;
  /** Its dates, as a person reads them: Dec 21 to Jan 3. */
  readonly dates?: string;
  readonly cadence?: string;
  readonly goal?: string;
  readonly fit: ReturnType<typeof fitLine>;
  readonly rows: readonly PlanRow[];
  readonly moves: readonly PlanMove[];
  /** The plan's item page, where its name, goal, dates, and cadence are edited. */
  readonly edit: string;
  /** Orchestrate zoomed to it: the board its move sheet reads, so Stop, Swap, and Shelf ask the same way from either page. */
  readonly board: string;
  /** Its graph in one line: how many start at once, how many wait, and how many of those on work outside it. */
  readonly graph?: string;
  /** The reader may have it worked out again: the hub's pass, and the planner job's read. */
  readonly again?: true;
  /** The list a title typed into Add work makes its item in. */
  readonly adds?: string;
  /** The reader may fill it: a draft they write, or a running plan of their own. */
  readonly fills: boolean;
  readonly backlog: { readonly total: number; readonly rows: readonly PlanRow[] };
  readonly plans: readonly PlanCard[];
  /** The open plans of its list, for the picture of the Plan menu. */
  readonly menu: readonly { readonly title: string; readonly state: PlanState }[];
  /** The sprint as its zoom draws it: its header's facts, its rows by group, and its review once closed (sprint-page.ts). */
  readonly sprint: SprintFacts;
}

export const stateOf = (plan: { readonly class: string; readonly state: string }): PlanState => (plan.class === 'in-progress' ? 'running' : plan.class === 'done' || plan.class === 'parked' ? 'closed' : plan.state === 'aside' ? 'aside' : 'draft');
const MOVE_OF: Record<string, PlanMove> = { running: 'run', aside: 'away' };
export const label = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The moves the reader may make on a plan, by the words its page says. */
async function movesOn(ctx: AppContext, p: Principal, f: Found): Promise<PlanMove[]> {
  if (f.locked || p.module) return [];
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return openMoves(f.kind.definition, f.item, f.caller, members).flatMap((m): PlanMove[] => (m.to === 'draft' ? [f.item.class === 'in-progress' ? 'stop' : 'back'] : MOVE_OF[m.to] ? [MOVE_OF[m.to]!] : []));
}

export interface ItemRow {
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly kind_id: string;
  readonly root: string | null;
  readonly class: string;
  readonly labels: Record<string, unknown>;
  readonly owner_user: string | null;
}

export const ROW_SQL = `select i.key, i.title, w.slug as workspace, i.kind_id, k.root, i.class, i.labels, case when i.owner_kind = 'user' then i.owner_id end as owner_user
   from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id`;

/** Rows as the page draws them, with each owner's name and each size in hours. */
export async function rowsOf(ctx: AppContext, p: Principal, rows: readonly ItemRow[], needs: readonly (number | null | undefined)[]): Promise<PlanRow[]> {
  const names = await people(ctx, rows.map((r) => r.owner_user));
  return rows.map((r, i) => {
    const need = needs[i];
    const size = typeof need === 'number' ? `${hoursText(need)} h` : label(r.labels['size']);
    const type = label(r.labels['type']);
    const feature = label(r.labels['feature']);
    const [domain, name] = feature?.includes(' › ') ? feature.split(' › ', 2) : [undefined, undefined];
    return {
      key: r.key,
      title: r.title,
      url: itemUrl(r.workspace, r.key),
      ...(type ? { type } : {}),
      ...(domain && name ? { feature: { domain, name } } : {}),
      ...(r.owner_user ? { owner: userWho(r.owner_user, names.get(r.owner_user) ?? 'Someone') } : {}),
      ...(size ? { size } : {}),
      ...(r.class === 'done' || r.class === 'parked' ? { done: true as const } : {}),
    };
  });
}

export const fitItem = (r: ItemRow): FitItem => ({ kindId: r.kind_id, root: r.root, size: label(r.labels['size']) ?? null, ownerUser: r.owner_user });

/** What a plan of the strip says under its name. */
async function cardLine(ctx: AppContext, orgId: string, plan: { readonly id: string; readonly key: string; readonly title: string; readonly class: string; readonly state: string; readonly labels: Record<string, unknown>; readonly since: string }, owner: string | undefined, today: string): Promise<string> {
  const state = stateOf(plan);
  if (state === 'aside') return 'Put away, with its work in it.';
  if (state === 'draft') return 'Anyone who writes the space fills it. Nothing in it starts.';
  const [n] = await ctx.dbRead.query<{ total: number; shipped: number }>("select count(*)::int as total, count(*) filter (where class = 'done')::int as shipped from items where plan_id = $1", [plan.id]);
  const start = label(plan.labels['start']);
  const end = label(plan.labels['end']);
  if (state === 'running') {
    const setting = await timeSetting(ctx.dbRead, orgId);
    const day = start && end && start <= today ? `Day ${Math.max(1, workdays(setting, start, today).length)} of ${workdays(setting, start, end).length} · ` : '';
    return `${day}${n?.shipped ?? 0} of ${n?.total ?? 0} shipped · each item starts when nothing it waits on is open. Only ${owner === 'you' ? 'you add' : `${owner ?? 'its owner'} adds`} work now.`;
  }
  const closed = dayOf(plan.since);
  const after = end && closed === addDays(end, 1) ? ', the day after its end' : '';
  // What it carried on: the work now in another plan that it handed there when it closed.
  const [moved] = await ctx.dbRead.query<{ n: number; next: string | null }>(
    `select count(*)::int as n, min(p.title) as next from items i join items p on p.id = i.plan_id
      where i.org_id = $1 and i.plan_id <> $2 and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'planned' and e.data ->> 'was' = $3)`,
    [orgId, plan.id, planName(plan)],
  );
  const next = moved?.next;
  return `Finished ${calendarDay(closed, today)}${after} · ${n?.shipped ?? 0} shipped${moved?.n && next ? ` · ${moved.n} moved to ${next}, first.` : '.'}`;
}

/** The plans beside this one in its list: a draft, the one running, and the last closed, this plan standing for its own state. */
async function stripOf(ctx: AppContext, p: Principal, f: Found, today: string): Promise<PlanCard[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const all = await ctx.dbRead.query<{ id: string; key: string; title: string; class: string; state: string; labels: Record<string, unknown>; since: string; workspace: string }>(
    `select i.id, i.key, i.title, i.class, i.state, i.labels, i.state_since::text as since, w.slug as workspace from items i join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.kind_id = $2 and ${vis.sql}
      order by coalesce(i.labels ->> 'start', '9999') desc, i.created_at desc limit 60`,
    [p.orgId, f.item.kindId, ...vis.params],
  );
  const self = (state: PlanState) => all.find((x) => x.id === f.item.id && stateOf(x) === state);
  const of = (state: PlanState) => all.filter((x) => stateOf(x) === state);
  // The next draft is the one that starts first; the last closed is the one closed last.
  const draft = self('draft') ?? of('draft').sort((a, b) => String(a.labels['start'] ?? '9999').localeCompare(String(b.labels['start'] ?? '9999')))[0];
  const closed = self('closed') ?? of('closed').sort((a, b) => b.since.localeCompare(a.since))[0];
  const chosen = [draft, self('running') ?? of('running')[0], closed].filter((x): x is (typeof all)[number] => !!x);
  const owners = await people(ctx, [f.item.owner?.kind === 'user' ? f.item.owner.id : null]);
  const cards: PlanCard[] = [];
  for (const x of chosen) {
    const own = x.id === f.item.id ? f : await findItem(ctx, p, x.key).catch(() => undefined);
    if (!own) continue;
    const ownerId = own.item.owner?.kind === 'user' ? own.item.owner.id : null;
    const name = ownerId === p.userId ? 'you' : ownerId ? (owners.get(ownerId) ?? (await people(ctx, [ownerId])).get(ownerId)) : undefined;
    cards.push({ key: x.key, title: x.title, url: itemUrl(x.workspace, x.key), state: stateOf(x), line: await cardLine(ctx, p.orgId, x, name, today), moves: await movesOn(ctx, p, own), ...(x.id === f.item.id ? { self: true as const } : {}) });
  }
  return cards;
}

/** A plan's dates: Dec 21 to Jan 3, with the year once, at the end, when it is not this year's. */
export function datesText(start: string, end: string, today: string): string {
  const same = start.slice(0, 4) === end.slice(0, 4);
  return `${calendarDay(start, same ? end : today)} to ${calendarDay(end, today)}`;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** A plan's rows with where each stands in its graph, and the graph in one line (frontier.ts). */
async function graphOf(ctx: AppContext, p: Principal, f: Found, state: PlanState, rows: readonly PlanRow[]): Promise<{ readonly rows: readonly PlanRow[]; readonly line?: string }> {
  if (state === 'closed') return { rows };
  const g = await frontierOf(ctx, p, f, PLAN_ROWS);
  const now = new Map(g.now.map((x) => [x.row.key, x.own === true]));
  const built = g.now.filter((x) => !x.own).length;
  const held = new Map(g.waits.map((x) => [x.row.key, x.set]));
  const outside = g.waits.filter((x) => x.set.some((w) => w.outside)).length;
  const starts = state !== 'running' ? count(built, 'starts at once', 'start at once') : count(built, 'can start now', 'can start now');
  const line = now.size + held.size ? [starts, ...(held.size ? [count(held.size, 'waits', 'wait')] : []), ...(outside ? [`${outside} on work outside this plan`] : [])].join(' · ') : undefined;
  return {
    rows: rows.map((r): PlanRow => (r.done ? r : held.has(r.key) ? { ...r, starts: 'waits', waits: held.get(r.key)! } : { ...r, starts: now.get(r.key) ? 'own' : now.has(r.key) ? 'now' : 'working' })),
    ...(line ? { line } : {}),
  };
}

/** A plan's own rows, its fit, its graph, and the sprint its zoom draws: what its page and its one line on Today and an Overview read alike. */
export async function sprintRead(ctx: AppContext, p: Principal, f: Found, today: string = dayOf()) {
  const { item } = f;
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const rows = await ctx.dbRead.query<ItemRow>(`${ROW_SQL} where i.org_id = $1 and i.plan_id = $2 and ${vis.sql} order by i.plan_rank collate "C", i.key limit ${PLAN_ROWS}`, [p.orgId, item.id, ...vis.params]);
  const needs = await needsOf(ctx, p, rows.map(fitItem));
  const open = rows.flatMap((r, i) => (r.class === 'done' || r.class === 'parked' ? [] : [{ r, need: needs[i] }]));
  const start = label(item.labels['start']);
  const end = label(item.labels['end']);
  const fit = await fitOf(ctx, p, { scope: item.scope, ...(start ? { start } : {}), ...(end ? { end } : {}) }, open.map((o) => fitItem(o.r)), today, open.map((o) => o.need));
  const state = stateOf(item);
  const graph = await graphOf(ctx, p, f, state, await rowsOf(ctx, p, rows, needs));
  const sprint = await sprintFacts(ctx, p, item, f.kind.address, state, rows.map((r, i) => ({ row: graph.rows[i]!, root: r.root, class: r.class, ownerUser: r.owner_user, ...(label(r.labels['size']) ? { size: label(r.labels['size'])! } : {}) })), fit, today);
  return { reach, rows, fit, state, graph, sprint };
}

/** The plan page's model, for an item of a plan kind. */
export async function planPageOf(ctx: AppContext, p: Principal, f: Found, space: { readonly slug: string; readonly name: string }, today: string = dayOf()): Promise<PlanPageModel> {
  const { item } = f;
  const { reach, rows, fit, state, graph, sprint } = await sprintRead(ctx, p, f, today);
  const start = label(item.labels['start']);
  const end = label(item.labels['end']);
  const vb = visibleWhere(reach, 4);
  const excluded = [...NOT_WORK];
  const backlogWhere = `i.org_id = $1 and i.workspace_id = $2 and i.plan_id is null and i.class in ('not-started', 'in-progress') and coalesce(k.root, '') <> all($3::text[])
      and not exists (select 1 from item_rows c where c.parent_id = i.id) and ${vb.sql}`;
  const [backlog, [count]] = await Promise.all([
    ctx.dbRead.query<ItemRow>(`${ROW_SQL} where ${backlogWhere} order by i.rank collate "C" nulls last, i.key limit ${BACKLOG_SHOWN}`, [p.orgId, item.workspaceId, excluded, ...vb.params]),
    ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id where ${backlogWhere}`, [p.orgId, item.workspaceId, excluded, ...vb.params]),
  ]);
  const backlogNeeds = await needsOf(ctx, p, backlog.map(fitItem));
  const ownerId = item.owner?.kind === 'user' ? item.owner.id : null;
  const ownerName = ownerId ? (await people(ctx, [ownerId])).get(ownerId) : undefined;
  const moves = await movesOn(ctx, p, f);
  const author = f.caller.role === 'author' && !f.locked && !p.module;
  const own = ownerId === p.userId;
  const plans = await stripOf(ctx, p, f, today);
  const menu = (await planChoices(ctx, p, { workspaceId: item.workspaceId })).map((c) => ({ title: c.title, state: c.state }));
  const [adds] = await ctx.dbRead.query<{ address: string }>(
    `select k.address from item_kinds k where k.org_id = $1 and k.workspace_id = $2 and coalesce(k.root, '') <> all($3::text[]) order by k.root = 'agentic-work' desc nulls last, k.address limit 1`,
    [p.orgId, item.workspaceId, [...NOT_WORK, 'task', 'people-work', 'follow-up', 'request', 'unknown']],
  );
  const cadence = label(item.labels['cadence']);
  const goal = label(item.labels['goal']);
  return {
    key: item.key,
    title: item.title,
    state,
    space: space.name,
    ...(ownerId ? { owner: userWho(ownerId, ownerName ?? 'Someone') } : {}),
    ...(start && end ? { dates: datesText(start, end, today) } : end ? { dates: `to ${calendarDay(end, today)}` } : {}),
    ...(cadence ? { cadence } : {}),
    ...(goal ? { goal } : {}),
    fit: state === 'closed' ? { head: 'Finished', hours: `${rows.filter((r) => r.class === 'done').length} of ${rows.length} shipped` } : fitLine(fit),
    rows: graph.rows,
    ...(graph.line ? { graph: graph.line } : {}),
    ...(author && state !== 'closed' ? { again: true as const } : {}),
    moves,
    edit: `${itemUrl(space.slug, item.key)}?as=item`,
    board: `/w/${encodeURIComponent(space.slug)}/orchestrate?look=epics&at=${encodeURIComponent(item.key)}`,
    ...(adds ? { adds: adds.address } : {}),
    fills: author && (state === 'draft' || (state === 'running' && own)),
    backlog: { total: count?.n ?? 0, rows: await rowsOf(ctx, p, backlog, backlogNeeds) },
    plans,
    menu,
    sprint,
  };
}
