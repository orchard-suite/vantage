/**
 * Putting work off to a day (VAN-3211). A person picks the day, and that
 * pick is their yes: the work goes in a plan that is read again that
 * morning and then starts by itself (plan-auto.ts).
 *
 * Which plan. Each person has one for a day, named for it, and it holds
 * everything they put off to that day. Another plan that starts that day
 * takes the work only when they pick it, and the work then starts as that
 * plan does. The pick comes filled in: the plan this work unblocks, when it
 * starts that day, else the day's own.
 *
 * Work in a plan already stays there, since that plan says when it starts.
 * Work in the person's own plan for a day moves to the new day.
 */
import type { AppContext } from '../context.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { isMine } from '../web/library.ts';
import type { Principal } from '../auth/principal.ts';
import { dayName, dayOf, weekDay } from '../day.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { noStart, startReach, whoStarts } from '../starters.ts';
import { findItem, requireAuthor, type Found } from './access.ts';
import { epicWork } from './epic-work.ts';
import { refuseAgentPlanning } from './filing.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { builderTakes } from './go.ts';
import { kindById } from './kinds.ts';
import { selfStartDay, type PutOffFrom, type SelfStartEvent } from './plan-auto.ts';
import { isPlan, planName } from './plans.ts';
import { addDays } from './plan-run.ts';
import { kindToFile } from './projects.ts';
import type { ItemState } from './state.ts';
import { append, stateById } from './store.ts';
import { actorOf, put, type WriteAnswer } from './write.ts';
import { ASIDE } from './zoom-read.ts';

/** The day a person picked, and the plan: a plan's key, `new`, or none for the day's own. */
export interface DayPick {
  readonly on: string;
  readonly plan?: string | undefined;
}

/** What a pick of the day's own plan, and of a new one, is sent as. */
export const DAY_PLAN = 'day';
export const NEW_PLAN = 'new';

/** One plan the work may go in. */
export interface DayChoice {
  /** What a pick sends: a plan's key, `day`, or `new`. */
  readonly value: string;
  readonly title: string;
  readonly line?: string;
  /** Its person starts it: it does not start by itself. */
  readonly asks?: true;
}

/** What picking a day offers: the day in words, and the plans the work may go in, the first the day's own. */
export interface DayOffer {
  readonly on: string;
  /** Monday */
  readonly weekday: string;
  /** Mon, Jan 4 */
  readonly says: string;
  /** The earliest day it takes. */
  readonly first: string;
  readonly plans: readonly DayChoice[];
  /** The one filled in. */
  readonly pick: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The next working day: what the picker opens on. */
export function nextWorkday(today: string = dayOf()): string {
  let day = addDays(today, 1);
  while ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) day = addDays(day, 1);
  return day;
}

