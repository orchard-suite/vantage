/**
 * A plan as Orchestrate and its own page draw it (VAN-3211): its work in
 * its order, where each open row stands in the plan's graph (it starts at
 * once, or what it waits on and why), how much agent work it holds, where
 * it was filled from, and when someone last read it against what is true.
 * A plan is filled by hand, from a view, an epic, or picked rows, or by
 * Sprout. Only a person runs one, stops it, puts it away, or brings it back.
 */
import { selfStartDay } from '../tracking/plan-auto.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { userWho, type Who } from '../auth/address.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { findItem, reachOf, visibleWhere, type Found } from '../tracking/access.ts';
import { frontierOf, type WaitOn } from '../tracking/frontier.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { lockedWhile, lockOf } from '../tracking/lock.ts';
import { people } from '../tracking/item-turn.ts';
import { starterNames } from '../tracking/started.ts';
import { hoursText } from '@vantage/layout';
import { sprintCharts, type SprintCharts } from '../tracking/plan-burndown.ts';
import { fitOf, needsOf, type FitItem } from '../tracking/plan-fit.ts';
import { minutesLeft } from '../tracking/plan-likely.ts';
import { buildersLimit } from '../tracking/fuse.ts';
import { ownSaved } from '../tracking/saved-query.ts';
import { dayName, calendarDay, dayOf, nearDay, whenText } from '../day.ts';
import { viewNamed } from './orchestrate-filter.ts';
import { WORK_LIST } from './orchestrate-work-model.ts';
import { HIGH_QUERY, highName, viewOf } from './orchestrate-page-model.ts';
import { checkedWords } from './orchestrate-plans.ts';
import { planRefresh, type PlanRefresh } from './plan-refresh.ts';
import { pressIn, type Press } from '../tracking/start-asks.ts';
import { builderTakes } from '../tracking/go.ts';
import { splitOf, type StartSplit } from './start-words.ts';
import { reviewPageOf } from '../review/read.ts';
import type { ReviewPage } from '../review/contract.ts';
import { itemUrl } from './work-views.ts';
import type { PlanAlong } from './plan-along.ts';
import { alongOf } from './plan-needs.ts';
import { sprintFacts, type SprintFacts } from './sprint-page.ts';

/** What a plan holds that a page draws in one list. */
const PLAN_ROWS = 300;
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
  /** Builder work its reader may not start: whose yes its start waits for, or that they only read it. */
  readonly yes?: string;
  readonly no?: true;
}

/** Where a plan's work was picked from: a view, an epic, or a filter nobody saved. Refresh looks there again. */
export interface PlanSource {
  readonly kind: 'view' | 'epic' | 'query';
  /** The view's or the epic's name. */
  readonly name?: string;
  readonly href?: string;
}

export interface PlanPageModel {
  readonly key: string;
  readonly title: string;
  readonly state: PlanState;
  /** Its space, by name and by slug. */
  readonly space: string;
  readonly slug: string;
  readonly owner?: Who;
  /** Its dates, as a person reads them (Dec 21 to Jan 3), and as its labels keep them. */
  readonly dates?: string;
  readonly start?: string;
  readonly end?: string;
  readonly cadence?: string;
  readonly goal?: string;
  readonly from?: PlanSource;
  /** When its work was last read against what is true, in words, and how much of it shipped or joined since. */
  readonly checked?: { readonly says: string; readonly shipped: number; readonly joined: number };
  /** The day a draft starts by itself, once it is checked that morning (tracking/plan-auto.ts). */
  readonly auto?: { readonly on: string; readonly says: string };
  /** It started by itself: what its check would change waits for its person's answer. */
  readonly ran?: true;
  /** An agent of the hub's holds it (tracking/lock.ts): why, in one sentence. Nothing in it changes or starts until that ends. */
  readonly locked?: string;
  /** The open work: how much can start, how much waits on other work in it, and how much on work outside it. */
  readonly open: { readonly now: number; readonly waits: number; readonly outside: number };
  /** What a press on Start does to its work builders take that nobody started: how much starts, how much waits for a yes and whose, and how much the reader only reads. */
  readonly starting: StartSplit;
  /** Minutes of agent time the open work takes, and how many items of it nobody measured. */
  readonly agent: { readonly minutes: number; readonly unmeasured: number };
  /** While it runs: when it is likely done, today by the hour and else by the day. */
  readonly likely?: string;
  /** While it runs: who started it, `you` for the reader. */
  readonly starter?: string;
  readonly moves: readonly PlanMove[];
  /** The plan's item page, where its history and its fields are. */
  readonly edit: string;
  /** The reader may have it read again against what is true. */
  readonly refreshes?: true;
  /** Someone had it read again: an agent reads it now, or its changes wait to be ticked. */
  readonly refresh?: PlanRefresh;
  /** The list a title typed into Add work makes its item in. */
  readonly adds?: string;
  /** The reader may fill it: a draft they write, or a running plan of their own. */
  readonly fills: boolean;
  /** Unstarted work outside it that some of its work waits behind: a draft's start brings it along, and a running plan takes it in one press (plan-along.ts). */
  readonly along?: PlanAlong;
  /** The plans that run now, one of which it may start in place of. */
  readonly running: readonly { readonly key: string; readonly title: string }[];
  /** What it did, once it closed, with its owner's review of it (review/read.ts). */
  readonly review?: ReviewPage;
  /** A sprint that ran: its burndown and what the sprints before it shipped (tracking/plan-burndown.ts). */
  readonly charts?: SprintCharts;
  /** Its work by group (sprint-page.ts). */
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
  readonly workspace_id: string;
  readonly kind_id: string;
  readonly root: string | null;
  readonly class: string;
  readonly labels: Record<string, unknown>;
  readonly owner_user: string | null;
}

