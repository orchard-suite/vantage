/**
 * A plan and the work in it (VAN-3211). A plan is an item of the shipped
 * kind `plan`: a name, an owner, a goal in a line, and, when it is a
 * sprint, a start and an end. Its work is every item whose `planned`
 * event names it, in the order a person gave.
 *
 * Who fills one. A draft takes work from anyone who writes both the
 * item's space and the plan's. A running plan is its owner's word that
 * the work starts, so only its owner adds to it, by their own hand, never
 * an agent. A finished plan keeps its history and takes nothing, and neither
 * does one put away until its person brings it back. Leaving a
 * plan asks nobody. An agent working by itself changes no plan (the
 * store refuses its `planned` event, `refuseAgentPlanning`).
 *
 * An epic is never in a plan; its work is. A plan is never in a plan.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findItem, ITEM_KEY, reachOf, requireAuthor, visibleWhere, type Found, type Reach } from './access.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { isOwner, ownerLabels } from './owner.ts';
import { rankBetween, type Place } from './rank.ts';
import type { EventData, ItemState } from './state.ts';
import { stateById } from './store.ts';
import { ASIDE } from './zoom-read.ts';
import { horizonSql } from './item-facts.ts';
import { UNDER_PLANS, type Horizon } from './horizon.ts';

export function isPlan(def: Pick<KindDef, 'base' | 'root'>): boolean {
  return rootOf(def) === 'plan';
}

/** A plan as an event and a line name it: its key and its title, as it stands. */
export const planName = (s: Pick<ItemState, 'key' | 'title'>): string => `${s.key} (${s.title})`;

/**
 * The plan a write names: by its key, or by its name among the plans the
 * caller may see that are not closed, those of `workspaceId` first. A name
 * two plans share is refused with their keys.
 */
export async function planNamed(ctx: AppContext, p: Principal, text: string, workspaceId?: string): Promise<Found> {
  const ref = text.trim();
  if (ITEM_KEY.test(ref.toUpperCase())) {
    const f = await findItem(ctx, p, ref.toUpperCase());
    if (!isPlan(f.kind.definition)) throw badRequest(`${f.item.key} is a ${f.kind.definition.name} item, not a plan; a space's plans are in its Plans list (kind: <space>/plans)`);
    return f;
  }
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.db.query<{ key: string; workspace_id: string }>(
    `select i.key, i.workspace_id from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and k.root = 'plan' and i.class <> 'done' and lower(i.title) = lower($2) and ${vis.sql} order by i.key`,
    [p.orgId, ref, ...vis.params],
  );
  const here = rows.filter((r) => r.workspace_id === workspaceId);
  const named = here.length ? here : rows;
  if (!named.length) throw new HttpError(404, `no open plan is named ${ref}; name one by its key, or make it: {"kind": "<space>/plans", "title": ${JSON.stringify(ref)}}`);
  if (named.length > 1) throw badRequest(`${named.length} plans are named ${ref}: ${named.map((r) => r.key).join(', ')}; name the one you mean by its key`);
  return findItem(ctx, p, named[0]!.key);
}

/** The item a plan change is about: the one it changes, or the one a put is making. */
export type Planning = Pick<ItemState, 'id' | 'key' | 'plan' | 'workspaceId' | 'links'>;

/** What a put's `plan` asks: the plan and a place in it, or null to take the item out. */
export interface PlanInput {
  readonly plan?: string | null | undefined;
  readonly place?: Place | undefined;
  /** The last rank each plan was given in this same act and not yet written, by the plan's id: several items placed last in one act keep the order given. */
  readonly tail?: Map<string, string> | undefined;
}

/** Refuses to plan what never sits in a plan: a plan, and an epic, whose work goes in its place. */
export async function refuseUnplannable(db: Db, def: KindDef, s: Pick<Planning, 'id' | 'key' | 'links'>, plan: string): Promise<void> {
  if (isPlan(def)) throw badRequest(`${s.key} is a plan; a plan holds work, never another plan`);
  if (!s.links.some((l) => l.rel === 'part-of') && (await maybe(db, 'select 1 as x from items where parent_id = $1 limit 1', [s.id]))) {
    throw badRequest(`${s.key} is an epic, and an epic is never in a plan: its work is (VAN-3211). Add its work: {"command": "parent: ${s.key} state: open | plan: ${plan}"}`);
  }
}

/**
 * Puts the item in the plan a put names, at its place there (last, when it
 * names none), or takes it out. It pushes the event it makes onto
 * `events` and answers the words the write's line adds; none when the
 * put names no plan or nothing would change.
 */
