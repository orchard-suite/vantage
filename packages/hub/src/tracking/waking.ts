/**
 * Whether an agent is on its way back to an item (VAN-5085): what the item
 * waited on has ended, and the hub is handing it to the agent that waited,
 * or starting one with the answer. No run holds the item yet, so without
 * this a page would say that nobody is on it, and offer a start beside the
 * one that is coming. Worked out on read, never stored. It ends when a run
 * takes the item up, and when the wake cannot land: its listener failed, no
 * machine listens for it, or its conversation stopped before it took the
 * item up. Then the item is at rest, and a person may start it again.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { inHand } from '../sprout/chat-step.ts';
import { ANSWERED_FREE } from './answer-go.ts';
import { ASKED, UNCLAIMED, WAITS } from './facts.ts';
import type { ItemState } from './state.ts';
import { WAKE_HELD } from './wake-hold.ts';
import { WAKE_HOLD_MINUTES } from './wake-shape.ts';
import { WOKEN } from './wake.ts';

/** An agent on its way: whose answer it comes back for, when an answer is what ended the wait. */
export interface Waking {
  readonly answeredBy?: string;
  /** The machine its conversation runs on is away, so its message waits there: nothing works the item, though a message is on its way. */
  readonly away?: true;
}

const RECENT = (at: string): string => `${at} > now() - make_interval(mins => ${WAKE_HOLD_MINUTES})`;

/** SQL: the newest wake of the item (aliased `i`) may still land. One no listener picked up waits as long as it holds the item; one that landed has a turn to begin. */
const LANDS = `exists (select 1 from wake_outcomes w where w.org_id = i.org_id and w.item_id = i.id and w.run = i.resume_run
    and w.woke_at = (select max(x.woke_at) from wake_outcomes x where x.org_id = i.org_id and x.item_id = i.id and x.run = i.resume_run)
    and (w.outcome is null or (w.outcome in ('landed', 'turn') and ${RECENT('w.outcome_at')}))
    and not exists (select 1 from sprout_conversations c where c.org_id = i.org_id and c.item_id = i.id and c.works = 'start' and c.state in ('done', 'failed') and c.state_at > w.woke_at
      and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))))`;

/** SQL: the wake waits in a Start's conversation on the item (aliased `i`) until its machine is back, however long that is. */
const AWAY = `exists (select 1 from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id where c.org_id = i.org_id and c.item_id = i.id and c.works = 'start' and ${inHand()} and h.away
    and exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued'))`;

/** The agent on its way back to the item, if one is. An item with no waiter, wake, or answer to carry costs no read. */
export async function wakingOf(ctx: AppContext, s: ItemState): Promise<Waking | undefined> {
  if (!(s.waiter || s.resume?.woke || s.answer?.go) || s.questions.length || s.class === 'done' || s.class === 'parked') return undefined;
  const row = await maybe<{ by: string | null; away: boolean }>(
    ctx.dbRead,
    `select case when i.answer is not null then (select e.actor_id from item_events e where e.item_id = i.id and e.type = 'answered' order by e.position desc limit 1) end as by, ${AWAY} as away
       from items i where i.id = $1 and ((${WOKEN}) or (${WAKE_HELD} and ${UNCLAIMED} and not ${WAITS} and not ${ASKED} and ${LANDS}) or (i.resume_woke and ${UNCLAIMED} and ${AWAY}) or (${ANSWERED_FREE} and ${RECENT("(i.answer ->> 'at')::timestamptz")}))`,
    [s.id],
  );
  return row ? { ...(row.by ? { answeredBy: row.by } : {}), ...(row.away ? { away: true as const } : {}) } : undefined;
}
