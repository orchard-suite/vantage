/**
 * Who has an item's card in front of them (ORC-0069 point 9): its page, the
 * panel in the chat that started it, or its run's own conversation. The app
 * says so while the page shows and holds the keyboard, every BEAT_MS, and
 * once more when its person looks away. A notice of a run is news to whoever
 * is elsewhere, so it skips a person whose last word is that recent. A
 * person who works a service desk says so from every page, as `desk`, so
 * their desk sees who is there (service-desk/team.ts).
 */
import { z } from 'zod';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { BEAT_MS } from '../web/app-paths.ts';

/** How old a beat may be and still say its person is there: two missed beats and a little. */
export const THERE_SECONDS = Math.ceil((BEAT_MS * 2.5) / 1000);

export const OnPageSchema = z.union([z.object({ item: z.string().min(1).max(80), on: z.boolean() }).strict(), z.object({ conversation: z.string().min(1).max(80), on: z.boolean() }).strict(), z.object({ desk: z.literal(true) }).strict()]);
export type OnPage = z.output<typeof OnPageSchema>;

/** Keeps that a person has an item's card up, or that they looked away. It changes only which notices they get, so a key they may not open says nothing. */
export async function sayOnPage(db: Db, p: Pick<Principal, 'orgId' | 'userId'>, s: OnPage): Promise<void> {
  if ('desk' in s) {
    await db.query('insert into desk_seen (user_id, org_id) select $1, $2 where exists (select 1 from desk_people where org_id = $2) on conflict (user_id) do update set at = now()', [p.userId, p.orgId]);
    return;
  }
  const [where, ref] = 'item' in s ? ['select id from item_rows where org_id = $2 and key = $3', s.item] : ['select item_id from sprout_conversations where org_id = $2 and id = $3 and user_id = $1 and item_id is not null', s.conversation];
  if (!s.on) {
    await db.query(`delete from item_viewers where user_id = $1 and org_id = $2 and item_id in (${where})`, [p.userId, p.orgId, ref]);
    return;
  }
  // A browser that died never said it left: a person's next beat drops what it left behind.
  await db.query(`delete from item_viewers where user_id = $1 and seen_at < now() - make_interval(secs => $2)`, [p.userId, THERE_SECONDS]);
  await db.query(`insert into item_viewers (org_id, user_id, item_id) select $2, $1, i.id from (${where}) i(id) on conflict (user_id, item_id) do update set seen_at = now()`, [p.userId, p.orgId, ref]);
}

/** Those of these people who have the item's card in front of them now. */
export async function onPageNow(db: Db, orgId: string, key: string, userIds: readonly string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await db.query<{ user_id: string }>('select v.user_id from item_viewers v join item_rows i on i.id = v.item_id where i.org_id = $1 and i.key = $2 and v.user_id = any($3::text[]) and v.seen_at > now() - make_interval(secs => $4)', [orgId, key, [...userIds], THERE_SECONDS]);
  return new Set(rows.map((r) => r.user_id));
}
