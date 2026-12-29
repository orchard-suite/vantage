/**
 * A conversation's place in its person's list (VAN-5027): pinned and where,
 * moved among the rest, settled, snoozed, and the person's last visit. These
 * are the person's own marks on the list, not facts of the conversation, so
 * they change the row and tell the list, and write no event.
 */
import { z } from 'zod';
import { channelName, type Db } from '../db/db.ts';
import { HttpError } from '../http.ts';
import type { ConversationChange } from './contract.ts';
import { SPROUT_PERSON_PREFIX, type Owner } from './store.ts';
import { tellItemPeople } from './on-item.ts';

/** A key that sorts as text: lowercase letters after an optional leading 0, never ending in a, which would leave no room above it. */
const OrderKey = z.string().regex(/^0?[a-z]*[b-z]$/).max(64);

export const ChangeSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    pinned: z.boolean(),
    pinKey: OrderKey,
    activeKey: OrderKey.nullable(),
    settled: z.boolean(),
    snoozedUntil: z.string().datetime({ offset: true }).nullable(),
    visited: z.enum(['now', 'unread']),
    space: z.string().min(1).max(200).nullable(),
  })
  .partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, 'say what changes')
  .refine((c) => c.pinKey === undefined || c.pinned !== false, 'an unpinned conversation has no place among the pins') satisfies z.ZodType<ConversationChange>;

/** The columns a change sets, beside the title and the space, which are events of the conversation's own. */
function columns(change: ConversationChange, now: Date): { sql: string[]; params: unknown[] } {
  const sql: string[] = [];
  const params: unknown[] = [];
  const set = (fragment: (n: number) => string, value: unknown): void => {
    params.push(value);
    sql.push(fragment(params.length + 1));
  };
  if (change.pinned === true) sql.push('pinned_at = coalesce(pinned_at, now())');
  if (change.pinned === false) sql.push('pinned_at = null', 'pin_key = null');
  if (change.pinKey !== undefined) set((n) => `pin_key = $${n}`, change.pinKey);
  if (change.activeKey !== undefined) set((n) => `active_key = $${n}`, change.activeKey);
  if (change.settled === true) sql.push('settled_at = now()', 'settled_why = null', 'brought_back_at = null');
  // Brought back by hand, it is its person's: the end of its work never puts it away again (VAN-5087).
  if (change.settled === false) sql.push('brought_back_at = case when settled_at is null then brought_back_at else now() end', 'unsettled_at = case when settled_at is null then unsettled_at else now() end', 'settled_at = null', 'settled_why = null');
  if (change.snoozedUntil === null) sql.push('snoozed_until = null', 'snoozed_at = null');
  else if (change.snoozedUntil !== undefined) {
    if (Date.parse(change.snoozedUntil) <= now.getTime()) throw new HttpError(400, 'that time has passed: snooze until a time ahead');
    set((n) => `snoozed_until = $${n}`, change.snoozedUntil);
    sql.push('snoozed_at = now()');
  }
  // Unread again: seen up to just before Sprout last answered, so that answer reads as new.
  if (change.visited === 'now') sql.push('visited_at = now()');
  if (change.visited === 'unread') sql.push("visited_at = case when ended_at is null then null else ended_at - interval '1 millisecond' end");
  return { sql, params };
}

/** Changes the owner's conversation's place in the list, and tells the list. A missing conversation and someone else's answer alike. */
export async function changePlace(db: Db, owner: Owner, id: string, change: ConversationChange, now = new Date()): Promise<void> {
  const { sql, params } = columns(change, now);
  if (sql.length === 0) return;
  const rows = await db.query<{ id: string; works: string | null }>(`update sprout_conversations set ${sql.join(', ')} where id = $1 and org_id = $${params.length + 2} and user_id = $${params.length + 3} returning id, works`, [id, ...params, owner.orgId, owner.userId]);
  if (rows.length === 0) throw new HttpError(404, 'no such conversation');
  await db.notify(channelName(SPROUT_PERSON_PREFIX, owner.userId), id);
  // A settle takes a step's conversation off its item, and bringing it back puts it on again (VAN-5085).
  if (rows[0]!.works && change.settled !== undefined) await tellItemPeople(db, [id]);
}
