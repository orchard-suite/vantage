/**
 * Where a start stands before its builder takes the item: opening on its
 * machine, for the first time or again with why the last turn stopped, in
 * line behind a full limit, waiting for its machine to wake, or failed,
 * with why. It is worked out on read, never stored, from what
 * the start itself wrote, so it holds from the moment a person's press is
 * saved and is gone once a run holds the item:
 *
 * - The conversation a Start opened on the item says its machine, and
 *   whether that machine is away.
 * - The order that carries the item says the rest. Its `held` label names
 *   the items a full limit holds, in the order they start; its newest
 *   mark on the item says the check started it (`started`), could not
 *   (`failed`), or that a person pressed Start on it again (`again`).
 *   With no mark yet, the check has not run since the press, so the two
 *   limits are read here: a press past a full one is in line at once.
 */
import type { Starting } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { WAITS } from './facts.ts';
import { reached } from './budget.ts';
import { buildersStanding, type Limit } from './fuse.ts';
import { machineOf } from './order-acts.ts';
import { NOT_BUILDERS, NUDGE_MINUTES, ORDER_ITEMS, WALK_IN, WALK_IN_YES } from './order-items.ts';
import { listOf } from './order-lists.ts';
import { OPEN_ORDER } from './order-measures.ts';
import { MACHINE, seatOf } from './order.ts';
import { stopWords, type Ending } from './stop-words.ts';
import type { ItemState, LabelValue, Owner } from './state.ts';

/** One item a full limit holds: which limit, as `spend` or `builders/<scope>`. */
export interface Held {
  readonly key: string;
  readonly limit: Limit;
}

/** The items an order's `held` label names, in the order they start, as `KEY:limit,KEY:limit`. */
export function heldOf(labels: ItemState['labels']): Held[] {
  const v = labels['held'];
  if (typeof v !== 'string') return [];
  return v.split(',').flatMap((part) => {
    const at = part.indexOf(':');
    return at > 0 ? [{ key: part.slice(0, at), limit: part.slice(at + 1) as Limit }] : [];
  });
}

/** The label that names the items a full limit holds; none when it holds none. */
export const heldLabel = (held: readonly Held[]): string | null => held.map((h) => `${h.key}:${h.limit}`).join(',') || null;

/**
 * SQL for the line behind a full limit, over the open orders (aliased `o`):
 * the start a person pressed last goes first (VAN-3211), so an order stands
 * by the last press in it, else by when it was written. The check starts
 * items in this order, and a page counts places in it.
 */
export const LINE_ORDER = "coalesce((select max(ln.at) from item_events ln where ln.item_id = o.id and ln.type = 'told' and ln.data ? 'again'), o.created_at) desc, o.id";

/** One item's start, and the id of the order that carries it when one does. */
export interface ItemStart {
  readonly starting: Starting;
  readonly order?: string;
}

/** No run took the item up or let go of it since `at`. */
const untouched = (at: string): string => `not exists (select 1 from item_events x where x.item_id = i.id and x.type in ('claimed', 'released', 'run-ended') and x.at > ${at})`;

interface OpenedRow {
  readonly id: string;
  readonly host: string;
  readonly away: boolean;
  /** Nothing took the item up since it opened. */
  readonly untouched: boolean;
}

interface CarriedRow {
  /** The order's id. */
  readonly id: string;
  readonly item: string;
  readonly item_key: string;
  readonly scope: string | null;
  readonly labels: Record<string, LabelValue>;
  readonly org_id: string;
  readonly owner_kind: Owner['kind'] | null;
  readonly owner_id: string | null;
  readonly waits: boolean;
  readonly mark: 'started' | 'failed' | 'again' | null;
  readonly why: string | null;
  /** The mark, or the order itself, is new enough for its machine to still be on its way. */
  readonly fresh: boolean;
  /** Nothing took the item up since the mark. */
  readonly untouched: boolean;
  /** How the item's last builder left it, when it left it unfinished moments ago and nothing took the item up since. */
  readonly ending: Ending | null;
}

/**
 * Where each of these items' starts stands, by item id; an item nobody
 * started, one a run or a person holds, and one that asks a question have
 * none. One statement reads the conversations and one the orders, sent as
 * one trip, whatever the number of items.
 */