export const ROW_SQL = `select i.key, i.title, w.slug as workspace, i.workspace_id, i.kind_id, k.root, i.class, i.labels, case when i.owner_kind = 'user' then i.owner_id end as owner_user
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

/** A plan's dates: Dec 21 to Jan 3, with the year once, at the end, when it is not this year's. */
export function datesText(start: string, end: string, today: string): string {
  const same = start.slice(0, 4) === end.slice(0, 4);
  return `${calendarDay(start, same ? end : today)} to ${calendarDay(end, today)}`;
}

/** A plan's rows with where each stands in its graph (frontier.ts). */
async function graphOf(ctx: AppContext, p: Principal, f: Found, state: PlanState, rows: readonly PlanRow[]): Promise<readonly PlanRow[]> {
  if (state === 'closed') return rows;
  const g = await frontierOf(ctx, p, f, PLAN_ROWS);
  const now = new Map(g.now.map((x) => [x.row.key, x.own === true]));
  const held = new Map(g.waits.map((x) => [x.row.key, x.set]));
  return rows.map((r): PlanRow => (r.done ? r : held.has(r.key) ? { ...r, starts: 'waits', waits: held.get(r.key)! } : { ...r, starts: now.get(r.key) ? 'own' : now.has(r.key) ? 'now' : 'working' }));
}

/** What a press on Start does to one row its reader may not start: a row whose owner reads its space alone may still ask. */
export function barredOn(press: ReadonlyMap<string, Press>, r: ItemRow, p: Pick<Principal, 'userId'>): Pick<PlanRow, 'yes' | 'no'> {
  const at = r.class === 'done' || r.class === 'parked' || !builderTakes(r.root) ? undefined : press.get(r.workspace_id);
  return !at ? {} : at.reads && r.owner_user !== p.userId ? { no: true } : { yes: at.who };
}

/** A plan's work by group, with its fit and each row's hours: what its page and its one line on Today and an Overview read alike. */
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
  const [graph, press] = await Promise.all([rowsOf(ctx, p, rows, needs).then((r) => graphOf(ctx, p, f, state, r)), state === 'closed' ? new Map<string, Press>() : pressIn(ctx, p, open.filter((o) => builderTakes(o.r.root)).map((o) => o.r.workspace_id))]);
  const sprint = await sprintFacts(ctx, p, item, f.kind.address, state, rows.map((r, i) => ({ row: { ...graph[i]!, ...barredOn(press, r, p) }, root: r.root, class: r.class, ownerUser: r.owner_user, ...(label(r.labels['size']) ? { size: label(r.labels['size'])! } : {}) })), fit, today);
  const roots = new Map(rows.map((r) => [r.key, r.root]));
  // What a builder has, and a start that stands, are nobody's to start again.
  const starting = splitOf(sprint.rows.filter((r) => (r.group === 'ready' || r.group === 'waiting') && builderTakes(roots.get(r.key)) && r.starts !== 'working' && (!r.starting || r.starting.step === 'failed')));
  return { reach, starting, needs: new Map(rows.map((r, i) => [r.key, needs[i]])), fit, state, sprint };
}

/** Where a plan was filled from, by its `from` label: a view that ships, a saved one, an epic, or a filter. */
async function sourceOf(ctx: AppContext, p: Principal, from: string | undefined): Promise<PlanSource | undefined> {
  const [, kind, what] = /^(view|epic|query):([\s\S]+)$/.exec(from ?? '') ?? [];
  if (!what) return undefined;
  if (kind === 'view') {
    const { high } = viewOf(what) ?? {};
    if (high !== undefined) {
      const lane = await maybe<{ name: string }>(ctx.dbRead, 'select name from scopes where org_id = $1 and id = $2', [p.orgId, high]);
      return { kind, ...(lane ? { name: highName(lane.name) } : {}), href: `${WORK_LIST}&program=${encodeURIComponent(high)}&query=${encodeURIComponent(HIGH_QUERY)}` };
    }
    const name = viewNamed(what)?.name ?? (await ownSaved(ctx, p)).find((q) => q.slug === what)?.name;
    return { kind, ...(name ? { name } : {}), href: `${WORK_LIST}&view=${encodeURIComponent(what)}` };
  }
  if (kind === 'epic') {
    const epic = await findItem(ctx, p, what).catch(() => undefined);
    const ws = epic && (await workspaceById(ctx.db, epic.item.workspaceId));
    return { kind, ...(epic && ws ? { name: epic.item.title, href: itemUrl(ws.slug, epic.item.key) } : {}) };
  }
  return { kind: 'query', href: `${WORK_LIST}&query=${encodeURIComponent(what)}` };
}

/** When a plan's work was last read against what is true, and how much of it shipped, or joined it, since. */
async function checkedOn(ctx: AppContext, planId: string, day: string | undefined, today: string): Promise<PlanPageModel['checked']> {
  if (!day) return undefined;
  const [r] = await ctx.dbRead.query<{ at: Date | null; shipped: number; joined: number }>(
    `with read as (select max(e.at) as at from item_events e where e.item_id = $1 and e.type = 'changed' and e.data -> 'labels' ? 'checked')
     select read.at,
            (select count(*)::int from items x where x.plan_id = $1 and x.class = 'done' and x.state_since > coalesce(read.at, $2::date)) as shipped,
            (select count(*)::int from items x where x.plan_id = $1 and x.class not in ('done', 'parked')
               and exists (select 1 from item_events j where j.item_id = x.id and j.type = 'planned' and j.data -> 'plan' ->> 'id' = $1 and not (j.data ? 'moved') and j.at > coalesce(read.at, $2::date))) as joined
       from read`,
    [planId, day],
  );
  return { says: checkedWords(day, r?.at, today), shipped: r?.shipped ?? 0, joined: r?.joined ?? 0 };
}

/** Who started a running plan, read from the go it gave its work (VAN-3211). */
async function starterOf(ctx: AppContext, p: Principal, planId: string): Promise<string | undefined> {
  const [r] = await ctx.dbRead.query<{ by: string }>(`select i.go ->> 'by' as by from items i where i.plan_id = $1 and i.go ->> 'plan' = $1 order by i.go ->> 'at' desc limit 1`, [planId]);
  if (!r) return undefined;
  return r.by === p.userId ? 'you' : (await starterNames(ctx, p.orgId)).get(r.by);
}

/** The plan page's model, for an item of a plan kind. */
export async function planPageOf(ctx: AppContext, p: Principal, f: Found, space: { readonly slug: string; readonly name: string }, today: string = dayOf()): Promise<PlanPageModel> {
  const { item } = f;
  const { reach, needs, state, sprint, starting } = await sprintRead(ctx, p, f, today);
  const start = label(item.labels['start']);
  const end = label(item.labels['end']);
  const vis = visibleWhere(reach, 3);
  const ownerId = item.owner?.kind === 'user' ? item.owner.id : null;
  const author = f.caller.role === 'author' && !f.locked && !p.module;
  const own = ownerId === p.userId;
  const [names, moves, from, checked, lock, [adds], running, limit] = await Promise.all([
    people(ctx, [ownerId]),
    movesOn(ctx, p, f),
    sourceOf(ctx, p, label(item.labels['from'])),
    checkedOn(ctx, item.id, label(item.labels['checked']), today),
    lockOf(ctx.dbRead, p.orgId, item.id),
    ctx.dbRead.query<{ address: string }>(
      `select k.address from item_kinds k where k.org_id = $1 and k.workspace_id = $2 and coalesce(k.root, '') <> all($3::text[]) order by k.root = 'agentic-work' desc nulls last, k.address limit 1`,
      [p.orgId, item.workspaceId, ['plan', 'order', 'goal', 'milestone', 'insight', 'proposal', 'risk', 'task', 'people-work', 'follow-up', 'request', 'unknown']],
    ),
    state === 'draft' || state === 'aside'
      ? ctx.dbRead.query<{ key: string; title: string }>(
          `select i.key, i.title from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and k.root = 'plan' and i.class = 'in-progress' and i.owner_kind = 'user' and i.owner_id = $2 and ${vis.sql} order by i.state_since desc limit 6`,
          [p.orgId, p.userId, ...vis.params],
        )
      : [],
    buildersLimit(ctx.dbRead, p.orgId, item.scope),
  ]);
  const cadence = label(item.labels['cadence']);
  const selfStart = selfStartDay(item);
  const starter = state === 'running' ? await starterOf(ctx, p, item.id) : undefined;
  const refresh = author && state !== 'closed' ? await planRefresh(ctx, p, { id: item.id, key: item.key, from: label(item.labels['from']) }, sprint.rows.filter((r) => r.group !== 'shipped').map((r) => r.key)) : undefined;
  const goal = label(item.labels['goal']);
  const [review, charts] = await Promise.all([reviewPageOf(ctx, p, item, space.slug, today), sprintCharts(ctx, p, item, today)]);
  const open = sprint.rows.filter((r) => r.group !== 'shipped');
  const hours = open.map((r) => needs.get(r.key));
  const waiting = open.filter((r) => r.waits?.length);
  const outside = waiting.filter((r) => r.waits!.some((w) => w.outside)).length;
  const left =
    state === 'running'
      ? minutesLeft(
          open.map((r) => {
            const h = needs.get(r.key);
            return { key: r.key, ...(typeof h === 'number' ? { minutes: h * 60 } : {}), ...(r.spent !== undefined ? { spent: r.spent } : {}), waits: (r.waits ?? []).filter((w) => !w.outside).map((w) => w.name), outside: (r.waits ?? []).filter((w) => w.outside).map((w) => w.name) };
          }),
          limit ?? open.length,
        )
      : undefined;
  // Nothing in a plan an agent holds changes, and only whoever fills it brings work in.
  const along = !lock && ((state === 'draft' && author && moves.includes('run')) || (state === 'running' && own && author)) && outside ? await alongOf(ctx, p, item.id) : undefined;
  const at = left === undefined ? undefined : new Date(Date.now() + left * 60_000);
  const likely = at ? (dayOf(at) === today ? whenText(at, today) : nearDay(dayOf(at), today)) : state === 'running' && sprint.head.likely?.startsWith('Likely done ') ? sprint.head.likely.slice('Likely done '.length) : undefined;
  return {
    key: item.key,
    title: item.title,
    state,
    space: space.name,
    slug: space.slug,
    ...(ownerId ? { owner: userWho(ownerId, names.get(ownerId) ?? 'Someone') } : {}),
    ...(start && end ? { dates: datesText(start, end, today) } : end ? { dates: `to ${calendarDay(end, today)}` } : {}),
    ...(start ? { start } : {}),
    ...(end ? { end } : {}),
    ...(cadence ? { cadence } : {}),
    ...(goal ? { goal } : {}),
    ...(from ? { from } : {}),
    ...(starter ? { starter } : {}),
    ...(checked ? { checked } : {}),
    ...(selfStart ? { auto: { on: selfStart, says: dayName(selfStart) } } : {}),
    ...(state === 'running' && item.auto?.ran ? { ran: true as const } : {}),
    ...(lock ? { locked: lockedWhile(lock, true) } : {}),
    open: { now: open.filter((r) => !r.waits?.length && !(r.starts !== 'working' && (r.yes || r.no))).length, waits: waiting.length - outside, outside },
    starting,
    agent: { minutes: Math.round(hours.reduce<number>((t, h) => t + (h ?? 0), 0) * 60), unmeasured: hours.filter((h) => typeof h !== 'number').length },
    ...(likely ? { likely } : {}),
    ...(author && state !== 'closed' && open.length ? { refreshes: true as const } : {}),
    ...(refresh ? { refresh } : {}),
    moves,
    edit: `${itemUrl(space.slug, item.key)}?as=item`,
    ...(adds ? { adds: adds.address } : {}),
    fills: author && (state === 'draft' || (state === 'running' && own)),
    ...(along ? { along } : {}),
    running: running.filter((r) => r.key !== item.key),
    ...(review ? { review } : {}),
    ...(charts ? { charts } : {}),
    sprint,
  };
}
