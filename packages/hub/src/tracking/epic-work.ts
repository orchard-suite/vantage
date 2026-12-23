/**
 * An epic's work (VAN-3211). An epic only groups work: it is never handed
 * to a builder, and no order carries one. An order that names an epic
 * carries the epic's open parts in its place, each an item of its own, so
 * every part that waits on nothing starts at once with a builder of its
 * own and the rest start as what they wait on ships. One rule, read by
 * every door the hub hands work out through: an order a person or their
 * agent writes, a link an agent adds to one, and a person's Start. A
 * session that takes an epic as an order of its own (its `handout`) is
 * not the hub giving one out: it works what it named, and its order keeps
 * the epic.
 *
 * An epic is an item at the top with parts, as a plan reads it
 * (plans.ts). A part with parts of its own is still one item, taken whole
 * by its builder (VAN-3131). A person's own work under an epic, and the
 * hub's own kinds, are no builder's, and no order carries them.
 */
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { WAITS } from './facts.ts';
import type { KindDef } from './kinds.ts';
import { NOT_BUILDERS, ordersHolding } from './order-items.ts';

/** One open part of an epic that a builder takes. */
export interface EpicPart {
  readonly id: string;
  readonly key: string;
  /** It waits on open work, a date, a ticket, or a ruling: it starts when that lets go. */
  readonly waits: boolean;
  /** An open order holds it already. */
  readonly carried: boolean;
  /** The epic's key. */
  readonly epic: string;
}

/** The open parts of an epic that builders take, in its order; none when the item is no epic or has no open work. */
export async function epicWork(db: Db, id: string): Promise<EpicPart[]> {
  return db.query<EpicPart>(
    `select i.id, i.key, e.key as epic, ${WAITS} as waits, exists ${ordersHolding('i.id')} as carried
       from items i join item_kinds k on k.id = i.kind_id join items e on e.id = i.parent_id
      where e.id = $1 and e.parent_id is null and i.class not in ('done', 'parked') and coalesce(k.root, '') <> all($2::text[])
      order by i.rank collate "C" nulls last, i.updated_at desc, i.key`,
    [id, [...NOT_BUILDERS]],
  );
}

/**
 * The items a new order carries for the items it was given: each epic among
 * them gives way to its open parts no order holds yet. An epic that would
 * give it nothing is refused, so no order is made empty. `whole` is a run's
 * own order (handout-order.ts): the items a session said it took, which
 * stay that session's as it named them, and the hub starts no builder beside it.
 */
export async function orderWork(db: Db, def: Pick<KindDef, 'root'>, ids: readonly string[], whole = false): Promise<string[]> {
  if (def.root !== 'order' || whole) return [...ids];
  const out: string[] = [];
  for (const id of ids) {
    const work = await epicWork(db, id);
    const fresh = work.filter((w) => !w.carried);
    if (work.length && !fresh.length) throw badRequest(`an order already carries every open part of the epic ${work[0]!.epic}, so a new order would carry none of it: leave the epic out`);
    for (const x of work.length ? fresh.map((w) => w.id) : [id]) if (!out.includes(x)) out.push(x);
  }
  return out;
}
