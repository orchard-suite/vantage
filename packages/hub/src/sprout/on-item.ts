/**
 * The conversations that work an item now (VAN-5085). A conversation
 * opened from an item keeps the item and how it works it: from a step's
 * button, or from Start. Whether it is on the item is worked out on read,
 * never stored, so nothing here goes stale: a step conversation is on the
 * item while its person has not settled or deleted it and the item stands
 * in the state it was opened in; a Start run is on it while it works.
 */
import type { Db } from '../db/db.ts';
import { channelName } from '../db/db.ts';
import type { ConversationState } from './contract.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';

/** How a conversation works its item: a step's button, or Start. */
export type Works = 'step' | 'start';

/** One conversation on an item now: whose it is, how it works the item, where it stands, and since when. */
export interface OnItem {
  readonly id: string;
  readonly itemId: string;
  readonly userId: string;
  readonly works: Works;
  readonly state: ConversationState;
  readonly since: string;
}

/**
 * The conversations on these items now, newest first, in one statement. A
 * step's conversation was opened since the item entered its state; a Start
 * run's first message is not yet answered, or a turn of it works or waits.
 */
export async function onItems(db: Db, orgId: string, itemIds: readonly string[]): Promise<Map<string, OnItem[]>> {
  const out = new Map<string, OnItem[]>();
  if (!itemIds.length) return out;
  const rows = await db.query<{ id: string; item_id: string; user_id: string; works: Works; state: ConversationState; created_at: Date }>(
    // A message the hub queued and no turn took yet is Sprout's to answer: it stands as at work.
    `select c.id, c.item_id, c.user_id, c.works, case when exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued') then 'working' else c.state end as state, c.created_at
       from sprout_conversations c join item_rows i on i.id = c.item_id
      where c.org_id = $1 and c.item_id = any($2::text[]) and c.job_run is null
        and ((c.works = 'step' and c.settled_at is null and c.created_at >= i.state_since)
          or (c.works = 'start' and (c.state in ('working', 'waiting') or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.scheduled and q.state <> 'done'))))
      order by c.created_at desc`,
    [orgId, [...new Set(itemIds)]],
  );
  for (const r of rows) {
    const list = out.get(r.item_id) ?? [];
    list.push({ id: r.id, itemId: r.item_id, userId: r.user_id, works: r.works, state: r.state, since: new Date(r.created_at).toISOString() });
    out.set(r.item_id, list);
  }
  return out;
}

/** The conversations on one item now. */
export async function onItem(db: Db, orgId: string, itemId: string): Promise<OnItem[]> {
  return (await onItems(db, orgId, [itemId])).get(itemId) ?? [];
}

/**
 * Tells the people of the items these conversations work that one
 * changed: its person, and whoever the item names, holds, claims, or
 * watches. Their pages read again, as on an item's move (VAN-3080).
 * Nothing for a conversation that works no item.
 */
export async function tellItemPeople(db: Db, conversationIds: readonly string[]): Promise<void> {
  if (!conversationIds.length) return;
  const rows = await db.query<{ user_id: string }>(
    `select distinct u.user_id from sprout_conversation_rows c join item_rows i on i.id = c.item_id
       cross join lateral (
         select c.user_id
         union select n.subject_id from item_named n where n.item_id = i.id and n.subject_kind = 'user'
         union select jsonb_array_elements_text(i.holders)
         union select jsonb_array_elements_text(i.watchers)
         union select i.claim_user
       ) u
      where c.id = any($1::text[]) and c.works is not null and u.user_id is not null`,
    [conversationIds],
  );
  for (const r of rows) await db.notify(channelName(PERSON_CHANNEL_PREFIX, r.user_id), '{"items":true}');
}
