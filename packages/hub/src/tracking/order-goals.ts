/**
 * The items of an order as its check reads them (VAN-5049): one statement
 * for the items with what holds each, who works it, and what became of its
 * last start, then its place in the lineup and who moves it next.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { WAITS } from './facts.ts';
import type { Limit } from './fuse.ts';
import { kindById, type KindDef } from './kinds.ts';
import { placesIn, streamKinds, type Place } from './next.ts';
import { NUDGE_MINUTES, ORDER_ITEMS, START_LIVE } from './order-items.ts';
import { listOf } from './order-lists.ts';
import { standsOf, type Stand } from './order-stands.ts';
import type { ItemState } from './state.ts';
import { WAKE_HELD } from './wake-hold.ts';

/** A part of an item, with its kind's states of class done. */
interface Part {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly doneStates: readonly string[];
  /** A run or a person holds it now. */
  readonly held: boolean;
  /** An open question on it waits on a person. */
  readonly asked: boolean;
}

/** An item as the check reads it. */
export interface Goal {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly held: boolean;
  /** It, or an open part of it, is held: someone works it now. */
  readonly busy: boolean;
  readonly asked: boolean;
  readonly waits: boolean;
  /** The run that last claimed it. */
  readonly run: string | null;
  /** The order started it after a person or an agent last moved it, and no run on it or a part of it let go since; its proof moving it says nothing of that. On a person's machine a start that nothing took up holds for `NUDGE_MINUTES`, and past them only while its conversation is live. */
  readonly ordered: boolean;
  /** Why the order could not start it: it waits for its person to press Start again. */
  readonly broke?: string;
  /** The order started it once, and a run on it or a part of it let go since. */
  readonly lapsed: boolean;
  /** The order started it, and a run on it or a part of it let go less than `NUDGE_MINUTES` ago: the next run may be taking it up. A builder whose turn ended, or whose machine cut it off (`rested`, `restarted`), settles at once: nothing else is on its way. */
  readonly settling: boolean;
  /** How many times the order started it since the work last gained something (a line met, a link such as new code, an answer, a wait that ended, a move, or its person's press on Start), less each start its machine cut off by starting again. */
  readonly tries: number;
  /** The session that waited on it resumes it (ORC-1021): it is still its waiter, or a wake holds it for that session. */
  readonly resumes: boolean;
  /** Its parts, so a part that ships is the order's news. */
  readonly parts: readonly Part[];
  /** Its kind's states of class done: a move between two of them is no news. */
  readonly doneStates: readonly string[];
  /** Its person paused it (order-lists.ts): it starts only when they start it again. */
  readonly paused: boolean;
  /** Why a fuse holds it now: builders at once, or spend (VAN-3200); the hub starts it once the fuse lets go. */
  readonly fused: string | null;
  /** The limit behind `fused`. */
  readonly limit?: Limit;
  /** Its scope, else its workspace's: where the builder limit counts it. */
  readonly scope: string | null;
  /** Where it stands in its program's lineup (VAN-5055); none for an item in no initiative. */
  readonly place?: Place;
  /** Who moves it next, or each item at the end of what it waits on (order-stands.ts); none for an item closed. */
  readonly stands: readonly Stand[];
}

export const closed = (g: Pick<Goal, 'class'>): boolean => g.class === 'done' || g.class === 'parked';
/**
 * Under way: someone holds it or a part of it, or the order started it and
 * no run let go since, or one let go a moment ago. Its state says nothing
 * of that: an item its proof keeps in progress, or one handed to agents,
 * with nobody on it, is not under way, and the order starts it again. A
 * item the session that waited on it resumes is under way: the order never
 * starts a second worker beside it.
 */
export const started = (g: Goal): boolean => g.busy || g.ordered || g.settling || g.resumes;
export const named = (g: Pick<Goal, 'key' | 'title'>): string => `${g.key} (${g.title})`;
/** Only the hub moves it now: it, or every item at the end of its waits, waits on proof the hub reads. A worker started on it would find nothing to do. */
export const onProof = (g: Goal): boolean => !g.asked && g.stands.length > 0 && g.stands.every((s) => s.hub);

type GoalRow = Omit<Goal, 'doneStates' | 'paused' | 'fused' | 'limit' | 'broke' | 'place' | 'stands'> & { readonly kind_id: string; readonly state: string; readonly org_id: string; readonly planned: boolean; readonly broke: string | null };

