/**
 * The conversations that work an item now (VAN-5085). A conversation
 * opened from an item keeps the item and how it works it: from a step's
 * button, or from Start. Any other conversation works it once it claims
 * it: Sprout claims as its conversation's own run (VAN-2009), so the claim
 * names the conversation. Whether one is on the item is worked out on
 * read, never stored, so nothing here goes stale: a step conversation is
 * on the item while it is not settled or deleted and the item stands in the
 * step it was opened on, sent back to it or not; a Start run is on it, between its
 * turns too, and while the hub shelves it because its item cannot go on,
 * until its item closes, its person settles it, or it fails;
 * any conversation is on it while its claim holds. A Start run between
 * turns is still the item's one run, and it rests: `state` and `ended` say
 * so, so no surface says it works while nothing does.
 */
import type { Db } from '../db/db.ts';
import { channelName, maybe } from '../db/db.ts';
import { byId } from '../load/loader.ts';
import type { ConversationState } from './contract.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { SPROUT_PERSON_PREFIX } from './store.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import { RUN_GONE_SQL } from '../tracking/wake-shape.ts';
import { CLAIMS, inHand, STEP_OPEN } from './chat-step.ts';

/** How a conversation works its item: on a step's button, or to done, from Start or by its claim. */
export type OnWorks = 'step' | 'start';
/** Why a conversation keeps its item: it works it, or, on a plan, it reads the plan again (plan-refresh.ts). One that reads a plan is no run of it, so nothing here counts it. */
export type Works = OnWorks | 'refresh';

/** The newest answer to a question a conversation asked on its item: what was picked, who picked it, and whether the conversation has heard it. */
export interface Heard {
  readonly pick?: string;
  readonly by: string | null;
  readonly heard: boolean;
}

/** One conversation on an item now: whose it is, how it works the item, where it stands, and since when. */
export interface OnItem {
  readonly id: string;
  readonly itemId: string;
  readonly userId: string;
  readonly works: OnWorks;
  readonly state: ConversationState;
  readonly since: string;
  /** When its last turn ended, once one has. */
  readonly ended?: string;
  readonly answered?: Heard;
  /** It has not begun its next turn: its person has as many conversations open on the shared host as they may. */
  readonly line?: true;
}

/**
 * The conversations on these items now, newest first, in one statement. A
 * step's conversation is on it while the item stands in that step; a Start
 * run stays its open item's run while its person has not settled it and it
 * has not failed, so a turn that ended with work still running elsewhere
 * never frees the item for a second start; a conversation that holds the
 * item's claim works it to done.
 */
export async function onItems(db: Db, orgId: string, itemIds: readonly string[]): Promise<Map<string, OnItem[]>> {
  const out = new Map<string, OnItem[]>();
  if (!itemIds.length) return out;
  const rows = await db.query<{ id: string; item_id: string; user_id: string; works: OnWorks; state: ConversationState; created_at: Date; ended_at: Date | null; answered: Heard | null; line: boolean }>(
    // A message the hub queued and no turn took yet is Sprout's to answer: it stands as at work.
    `select c.id, o.item_id, c.user_id, o.works, case when exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued') then 'working' else c.state end as state, c.created_at, c.ended_at, a.answered,
            exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state = 'queued' and q.told_at is not null) as line
       from (
         select c.id, c.item_id, c.works from sprout_conversations c join item_rows i on i.id = c.item_id
          where c.org_id = $1 and c.item_id = any($2::text[])
            and ((c.settled_at is null and ${STEP_OPEN})
              or (c.works = 'start' and ${inHand()} and c.state <> 'failed' and i.class in ('not-started', 'in-progress')))
         union
         -- The claim names its conversation: Sprout's run is hubSession(sprout, conversation).
         select substr(i.claim_run, $4::int), i.id, 'start' from item_rows i left join runs r on r.org_id = i.org_id and r.id = i.claim_run
          where i.org_id = $1 and i.id = any($2::text[]) and i.claim_run like $3 || '%' and i.claim_until > now() and not coalesce(${RUN_GONE_SQL}, false)
       ) o join sprout_conversations c on c.id = o.id and c.org_id = $1
       -- What its newest answered question was answered with. A Start's run is woken by its item, so its answer is not told here.
       left join lateral (
         select jsonb_strip_nulls(jsonb_build_object('pick', case when e.data ->> 'via' is null then coalesce(e.data ->> 'answer', (select string_agg(x, ', ') from jsonb_array_elements_text(e.data -> 'picks') x)) end))
             || jsonb_build_object('by', e.actor_id, 'heard', (e.data ->> 'chat' is not null and e.data ->> 'held' is null) or e.at <= coalesce(c.sent_at, c.created_at)) as answered
           from item_events e join item_events q on q.item_id = e.item_id and q.type = 'asked' and q.data ->> 'id' = e.data ->> 'asked'
          where e.item_id = o.item_id and e.type = 'answered' and coalesce(e.data ->> 'via', '') <> 'agent' and coalesce(e.data ->> 'when', '') <> 'asked'
            and (e.data ->> 'chat' = c.id or q.run in ($3::text || c.id, $5::text || c.id)) and c.works is distinct from 'start'
          order by e.position desc limit 1
       ) a on true
      where c.job_run is null
      order by c.created_at desc`,
    [orgId, [...new Set(itemIds)], CLAIMS, CLAIMS.length + 1, HOSTED_RUN],
  );
  // A conversation both opened on a step and holding the claim works the item to done: its claim says how.
  const claimed = new Set(rows.filter((r) => r.works === 'start').map((r) => `${r.item_id}:${r.id}`));
  for (const r of rows) {
    if (r.works === 'step' && claimed.has(`${r.item_id}:${r.id}`)) continue;
    const list = out.get(r.item_id) ?? [];
    if (list.some((x) => x.id === r.id)) continue;
    list.push({ id: r.id, itemId: r.item_id, userId: r.user_id, works: r.works, state: r.state, since: new Date(r.created_at).toISOString(), ...(r.ended_at ? { ended: new Date(r.ended_at).toISOString() } : {}), ...(r.answered ? { answered: r.answered } : {}), ...(r.line ? { line: true as const } : {}) });
    out.set(r.item_id, list);
  }
  return out;
}