export async function startingOf(ctx: AppContext, db: Db, orgId: string, itemIds: readonly string[]): Promise<Map<string, ItemStart>> {
  const out = new Map<string, ItemStart>();
  if (!itemIds.length) return out;
  const FREE = "i.class in ('not-started', 'in-progress') and i.holders = '[]'::jsonb and (i.claim_until is null or i.claim_until <= now()) and jsonb_array_length(i.questions) = 0";
  const [opened, carried] = await Promise.all([
    db.query<OpenedRow>(
      `select distinct on (i.id) i.id, c.host, h.away, ${untouched('c.created_at')} as untouched
         from items i join sprout_conversations c on c.item_id = i.id and c.org_id = $1 and c.works = 'start' and c.settled_at is null join sprout_hosted h on h.conversation_id = c.id
        where i.org_id = $1 and i.id = any($2::text[]) and ${FREE}
          and (c.state in ('working', 'waiting') or (c.state <> 'failed' and exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))))
        order by i.id, c.created_at desc`,
      [orgId, itemIds],
    ),
    db.query<CarriedRow>(
      // What carries each item is found from the item by the link's own index: an order names it, or names the plan it sits in (ORDER_ITEMS, read from the item's end), so the read is as big as the items asked after, however many links the hub holds.
      `with carries as materialized (
         select o.id as order_id, c.item_id from (
             select l.item_id as order_id, l.target as item_id from item_links l join items t on t.id = l.target join item_kinds tk on tk.id = t.kind_id
              where l.rel = 'waits-on' and l.target = any($2::text[]) and tk.root is distinct from 'plan'
             union all
             select l.item_id, x.id from items x join item_kinds xk on xk.id = x.kind_id join item_links l on l.rel = 'waits-on' and l.target = x.plan_id
              where x.id = any($2::text[]) and x.plan_id is not null and coalesce(xk.root, '') <> all(array[${NOT_BUILDERS.map((r) => `'${r}'`).join(', ')}]::text[])) c
           join items o on o.id = c.order_id join item_kinds k on k.id = o.kind_id
          where o.org_id = $1 and ${OPEN_ORDER} and coalesce(o.labels ->> '${WALK_IN}', '') <> '${WALK_IN_YES}')
       select i.id as item, i.key as item_key, coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as scope, o.id, o.labels, o.org_id, o.owner_kind, o.owner_id, ${WAITS} as waits,
              m.mark, m.why, coalesce(m.at, o.created_at) > now() - make_interval(mins => ${NUDGE_MINUTES}) as fresh, ${untouched('coalesce(m.at, o.created_at)')} as untouched,
              (select case when e.type in ('released', 'run-ended') and e.at > now() - make_interval(mins => ${NUDGE_MINUTES}) then e.data end from item_events e where e.item_id = i.id and e.type in ('claimed', 'released', 'run-ended') order by e.position desc limit 1) as ending
         from carries oi join items o on o.id = oi.order_id join items i on i.id = oi.item_id
         left join lateral (select t.at, t.data -> 'failed' ->> i.id as why, case when t.data -> 'failed' ? i.id then 'failed' when t.data -> 'started' ? i.id then 'started' else 'again' end as mark
                              from item_events t where t.item_id = o.id and t.type = 'told' and (t.data -> 'started' ? i.id or t.data -> 'failed' ? i.id or t.data -> 'again' ? i.id)
                             order by t.position desc limit 1) m on true
        where ${FREE}
        order by ${LINE_ORDER}`,
      [orgId, itemIds],
    ),
  ]);
  const at = new Map(opened.map((r) => [r.id, r]));
  let line: Held[] | undefined;
  const room = roomFor(ctx, db, orgId);
  for (const id of itemIds) {
    const rows = carried.filter((r) => r.item === id);
    const c = at.get(id);
    const by = rows.find((r) => r.mark === 'started' && r.untouched) ?? rows[0];
    // One a run already worked in is starting again only when its order says so: its person may only be writing in it.
    if (c && (c.untouched || (by?.mark === 'started' && by.untouched))) {
      out.set(id, { starting: againOf(openedOn(c), by), ...(by ? { order: by.id } : {}) });
      continue;
    }
    for (const r of rows) {
      const held = heldOf(r.labels).find((h) => h.key === r.item_key);
      if (listOf(r.labels, 'paused').has(r.item_key)) continue;
      if (held) line ??= await lineOf(db, orgId);
      const starting = await inOrder(ctx, r, held && line ? { held, line } : undefined, room);
      if (!starting) continue;
      out.set(id, { starting: againOf(starting, r), order: r.id });
      break;
    }
  }
  return out;
}

/** A start that follows a builder's stop says so, with why it stopped. */
function againOf(s: Starting, r: Pick<CarriedRow, 'ending'> | undefined): Starting {
  const why = s.step === 'opening' && r?.ending ? stopWords(r.ending) : undefined;
  return s.step === 'opening' && why ? { ...s, again: why } : s;
}

const openedOn = (c: OpenedRow): Starting => {
  const on = c.host === SHARED_HOST ? 'the shared host' : c.host;
  return c.away ? { step: 'asleep', on } : { step: 'opening', on };
};

