/**
 * An epic's work (VAN-3211). An epic only groups work: it is never handed
 * to a builder, and never started itself. A person's Start on an epic
 * gives each of its open parts a go in its place, each an item of its
 * own, so every part that waits on nothing starts at once with a builder
 * of its own and the rest start as what they wait on ships. They run as a
 * plan, made for it when it has none (epic-plan.ts). A session
 * that names an epic in its own `handout` is not the hub giving one out:
 * it works what it named.
 *
 * An epic is an item at the top with parts, as a plan reads it
 * (plans.ts). A part with parts of its own is still one item, taken whole
 * by its builder (VAN-3131). A person's own work under an epic, and the
 * hub's own kinds, are no builder's, and nothing starts them. A part its
 * owner set aside stays aside: only its own Start brings it back.
 */
import type { Db } from '../db/db.ts';
import { WAITS } from './facts.ts';
import { goesHolding, NOT_BUILDERS } from './go.ts';
import { asksOf } from './question-shape.ts';
import { ASIDE } from './zoom-read.ts';

/** One open part of an epic that a builder takes. */
export interface EpicPart {
  readonly id: string;
  readonly key: string;
  /** It waits on open work, a date, a ticket, or a ruling: it starts when that lets go. */
  readonly waits: boolean;
  /** An open question or step on it waits for an answer: it starts once each is answered. */
  readonly asked: boolean;
  /** An open go holds it already, its own or its parent's, and nobody paused it. */
  readonly carried: boolean;
  /** The epic's key. */
  readonly epic: string;
}

/** The open parts of an epic that builders take, in its order; none when the item is no epic or has no open work. */
export async function epicWork(db: Db, id: string): Promise<EpicPart[]> {
  return db.query<EpicPart>(
    `select i.id, i.key, e.key as epic, ${WAITS} as waits, ${asksOf('i')} as asked, exists ${goesHolding('i.id')} and not coalesce((i.go ->> 'paused')::boolean, false) as carried
       from items i join item_kinds k on k.id = i.kind_id join items e on e.id = i.parent_id
      where e.id = $1 and e.parent_id is null and i.class not in ('done', 'parked') and coalesce(k.root, '') <> all($2::text[]) and not ${ASIDE}
      order by i.rank collate "C" nulls last, i.updated_at desc, i.key`,
    [id, [...NOT_BUILDERS]],
  );
}