/** The order's items in the order they were linked, a plan's in the order its person gave (with no lineup place, so that order holds), each with whether it rests, its kind's done states, what its person said of it, and who moves it next as told to the order's person. An item its person started past its wait no longer waits (VAN-3211). */
export async function goalsOf(ctx: AppContext, db: Db, order: Pick<ItemState, 'id' | 'labels'>, person: string | null, failed: ReadonlyMap<string, string>, machine: boolean): Promise<Goal[]> {
  const orderId = order.id;
  const past = listOf(order.labels, 'past');
  const paused = listOf(order.labels, 'paused');
  const rows = await db.query<GoalRow>(
    `select i.id, i.key, i.title, i.class, i.kind_id, i.state, i.org_id, coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as scope,
            coalesce(s.at > greatest(coalesce((select max(m.position) from item_events m where m.item_id = i.id and m.type = 'moved' and m.actor_kind <> 'system'), 0), coalesce(g.at, 0), coalesce(v.at, 0)) and (not $2::boolean or s.time > now() - make_interval(mins => ${NUDGE_MINUTES}) or ${START_LIVE}), false) as ordered,
            coalesce(s.at < g.at, false) as lapsed,
            coalesce(s.at < g.at and g.at > coalesce(v.at, 0) and coalesce(g.how, '') not in ('rested', 'restarted') and g.time > now() - make_interval(mins => ${NUDGE_MINUTES}), false) as settling,
            -- A start its machine cut off by starting again is the machine's, so it is no try.
            greatest(0, (select count(*)::int from item_events t where t.item_id = $1 and t.type = 'told' and t.data -> 'started' ? i.id and t.position > greatest(coalesce(gain.at, 0), coalesce(case when v.failed is null then v.at end, 0)))
                      - (select count(*)::int from item_events r where r.item_id = i.id and r.type = 'released' and r.data ->> 'how' = 'restarted' and r.position > greatest(coalesce(gain.at, 0), coalesce(case when v.failed is null then v.at end, 0)))) as tries,
            case when v.at > greatest(coalesce(s.at, 0), coalesce(g.at, 0)) then v.failed end as broke,
            (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'key', p.key, 'title', p.title,
                       'held', p.class <> 'done' and (p.holders <> '[]'::jsonb or (p.claim_until is not null and p.claim_until > now())),
                       'asked', p.class not in ('done', 'parked') and jsonb_array_length(p.questions) > 0,
                       'doneStates', (select coalesce(jsonb_agg(st ->> 'id'), '[]'::jsonb) from item_kinds pk, jsonb_array_elements(pk.definition -> 'states') st where pk.id = p.kind_id and st ->> 'class' = 'done'))), '[]'::jsonb)
               from item_links pl join items p on p.id = pl.item_id where pl.rel = 'part-of' and pl.target = i.id) as parts,
            (i.holders <> '[]'::jsonb or (i.claim_until is not null and i.claim_until > now())) as held,
            (i.waiter is not null or ${WAKE_HELD}) as resumes,
            jsonb_array_length(i.questions) > 0 as asked,
            ${WAITS} as waits,
            (select c.data ->> 'run' from item_events c where c.item_id = i.id and c.type = 'claimed' order by c.position desc limit 1) as run,
            gl.rank <> '' as planned
       from ${ORDER_ITEMS} gl join items i on i.id = gl.item_id
       left join lateral (select t.position as at, t.at as time from item_events t where t.item_id = $1 and t.type = 'told' and t.data -> 'started' ? i.id order by t.position desc limit 1) s on true
       -- What ended that start before a run took it up: it failed, or its person pressed Start again.
       left join lateral (select t.position as at, t.data -> 'failed' ->> i.id as failed from item_events t where t.item_id = $1 and t.type = 'told' and (t.data -> 'failed' ? i.id or t.data -> 'again' ? i.id) order by t.position desc limit 1) v on true
       -- The last time a run on the goal or a part of it let go.
       left join lateral (select r.position as at, r.at as time, r.data ->> 'how' as how from item_events r
                           where (r.item_id = i.id or r.item_id in (select pl.item_id from item_links pl where pl.rel = 'part-of' and pl.target = i.id))
                             and r.type in ('released', 'run-ended')
                           order by r.position desc limit 1) g on true
       left join lateral (select max(n.position) as at from item_events n
                           where (n.item_id = i.id or n.item_id in (select pl.item_id from item_links pl where pl.rel = 'part-of' and pl.target = i.id))
                             and (n.type in ('ticked', 'linked', 'answered', 'waited', 'attached') or (n.type = 'moved' and n.actor_kind <> 'system'))) gain on true
      where gl.order_id = $1
      order by gl.ord, gl.rank collate "C", i.key`,
    [orderId, machine],
  );
  const defs = new Map<string, KindDef | undefined>();
  const places = rows.length ? await placesIn(db, rows[0]!.org_id, await streamKinds(db, rows[0]!.org_id), rows.map((r) => r.id)) : new Map<string, Place>();
  const stands = rows.length ? await standsOf(ctx, rows[0]!.org_id, person, rows.filter((r) => !closed(r)).map((r) => r.id)) : new Map<string, Stand[]>();
  const goals: Goal[] = [];
  for (const r of rows) {
    if (!defs.has(r.kind_id)) defs.set(r.kind_id, (await kindById(db, r.kind_id))?.definition);
    const def = defs.get(r.kind_id);
    const busy = r.held || r.parts.some((x) => x.held);
    goals.push({ id: r.id, key: r.key, title: r.title, class: r.class, held: r.held, fused: null, scope: r.scope, busy, asked: r.asked, waits: r.waits && !past.has(r.key), run: r.run, ordered: r.ordered && !failed.has(r.id), ...(failed.get(r.id) ?? r.broke ? { broke: failed.get(r.id) ?? r.broke! } : {}), lapsed: r.lapsed, settling: r.settling, tries: r.tries, resumes: r.resumes, parts: r.parts, doneStates: def ? def.states.filter((x) => x.class === 'done').map((x) => x.id) : [], paused: paused.has(r.key), stands: stands.get(r.id) ?? [], ...(places.get(r.id) && !r.planned ? { place: places.get(r.id)! } : {}) });
  }
  return goals;
}