/** Every item a full limit holds, across the open orders, in the order they start. */
async function lineOf(db: Db, orgId: string): Promise<Held[]> {
  const rows = await db.query<{ labels: Record<string, LabelValue> }>(`select o.labels from items o join item_kinds k on k.id = o.kind_id where o.org_id = $1 and ${OPEN_ORDER} and o.labels ? 'held' order by ${LINE_ORDER}`, [orgId]);
  const seen = new Set<string>();
  return rows.flatMap((r) => heldOf(r.labels)).filter((h) => !seen.has(h.key) && seen.add(h.key));
}

/** The place a start the check has not carried yet takes in line behind a full limit; none while there is room for it. */
type Room = (r: Pick<CarriedRow, 'scope' | 'owner_id'>) => Promise<Starting | undefined>;

/** Gives out the room both limits leave, in the order asked. It reads nothing until a start asks. */
function roomFor(ctx: AppContext, db: Db, orgId: string): Room {
  const left = new Map<string | null, number>();
  const spent = new Map<string | null, boolean>();
  let behind = 0;
  return async (r) => {
    if (!spent.has(r.owner_id)) spent.set(r.owner_id, (await reached(ctx.db, orgId, { personId: r.owner_id })) !== undefined);
    if (spent.get(r.owner_id)) return { step: 'line', why: 'spend', place: ++behind };
    if (!left.has(r.scope)) {
      const b = await buildersStanding(db, orgId, r.scope);
      left.set(r.scope, b.of === undefined ? Infinity : b.of - b.at);
    }
    const n = left.get(r.scope)!;
    left.set(r.scope, n - 1);
    return n > 0 ? undefined : { step: 'line', why: 'builders', place: ++behind };
  };
}

/** What the order that carries an item says of its start, with no conversation opened on it. */
async function inOrder(ctx: AppContext, r: CarriedRow, limit: { readonly held: Held; readonly line: readonly Held[] } | undefined, room: Room): Promise<Starting | undefined> {
  if (limit) return { step: 'line', why: limit.held.limit === 'spend' ? 'spend' : 'builders', place: limit.line.filter((h) => h.limit === limit.held.limit).findIndex((h) => h.key === limit.held.key) + 1 };
  // Its builder's turn ended moments ago, and the check starts it again: it never reads as nobody's between the two (VAN-3131).
  if (!r.untouched) return r.mark === 'started' && !r.waits && r.ending?.type === 'released' && (r.ending.how === 'rested' || r.ending.how === 'restarted') ? opening(ctx, r) : undefined;
  if (r.mark === 'failed') return { step: 'failed', why: r.why ?? 'its builder did not open' };
  // An order the check has not carried yet has no move; one it has, starts only what it marked.
  const pressed = r.mark === 'again' || (r.mark === null && r.labels['move'] === undefined);
  if (!r.fresh || (r.mark !== 'started' && !(pressed && (!r.waits || listOf(r.labels, 'past').has(r.item_key))))) return undefined;
  const waits = pressed ? await room(r) : undefined;
  return waits ?? opening(ctx, r);
}

/** The builder on its way, and the machine it opens on. */
async function opening(ctx: AppContext, r: CarriedRow): Promise<Starting | undefined> {
  if (seatOf(r) !== MACHINE) return { step: 'opening' };
  // With no machine to open on, the hub starts nothing: the conversation that wrote the order does.
  const on = r.owner_kind === 'user' && r.owner_id ? await machineOf(ctx, { orgId: r.org_id, labels: r.labels }, { orgId: r.org_id, userId: r.owner_id }) : undefined;
  if (!on) return undefined;
  return { step: 'opening', on };
}

/** The items of an order whose builder's conversation failed before any run took the item up, each with why, where no mark says so yet. */
export async function failedStarts(db: Db, orderId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ id: string; why: string | null }>(
    `select i.id, (select e.body ->> 'error' from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'turn.ended' order by e.seq desc limit 1) as why
       from ${ORDER_ITEMS} oi join items i on i.id = oi.item_id
       join lateral (select t.at, t.data -> 'started' ? i.id as started from item_events t where t.item_id = $1 and t.type = 'told' and (t.data -> 'started' ? i.id or t.data -> 'failed' ? i.id or t.data -> 'again' ? i.id) order by t.position desc limit 1) m on m.started
       join lateral (select c.id, c.state, c.state_at from sprout_conversations c where c.item_id = i.id and c.works = 'start' order by c.created_at desc limit 1) c on c.state = 'failed' and c.state_at >= m.at - interval '1 minute'
      where oi.order_id = $1 and i.class in ('not-started', 'in-progress') and ${untouched('m.at')}`,
    [orderId],
  );
  return new Map(rows.map((r) => [r.id, whyOf(r.why ?? 'its first turn failed')]));
}

/** The most of a reason one line shows. */
const WHY_MAX = 300;
/** Why a start failed, as the end of a sentence. */
export const whyOf = (text: string): string => {
  const t = text.trim().replace(/[.\s]+$/, '');
  return t.length > WHY_MAX ? `${t.slice(0, WHY_MAX - 1).trimEnd()}…` : t;
};