/** What the read of an item's conversations reads, so a request that wrote one of them reads it again. */
const ON_READS = ['item_rows', 'item_events', 'runs', 'sprout_conversations', 'sprout_conversation_rows', 'sprout_queue'];

/** The conversations on one item now, read with the request's other items' in one statement (VAN-3123). */
export async function onItem(db: Db, orgId: string, itemId: string): Promise<OnItem[]> {
  return (await byId(`on-item\n${orgId}`, itemId, ON_READS, (ids) => onItems(db, orgId, ids))) ?? [];
}

/** The run of this item its person started, while it is the item's run (VAN-5085): a second press answers it, or wakes it where it rests, and starts another only in the place of one that never ran a turn. */
export async function runOf(db: Db, o: { readonly orgId: string; readonly userId: string }, itemId: string): Promise<OnItem | undefined> {
  const on = (await onItem(db, o.orgId, itemId)).find((c) => c.userId === o.userId && c.works === 'start');
  if (on) return on;
  // One whose turn was cut off after it worked knows what it did: it goes on in its own conversation. One that failed before it did a thing is no run, and the start opens a new one.
  const cut = await maybe<{ id: string; created_at: Date }>(
    db,
    `select c.id, c.created_at from sprout_conversations c where c.org_id = $1 and c.item_id = $2 and c.user_id = $3 and c.works = 'start' and ${inHand()} and c.state = 'failed'
        and exists (select 1 from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'tool.started') order by c.created_at desc limit 1`,
    [o.orgId, itemId, o.userId],
  );
  return cut ? { id: cut.id, itemId, userId: o.userId, works: 'start', state: 'failed', since: new Date(cut.created_at).toISOString() } : undefined;
}

/** Whether a turn of the conversation ever ran: one runs now, or an ended one said or did something. A run whose host took it and began nothing never did. */
export async function everRan(db: Db, id: string): Promise<boolean> {
  return !!(await maybe(
    db,
    `select 1 as ran from sprout_conversations c where c.id = $1
        and (exists (select 1 from sprout_hosted h where h.conversation_id = c.id and h.turn is not null)
          or exists (select 1 from sprout_events e where e.conversation_id = c.id and (e.body ->> 'kind' in ('text', 'thinking', 'tool.started', 'ask') or (e.body ->> 'kind' = 'turn.ended' and e.body ->> 'outcome' = 'done'))))`,
    [id],
  ));
}

/**
 * The person's conversation on the step an item stands in, settled or not
 * (VAN-5085): a step has one, so its button opens this one however it was
 * put away, and only once it is deleted does the button start another.
 */
export async function stepChat(db: Db, o: { readonly orgId: string; readonly userId: string }, itemId: string): Promise<{ readonly id: string; readonly settled: boolean } | undefined> {
  const rows = await db.query<{ id: string; settled: boolean }>(
    `select c.id, c.settled_at is not null as settled from sprout_conversations c join item_rows i on i.id = c.item_id
      where c.org_id = $1 and c.user_id = $2 and c.item_id = $3 and ${STEP_OPEN} order by (c.settled_at is null) desc, c.created_at desc limit 1`,
    [o.orgId, o.userId, itemId],
  );
  return rows[0];
}

/**
 * Tells the people of the items these conversations work that one
 * changed: its person, and whoever the item names, holds, claims, or
 * watches. Their pages read again, as on an item's move (VAN-3080).
 * Nothing for a conversation that works no item, by its opening or its claim.
 */
export async function tellItemPeople(db: Db, conversationIds: readonly string[]): Promise<void> {
  if (!conversationIds.length) return;
  const rows = await db.query<{ user_id: string }>(
    // Each way to the item, its opening and its claim, is a lookup of its own by an index: one join that takes either reads every item.
    `select distinct u.user_id from sprout_conversation_rows c
       cross join lateral (
         select i.id, i.holders, i.watchers, i.claim_user from item_rows i where i.id = c.item_id and c.works is not null
         union all
         select i.id, i.holders, i.watchers, i.claim_user from item_rows i where i.claim_run = $2 || c.id and i.org_id = c.org_id and i.claim_until > now() and i.discarded is null
       ) i
       cross join lateral (
         select c.user_id
         union select n.subject_id from item_named n where n.item_id = i.id and n.subject_kind = 'user'
         union select jsonb_array_elements_text(i.holders)
         union select jsonb_array_elements_text(i.watchers)
         union select i.claim_user
       ) u
      where c.id = any($1::text[]) and u.user_id is not null`,
    [conversationIds, CLAIMS],
  );
  for (const r of rows) await db.notify(channelName(PERSON_CHANNEL_PREFIX, r.user_id), '{"items":true}');
}

/** Tells the list of each person whose chat started one of these items that it moved: the chat's line says how its work stands (started-work.ts). */
export async function tellStarters(db: Db, itemIds: readonly string[]): Promise<void> {
  if (!itemIds.length) return;
  const rows = await db.query<{ user_id: string; chats: string }>("select user_id, string_agg(distinct conversation_id, ',') as chats from sprout_offers where item_id = any($1::text[]) group by user_id", [itemIds]);
  for (const r of rows) await db.notify(channelName(SPROUT_PERSON_PREFIX, r.user_id), r.chats);
}