export async function planned(tx: Db, ctx: AppContext, p: Principal, def: KindDef, s: Planning, input: PlanInput, events: { id: string; data: EventData }[]): Promise<string[]> {
  if (input.plan === undefined) return [];
  if (input.plan === null || input.plan.trim().toLowerCase() === 'none') {
    if (!s.plan) return [];
    const left = await stateById(tx, s.plan.id);
    const named = left ? planName(left) : 'its plan';
    events.push({ id: s.id, data: { type: 'planned', plan: null, named } });
    return [`out of ${named}`];
  }
  // Read through the write's own transaction: it holds the item's row, and a second connection would wait on it.
  const found = await planNamed({ ...ctx, db: tx, dbRead: tx }, p, input.plan, s.workspaceId);
  requireAuthor(found);
  await refuseUnplannable(tx, def, s, found.item.key);
  // One writer places in a plan at a time, so two adds never take the same rank.
  await tx.query('select 1 from item_rows where id = $1 for update', [found.item.id]);
  const plan = (await stateById(tx, found.item.id)) ?? found.item;
  const named = planName(plan);
  if (plan.class === 'done' || plan.class === 'parked') throw badRequest(`${named} is finished; a finished plan keeps its history and takes no work. Name a plan that is a draft or running`);
  const joins = s.plan?.id !== plan.id;
  if (joins && plan.class === 'in-progress' && !(!p.module && !isAgent(p) && isOwner(plan.owner, p))) {
    const owner = plan.owner ? ((await ownerLabels(tx, [plan.owner])).get(`${plan.owner.kind}:${plan.owner.id}`) ?? 'its owner') : 'nobody';
    throw forbidden(`${named} is running, and a running plan takes work only from its owner's own hand (VAN-3211): ${owner} adds ${s.key} on the plan's page. A draft plan takes it from you`);
  }
  if (!joins && !input.place) return [];
  const peers = await tx.query<{ key: string; rank: string }>('select key, plan_rank as rank from items where plan_id = $1 and id <> $2 order by plan_rank, key', [plan.id, s.id]);
  const place = input.place ?? 'last';
  let at: number;
  if (place === 'first') at = 0;
  else if (place === 'last') at = peers.length;
  else {
    const ref = ('before' in place ? place.before : place.after).trim().toUpperCase();
    const i = peers.findIndex((x) => x.key === ref);
    if (i < 0) throw badRequest(ref === s.key ? `${s.key} cannot be placed beside itself` : `${ref} is not in ${named}; an item is placed beside one in the same plan`);
    at = 'before' in place ? i : i + 1;
  }
  // Already there: the items before it are the ones before the place.
  if (!joins && peers.filter((x) => x.rank < s.plan!.rank).length === at) return [];
  // Placed last after others this same act placed last, it goes after them.
  const pending = at === peers.length ? input.tail?.get(plan.id) : undefined;
  const before = at > 0 ? peers[at - 1]!.rank : '';
  const rank = rankBetween(pending !== undefined && pending > before ? pending : before, peers[at]?.rank ?? null);
  if (at === peers.length) input.tail?.set(plan.id, rank);
  const was = joins && s.plan ? await stateById(tx, s.plan.id) : undefined;
  events.push({ id: s.id, data: { type: 'planned', plan: { id: plan.id, rank }, named, ...(was ? { was: planName(was) } : {}), ...(joins ? (input.place ? { placed: true as const } : {}) : { moved: true as const }) } });
  const where = typeof place === 'string' ? place : 'before' in place ? `before ${place.before.trim().toUpperCase()}` : `after ${place.after.trim().toUpperCase()}`;
  return [`${joins ? 'in' : 'moved in'} ${named}, ${where} of ${peers.length + 1}`];
}

/** Where an item stands in its plan, as its card says it, and how many sprints it was carried out of. */
export interface PlanPlace {
  readonly plan?: {
    readonly key: string;
    readonly title: string;
    readonly state: string;
    /** Its place in the plan's order, from 1, and how many items the plan holds. */
    readonly place: number;
    readonly of: number;
  };
  /** How many plans that ended it was moved on from, unfinished (VAN-3211, Carried work). */
  readonly carried?: number;
  /** Now, next, or later, worked out from its plan (VAN-3211, One when); absent for what is not work. */
  readonly horizon?: Horizon;
}

/**
 * A carry is a `planned` event the hub wrote that names the plan the item
 * left: only a plan that ends by its cadence hands its work on, and a
 * person's own move between plans is theirs, never a carry.
 */
export const CARRIES = `e.type = 'planned' and e.actor_kind = 'system' and e.data ? 'was' and not e.data ? 'moved'`;

/** How many plans each item was carried out of, by id; an item never carried is left out. */
export async function carriedCounts(db: Db, ids: readonly string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; n: number }>(`select e.item_id as id, count(*)::int as n from item_events e where e.item_id = any($1::text[]) and ${CARRIES} group by e.item_id`, [ids]);
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** A carry count as a person reads it. */
export const carriedText = (n: number): string => (n === 1 ? 'carried once' : n === 2 ? 'carried twice' : `carried ${n} times`);

