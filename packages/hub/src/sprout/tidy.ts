/**
 * The hub keeps a person's conversation list to what they use (VAN-5087).
 * The work lives on the hub's items, so a conversation is never
 * the place work is remembered:
 *
 * - A conversation opened on an item, whose work there ended (its step's
 *   state moved on, or the item it worked to done closed) and that is at
 *   rest, is settled at once and deleted a day later. The day lets its
 *   person read the last answer. Once its person writes to it after the
 *   work ended, it is theirs again and only the quiet rule below takes it.
 * - Any conversation nobody wrote to, read, or brought back for
 *   `SETTLE_AFTER_DAYS` is settled. A new message brings it back.
 *
 * Each settle says why (`settled_why`), so the person's list can tell them
 * which conversations the hub put away and offer them back.
 *
 * A pinned conversation, one snoozed to come back, one at work or with a
 * message waiting, and one that holds an item's claim are left alone.
 * Every statement picks and marks in one go, so two copies of the worker
 * never both act on a conversation.
 */
import type { Db } from '../db/db.ts';
import { channelName } from '../db/db.ts';
import { hubSession } from '../auth/principal.ts';
import { SPROUT_AGENT } from './agent.ts';
import { tellItemPeople } from './on-item.ts';
import { removeConversations, SPROUT_PERSON_PREFIX } from './store.ts';
import { SETTLE_AFTER_DAYS } from './contract.ts';

/** Hours a finished item conversation stays, settled, before the hub deletes it. */
export const FINISHED_KEPT_HOURS = 24;

/** A conversation at rest: no turn runs, nothing waits to be sent, nothing holds it, and its person did not keep it in view. */
const AT_REST = `c.state <> 'working' and c.job_run is null and c.pinned_at is null
  and (c.snoozed_until is null or c.snoozed_until <= now())
  and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))
  and not exists (select 1 from item_rows h where h.org_id = c.org_id and h.claim_run = $1 || c.id and h.claim_until > now())`;

/** Its item's work ended since its person last wrote: the step's state moved on, the item it worked to done closed, or the plan it read was checked. */
const FINISHED = `exists (select 1 from item_rows i where i.id = c.item_id
  and ((i.state_since > coalesce(c.sent_at, c.created_at)
      and ((c.works = 'step' and i.state_since > c.created_at) or (c.works = 'start' and i.class not in ('not-started', 'in-progress'))))
    or (c.works = 'refresh' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'changed' and e.data -> 'labels' ? 'checked' and e.at > coalesce(c.sent_at, c.created_at)))))`;

/** What one pass did: the conversations it settled and those it deleted or hid. */
export interface Tidied {
  readonly settled: string[];
  readonly removed: string[];
  readonly hidden: string[];
}

/** Settles finished and quiet conversations and deletes finished ones a day on. Answers what it did; `removed` names the conversations whose files go next. */
export async function tidyConversations(db: Db): Promise<Tidied> {
  return db.transaction(async (tx) => {
    const settled = await tx.query<{ id: string; user_id: string; works: string | null }>(
      `update sprout_conversations c set settled_at = now(), settled_why = case when c.works is not null and ${FINISHED} then 'finished' else 'quiet' end
        where c.settled_at is null and ${AT_REST}
          and ((c.works is not null and ${FINISHED}) or greatest(c.updated_at, c.visited_at, c.unsettled_at) < now() - make_interval(days => $2))
        returning c.id, c.user_id, c.works`,
      [CLAIMS, SETTLE_AFTER_DAYS],
    );
    const finished = await tx.query<{ id: string }>(
      `select c.id from sprout_conversations c
        where c.settled_at is not null and c.works is not null and ${AT_REST} and ${FINISHED}
          and c.updated_at < now() - make_interval(hours => $2)
        for update skip locked`,
      [CLAIMS, FINISHED_KEPT_HOURS],
    );
    const gone = await removeConversations(tx, finished.map((r) => r.id));
    // A settle takes a step's conversation off its item (VAN-5085), and each person's list changes.
    await tellItemPeople(tx, settled.filter((r) => r.works).map((r) => r.id));
    const byPerson = new Map<string, string[]>();
    for (const r of settled) byPerson.set(r.user_id, [...(byPerson.get(r.user_id) ?? []), r.id]);
    for (const [userId, ids] of byPerson) await tx.notify(channelName(SPROUT_PERSON_PREFIX, userId), ids.join(','));
    return { settled: settled.map((r) => r.id), ...gone };
  });
}

/** How a run Sprout claims under begins: the conversation's id follows. */
const CLAIMS = hubSession(SPROUT_AGENT.id, '');