/** The day, checked: a real one, after today. */
function dayAhead(on: string): string {
  const day = on.trim();
  if (!DAY.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`)) || addDays(day, 0) !== day) throw badRequest(`a start day is a day as YYYY-MM-DD, such as ${nextWorkday()}`);
  if (day <= dayOf()) throw badRequest(`${day} is not ahead of today, ${dayOf()}. Start it now, or pick a later day`);
  return day;
}

interface DayRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly n: number;
  /** The person's own plan for the day. */
  readonly own: boolean;
  /** It starts by itself. */
  readonly auto: boolean;
}

/** The plans that start on the day and that the person may add to, their own for the day first. */
async function plansOn(db: Db, p: Principal, day: string): Promise<DayRow[]> {
  const writes = (await accessibleWorkspaces(db, p)).filter((w) => w.role === 'author').map((w) => w.id);
  return db.query<DayRow>(
    `select i.id, i.key, i.title, (select count(*)::int from items x where x.plan_id = i.id and x.class not in ('done', 'parked')) as n,
            coalesce(i.auto ? 'day' and i.auto ->> 'by' = $4, false) as own, i.auto is not null as auto
       from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'plan' and i.class = 'not-started' and i.labels ->> 'start' = $2 and i.workspace_id = any($3::text[]) and not ${ASIDE}
        and (i.auto is null or not (i.auto ? 'day') or i.auto ->> 'by' = $4)
      order by own desc, i.title, i.key`,
    [p.orgId, day, writes, p.userId],
  );
}

const items = (n: number): string => `${n} ${n === 1 ? 'item' : 'items'}`;

/** What picking a day for an item offers; `unblocks` is the plan that holds the work it frees, by id, where the caller knows one. */
export async function dayOffer(ctx: AppContext, p: Principal, f: Found, on: string, card: boolean): Promise<DayOffer> {
  const day = dayAhead(on);
  const [rows, freed] = await Promise.all([plansOn(ctx.dbRead, p, day), freedPlans(ctx.dbRead, f.item, card)]);
  const own = rows.find((r) => r.own);
  const others = rows.filter((r) => r.id !== own?.id);
  const freedOne = others.find((r) => freed.has(r.id));
  const weekday = dayName(day).split(',')[0]!;
  return {
    on: day,
    weekday,
    says: weekDay(day),
    first: addDays(dayOf(), 1),
    plans: [
      { value: DAY_PLAN, title: own?.title ?? dayName(day), line: own?.n ? `${items(own.n)} you put off to this day` : 'The work you put off to this day' },
      // A plan with only dates on it asks its person that day; one that starts by itself does not.
      ...others.map((r) => ({ value: r.key, title: r.title, line: `${items(r.n)}, ${r.auto ? 'starts this day' : 'starts this day when you press Start'}`, ...(r.auto ? {} : { asks: true as const }) })),
      { value: NEW_PLAN, title: 'A new plan' },
    ],
    pick: freedOne?.key ?? DAY_PLAN,
  };
}

/** The plans of the work this item frees: of the items that wait on it, or, for a Start card's work, of the item the card sits on. */
async function freedPlans(db: Db, item: Pick<ItemState, 'id' | 'plan'>, card: boolean): Promise<Set<string>> {
  if (card) return new Set(item.plan ? [item.plan.id] : []);
  const rows = await db.query<{ plan_id: string }>("select distinct w.plan_id from item_links l join items w on w.id = l.item_id where l.target = $1 and l.rel = 'waits-on' and w.plan_id is not null and w.class not in ('done', 'parked')", [item.id]);
  return new Set(rows.map((r) => r.plan_id));
}

/** The open plan an item is in, when it is in one. */
export async function openPlanOf(db: Db, s: Pick<ItemState, 'plan'>): Promise<ItemState | undefined> {
  const plan = s.plan ? await stateById(db, s.plan.id) : undefined;
  return plan && (plan.class === 'not-started' || plan.class === 'in-progress') ? plan : undefined;
}

/** Whether a plan is this person's own for a day, and waits for it: work in it moves to another day with one press. */
export const ownDayPlan = (plan: ItemState | undefined, userId: string): plan is ItemState => !!plan && !!plan.auto?.day && plan.auto.by === userId && selfStartDay(plan) !== undefined;

/** Marks a plan, or an item in one, as `data` says, as the caller. */
async function mark(ctx: AppContext, p: Principal, id: string, data: SelfStartEvent, answer: (s: ItemState) => string): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [id]);
    const s = await stateById(tx, id, true);
    const kind = s && (await kindById(tx, s.kindId));
    if (!s || !kind) return;
    const members = await membersOf(tx, s.orgId, kind.definition);
    await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data, actor: actorOf(p), key: undefined, answer: answer(s), named: (x) => namedBy(kind.definition, x, members) });
  });
}

/** Makes a plan for the day in the person's own space, empty, which starts by itself. */
async function makePlan(ctx: AppContext, p: Principal, title: string, day: string, own: boolean, key: string | undefined): Promise<string> {
  const space = (await accessibleWorkspaces(ctx.db, p)).find((w) => w.role === 'author' && isMine(w, p.userId));
  const list = space && (await kindToFile(ctx, p, `${space.slug}/plans`));
  if (!list || !isPlan(list.definition)) throw new HttpError(409, 'you have no space of your own to keep a plan in, so it takes no day yet. Start it now, or put it in a plan with a start day');
  const made = (await put(ctx, p, { kind: list.address, title, labels: { start: day }, owner: 'me', byHub: true }, key ? `${key}:plan` : undefined)).key;
  const id = (await maybe<{ id: string }>(ctx.db, 'select id from items where org_id = $1 and key = $2', [p.orgId, made]))!.id;
  await mark(ctx, p, id, { type: 'self-start', by: p.userId, ...(own ? { day: true as const } : {}) }, (s) => `${s.key} starts by itself on ${day}, once it is checked that morning`);
  return made;
}

/** Refuses a pick no plan can take, before anything is written for it. */
export async function checkPick(ctx: AppContext, p: Principal, pick: DayPick): Promise<void> {
  const day = dayAhead(pick.on);
  if (pick.plan !== NEW_PLAN) await standingPlan(ctx, p, pick, day);
}

/** The plan a pick names among those that stand, by key; none when it is the day's own and there is none yet. */
async function standingPlan(ctx: AppContext, p: Principal, pick: DayPick, day: string): Promise<string | undefined> {
  const rows = await plansOn(ctx.db, p, day);
  if (pick.plan === undefined || pick.plan === DAY_PLAN) return rows.find((r) => r.own)?.key;
  const named = pick.plan.trim().toUpperCase();
  const row = rows.find((r) => r.key === named);
  if (!row) throw new HttpError(409, `${named} is not a plan that starts on ${day} and that you may add to. The plans that are: ${rows.map((r) => `${r.key} (${r.title})`).join(', ') || 'none'}`);
  return row.key;
}

/** The plan a pick names, by key, made where there is none yet. */
async function pickedPlan(ctx: AppContext, p: Principal, pick: DayPick, day: string, title: string, key: string | undefined): Promise<string> {
  if (pick.plan === NEW_PLAN) return makePlan(ctx, p, title, day, false, key);
  return (await standingPlan(ctx, p, pick, day)) ?? makePlan(ctx, p, dayName(day), day, true, key);
}

/** Refuses a day for what takes none: work no builder takes, work that is over or under way, and work another plan holds. */
async function refuseDay(ctx: AppContext, p: Principal, f: Found): Promise<ItemState | undefined> {
  const s = f.item;
  await refuseAgentPlanning(ctx.db, p.orgId, actorOf(p));
  if (!builderTakes(f.kind.definition.root)) throw badRequest(`${s.key} is a ${f.kind.definition.name} item: no agent starts it, so it takes no start day`);
  requireAuthor(f);
  if (s.class === 'done' || s.class === 'parked') throw badRequest(`${s.key} is ${s.class === 'done' ? 'done' : 'parked'}, so it takes no start day`);
  if (!(await startReach(ctx.db, p.userId, [s.id])).size) throw forbidden(noStart(s.key, (await whoStarts(ctx.db, [s.workspaceId])).get(s.workspaceId)));
  if (s.go && !s.go.paused && s.go.held !== 'right') throw new HttpError(409, `${s.key} is started already. Stop it first, then pick a day`);
  const plan = await openPlanOf(ctx.db, s);
  if (plan && !ownDayPlan(plan, p.userId)) throw new HttpError(409, `${s.key} is in ${planName(plan)} already, and that plan says when it starts. Change the plan's start day, or take ${s.key} out of it first`);
  return plan;
}

/**
 * Puts an item off to a day: it goes in the plan picked and starts with it.
 * An epic is never in a plan, so its open work goes in its place. `from` is
 * what the Start card it came from said of it.
 */
export async function putOff(ctx: AppContext, p: Principal, ref: string, pick: DayPick, key: string | undefined, from?: PutOffFrom): Promise<WriteAnswer> {
  const day = dayAhead(pick.on);
  const f = await findItem(ctx, p, ref);
  const s = f.item;
  const was = await refuseDay(ctx, p, f);
  const parts = (await epicWork(ctx.db, s.id)).filter((w) => !w.carried);
  const plan = await pickedPlan(ctx, p, pick, day, s.title, key);
  const to = (await stateById(ctx.db, (await findItem(ctx, p, plan)).item.id))!;
  if (was?.id === to.id) return { status: 'unchanged', line: `unchanged: ${s.key} starts on ${weekDay(day)} already, in ${planName(to)}`, key: s.key };
  const work = parts.length ? parts.map((w) => w.key) : [s.key];
  for (const k of work) await put(ctx, p, { item: k, plan }, key ? `${key}:in:${k}` : undefined);
  if (from) await mark(ctx, p, s.id, { type: 'self-start', by: p.userId, from }, (x) => `${x.key} starts when its plan does`);
  if (was) await closeEmpty(ctx, p, was);
  ctx.log.info('start.put-off', { item: s.key, day, plan, items: work.length });
  const what = parts.length ? `the ${items(parts.length)} of ${s.key} (${s.title})` : `${s.key} (${s.title})`;
  const starts = to.auto ? `${parts.length > 1 ? 'start by themselves' : 'starts by itself'} on ${weekDay(day)}, once checked that morning` : `${parts.length > 1 ? 'start' : 'starts'} on ${weekDay(day)} when its plan is run`;
  return { status: 'done', line: `${what} ${starts}, in ${planName(to)}`, key: s.key };
}

/** Closes a person's plan for a day once its last work moved to another: an empty one has nothing to start. */
async function closeEmpty(ctx: AppContext, p: Principal, plan: ItemState): Promise<void> {
  await itemTransaction(ctx.db, async (tx) => {
    await lockItems(tx, [plan.id]);
    const s = await stateById(tx, plan.id, true);
    const kind = s && (await kindById(tx, s.kindId));
    if (!s || !kind || s.class !== 'not-started' || (await maybe(tx, 'select 1 as x from items where plan_id = $1 limit 1', [s.id]))) return;
    const to = kind.definition.moves.find((m) => m.from === s.state && kind.definition.states.find((x) => x.id === m.to)?.class === 'done')?.to;
    if (!to) return;
    const members = await membersOf(tx, s.orgId, kind.definition);
    const note = 'Its work moved to another day, so nothing was left in it.';
    await append(tx, { orgId: s.orgId, itemId: s.id, before: s, data: { type: 'moved', from: s.state, to, class: 'done', note }, actor: actorOf(p), key: undefined, answer: `${s.key} closed: ${note}`, named: (x) => namedBy(kind.definition, x, members) });
  });
}