/** The plan an item is in and its place there, when the reader may see the plan, and how many plans it was carried out of. */
export async function planPlace(ctx: AppContext, p: Principal, item: Pick<ItemState, 'id' | 'key' | 'plan'>): Promise<PlanPlace | undefined> {
  const row = await maybe<{ h: Horizon | null; carried: number; plan: { key: string; of: number; place: number } | null }>(
    ctx.dbRead,
    `select ${horizonSql('i')} as h, (select count(*)::int from item_events e where e.item_id = i.id and ${CARRIES}) as carried,
            (select json_build_object('key', pl.key, 'of', (select count(*) from items x where x.plan_id = pl.id),
                                      'place', (select count(*) from items x where x.plan_id = pl.id and (x.plan_rank, x.key) <= ($3::text collate "C", $4::text)))
               from items pl where pl.id = $2) as plan
       from item_rows i where i.id = $1`,
    [item.id, item.plan?.id ?? null, item.plan?.rank ?? null, item.key],
  );
  const { carried, h: horizon, plan: at } = row ?? { carried: 0, h: null, plan: null };
  const found = at ? await findItem(ctx, p, at.key).catch(() => undefined) : undefined;
  const plan = at && found ? { key: at.key, title: found.item.title, state: found.item.state, place: at.place, of: at.of } : undefined;
  return plan || carried || horizon ? { ...(plan ? { plan } : {}), ...(carried ? { carried } : {}), ...(horizon ? { horizon } : {}) } : undefined;
}

/** A plan place as one line of an item's text. */
export const planPlaceLine = (x: NonNullable<PlanPlace['plan']>): string => `${x.place} of ${x.of} in ${x.key} (${x.title}), ${x.state}`;

/** An open plan as a menu names it: drafts first, then the running one. */
export interface PlanChoice {
  readonly key: string;
  readonly title: string;
  readonly state: 'draft' | 'running';
  /** How many items it holds now. */
  readonly items: number;
  /** A sprint's days, where it has them. */
  readonly start?: string;
  readonly end?: string;
  /** A running plan takes work only from its owner's own hand: whether that is the reader. */
  readonly yours: boolean;
}

/** The open plans the reader may see, for a menu that puts work in one: a space's, or those a person owns in any space. */
export async function planChoices(ctx: AppContext, p: Principal, at: { readonly workspaceId: string } | { readonly owner: string }): Promise<readonly PlanChoice[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const which = 'workspaceId' in at ? ['i.workspace_id = $2', at.workspaceId] : ["i.owner_kind = 'user' and i.owner_id = $2", at.owner];
  const rows = await ctx.dbRead.query<{ key: string; title: string; class: string; items: number; start: string | null; end: string | null; yours: boolean }>(
    `select i.key, i.title, i.class, (select count(*)::int from items x where x.plan_id = i.id) as items, i.labels ->> 'start' as start, i.labels ->> 'end' as end,
            (i.owner_kind = 'user' and i.owner_id = $${vis.params.length + 3}) as yours
       from items i join item_kinds k on k.id = i.kind_id
      where i.org_id = $1 and ${which[0]} and k.root = 'plan' and i.class in ('not-started', 'in-progress') and not ${ASIDE} and ${vis.sql}
      order by i.class = 'not-started' desc, coalesce(i.labels ->> 'start', ''), i.key limit 8`,
    [p.orgId, which[1], ...vis.params, p.userId],
  );
  return rows.map((r) => ({ key: r.key, title: r.title, state: r.class === 'in-progress' ? 'running' : 'draft', items: r.items, ...(r.start ? { start: r.start } : {}), ...(r.end ? { end: r.end } : {}), yours: r.yours }));
}

/** An open plan that holds work under an epic, as the roadmap names it. */
export interface HoldingPlan {
  readonly key: string;
  readonly title: string;
  readonly state: 'draft' | 'running';
}

/**
 * The plans that hold an epic's open work, read as a jsonb list inside
 * another query, so a roadmap pays no trip of its own for them (VAN-3211:
 * each epic names the plans that hold its work). `holder` is the SQL for
 * the epic's id there, and `vis` the reader's reach over alias `i`: the
 * running plans first, then drafts, each by its key; a plan put away, or
 * one the reader may not see, is left out.
 */
export function holdingSql(holder: string, vis: string): string {
  return `(select coalesce(jsonb_agg(jsonb_build_object('key', i.key, 'title', i.title, 'state', case when i.class = 'in-progress' then 'running' else 'draft' end) order by i.class, i.key), '[]'::jsonb)
     from items i join item_kinds k on k.id = i.kind_id
    where i.id in (${UNDER_PLANS(holder)})
      and i.class in ('not-started', 'in-progress') and not ${ASIDE} and ${vis})`;
}

/** A plan's open work, `$1` the plan. */
export const OPEN_WORK = "select 1 as x from items where plan_id = $1 and class not in ('done', 'parked') limit 1";

/** Refuses a person's close of a plan that still holds open work: putting it away keeps the work, and nothing is lost. */
export async function refuseOpenClose(tx: Db, plan: Pick<ItemState, 'id' | 'key' | 'title'>): Promise<void> {
  if (await maybe(tx, OPEN_WORK, [plan.id])) throw new HttpError(409, `${plan.key} (${plan.title}) still holds open work, so it is not finished. It finishes by itself when all its work ships. To stop looking at it, put it away (move it to aside): its work stays in it, and one move brings it back`);
}
