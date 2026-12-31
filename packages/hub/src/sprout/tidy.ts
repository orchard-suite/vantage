/**
 * The hub keeps a person's conversation list to what they use (VAN-5087).
 * The work lives on the hub's items, so a conversation is never
 * the place work is remembered:
 *
 * - A conversation opened on an item's step is settled once the item leaves
 *   that step, and one Start began once its item closes, as soon as it is
 *   at rest and owes nothing: no turn runs, and no question of Sprout's
 *   waits. A turn that ended, or a chat gone quiet, says nothing about the
 *   step. One whose step still stands open is never put away, so its person
 *   finds it where they left it. An item sent back to the step brings the
 *   conversation the hub put away back with it.
 * - A builder's conversation, one Start began, is the hub's own to put
 *   away: it is settled as soon as its turn is done and its item cannot go
 *   on, since it waits or asks its person. The question is on the item, and
 *   the hub writes to the builder when the item can go on, which brings the
 *   conversation back. One whose turn failed stays, and one its person
 *   brought back stays until its next turn ends. Its machine puts its own
 *   copy away by the same rule (put-away.ts).
 * - A conversation that reads a plan again is an agent's too: it is
 *   settled once it answered with the changes it proposes, which wait on the
 *   plan's page, and kept until its person applies or leaves them, since
 *   what they say there goes to it. One that asks, failed, or ended with no
 *   answer stays.
 * - A settled one whose work is over is deleted a day later. The day lets
 *   its person read the last answer. A message brings it back, and it is
 *   settled again once Sprout answered. One its person brought back by hand
 *   is theirs, and only the quiet rule below takes it.
 * - A person's conversation for a day is settled once that day ends where
 *   they are: the hub made it, and the next day has its own. One whose turn
 *   is at work or waits on its person stays until the turn ends, and one
 *   brought back after its day is left to the quiet rule.
 * - Any other conversation nobody wrote to, read, or brought back for
 *   `SETTLE_AFTER_DAYS` is settled, unless work its person started from it
 *   is still open. A new message brings it back.
 *
 * Each settle says why (`settled_why`), so the person's list can tell them
 * which conversations the hub put away and offer them back.
 *
 * A pinned conversation, one snoozed to come back, one at work or with a
 * message waiting, and one that holds an item's claim are left alone.
 * Every statement picks and marks in one go, so two copies of the worker
 * never both act on a conversation.
 */
import type { AppContext } from '../context.ts';
import { channelName, type Db } from '../db/db.ts';
import { clockIn } from '../day.ts';
import { zoneOfPerson } from './day.ts';
import { ANSWERED, CLAIMS, NO_TURN, NOTHING_OWED, OVER, OVER_AT, STEP_OPEN } from './chat-step.ts';
import { CANNOT_GO_ON } from '../tracking/facts.ts';
import { tellItemPeople } from './on-item.ts';
import { removeConversations, SPROUT_PERSON_PREFIX } from './store.ts';
import { SETTLE_AFTER_DAYS } from './contract.ts';

/** Hours a finished item conversation stays, settled, before the hub deletes it. */
export const FINISHED_KEPT_HOURS = 24;

/** A conversation at rest: no turn runs, nothing waits to be sent, nothing holds it, and its person did not keep it in view. */
const AT_REST = `${NO_TURN} and c.job_run is null and c.pinned_at is null
  and (c.snoozed_until is null or c.snoozed_until <= now())
  and not exists (select 1 from item_rows h where h.org_id = c.org_id and h.claim_run = '${CLAIMS}' || c.id and h.claim_until > now() and h.discarded is null)`;

/** The plan it read was checked since its person last wrote or took it back. */
const CHECKED = `(c.works = 'refresh' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'changed' and e.data -> 'labels' ? 'checked' and e.at > greatest(c.sent_at, c.created_at, c.brought_back_at)))`;

/** Its work on its item is over, and its person did not take it back by hand since. */
const FINISHED = `exists (select 1 from item_rows i where i.id = c.item_id and (${CHECKED} or (${OVER} and (c.brought_back_at is null or ${OVER_AT} > c.brought_back_at))))`;

/** Finished, with nothing owed either way. */
export const READY = `(c.works is not null and ${FINISHED} and exists (select 1 from item_rows i where i.id = c.item_id and ${NOTHING_OWED}))`;

/** A plan's read that gave its answer, and that its person did not bring back since. It is put away then, and kept until they answer it: their next words go to it. */
const READ = `(${READY} or ((c.brought_back_at is null or c.brought_back_at < c.ended_at) and exists (select 1 from item_rows i where i.id = c.item_id and ${ANSWERED} and ${NOTHING_OWED})))`;

/** Its step still stands open: its person finds it in their list however long it takes. */
const UNFINISHED = `exists (select 1 from item_rows i where i.id = c.item_id and ${STEP_OPEN})`;

/** Work its person started from it is still open: its line says when that needs them, so it stays as long as the work does. */
const WORK_OPEN = `exists (select 1 from sprout_offers o join item_rows i on i.id = o.item_id where o.conversation_id = c.id and i.discarded is null and i.class in ('not-started', 'in-progress'))`;

/** When the last work its person started from it ended: they find it done there for as long as any chat stays. */
const WORK_ENDED = `(select max(i.state_since) from sprout_offers o join item_rows i on i.id = o.item_id where o.conversation_id = c.id and i.class = 'done')`;

/** When a settled conversation whose work (`i`) is over is deleted: a day after the last of its last word, its settling, and the work's end. */
export const GOES_AT = `greatest(c.updated_at, c.settled_at, ${OVER_AT}) + make_interval(hours => ${FINISHED_KEPT_HOURS})`;

/** What one pass did: the conversations it settled and those it deleted or hid. */
export interface Tidied {
  readonly settled: string[];
  readonly removed: string[];
  readonly hidden: string[];
}

/** The day conversations whose day ended where their person is, less those brought back since. The device's zone, for a person whose day follows it, is the one they last wrote from. */
async function daysOver(ctx: AppContext, at: Date): Promise<string[]> {
  const rows = await ctx.db.query<{ id: string; user_id: string; day: string; unsettled_at: Date | null; zone: string | null }>(
    `select c.id, c.user_id, c.day, c.unsettled_at, (select q.zone from sprout_queue q where q.conversation_id = c.id and q.zone is not null order by q.created_at desc limit 1) as zone
      from sprout_conversations c where c.day is not null and c.settled_at is null and c.state not in ('working', 'waiting')`,
  );
  const over: string[] = [];
  for (const r of rows) {
    const zone = await zoneOfPerson(ctx, r.user_id, r.zone ?? undefined);
    if (r.day < clockIn(zone, at).day && !(r.unsettled_at && clockIn(zone, r.unsettled_at).day > r.day)) over.push(r.id);
  }
  return over;
}

/** Tells each person's list that these of theirs changed, and the people of the items the conversations work (VAN-5085). */
async function tellSettled(tx: Db, rows: readonly Settled[]): Promise<void> {
  await tellItemPeople(tx, rows.filter((r) => r.works).map((r) => r.id));
  const byPerson = new Map<string, string[]>();
  for (const r of rows) byPerson.set(r.user_id, [...(byPerson.get(r.user_id) ?? []), r.id]);
  for (const [userId, ids] of byPerson) await tx.notify(channelName(SPROUT_PERSON_PREFIX, userId), ids.join(','));
}

/** Builders at rest, done with their turn, that their person did not bring back since it ended. */
const BUILDER_RESTS = `c.works = 'start' and c.settled_at is null and c.state = 'done' and (c.brought_back_at is null or c.brought_back_at < c.ended_at)`;

/** Shelves the builders at rest whose item cannot go on. Few rest, so they are read first, and what an item waits on only for those. One written to in between is left. */
async function shelveBuilders(tx: Db, only: string, args: readonly unknown[]): Promise<Settled[]> {
  return tx.query<Settled>(
    `with resting as materialized (select c.id, c.item_id, c.sent_at from sprout_conversations c where ${BUILDER_RESTS} ${only} and ${AT_REST})
     update sprout_conversations c set settled_at = now(), settled_why = 'paused', brought_back_at = null
       from resting r join items i on i.id = r.item_id
      where c.id = r.id and ${BUILDER_RESTS} and c.sent_at is not distinct from r.sent_at and i.class in ('not-started', 'in-progress') and ${CANNOT_GO_ON}
      returning c.id, c.user_id, c.works`,
    [...args],
  );
}

/** Settles the conversations whose work is over and the builders whose item cannot go on, and brings back those the hub settled whose item is in their step again; of all, or of these items'. */
export async function settleFinished(tx: Db, items?: readonly string[]): Promise<string[]> {
  const only = items ? 'and c.item_id = any($1::text[])' : '';
  const args = items ? [items] : [];
  const back = await tx.query<Settled>(`update sprout_conversations c set settled_at = null, settled_why = null, unsettled_at = now() where c.settled_why = 'finished' ${only} and ${UNFINISHED} returning c.id, c.user_id, c.works`, args);
  const settled = await tx.query<Settled>(`update sprout_conversations c set settled_at = now(), settled_why = 'finished', brought_back_at = null where c.settled_at is null and c.works is not null ${only} and ${AT_REST} and ${READ} returning c.id, c.user_id, c.works`, args);
  const shelved = await shelveBuilders(tx, only, args);
  await tellSettled(tx, [...back, ...settled, ...shelved]);
  return [...settled, ...shelved].map((r) => r.id);
}

/** Settles the conversations of days that ended, finished ones, and quiet ones, and deletes finished ones a day on. Answers what it did; `removed` names the conversations whose files go next. */
export async function tidyConversations(ctx: AppContext, at: Date = new Date()): Promise<Tidied> {
  const over = await daysOver(ctx, at);
  return ctx.db.transaction(async (tx) => {
    const days = await settleDays(tx, over);
    const finished = await settleFinished(tx);
    const quiet = await tx.query<Settled>(
      `update sprout_conversations c set settled_at = now(), settled_why = 'quiet', brought_back_at = null
        where c.settled_at is null and ${AT_REST} and not ${UNFINISHED} and not ${WORK_OPEN}
          and greatest(c.updated_at, c.visited_at, c.unsettled_at, ${WORK_ENDED}) < now() - make_interval(days => $1)
        returning c.id, c.user_id, c.works`,
      [SETTLE_AFTER_DAYS],
    );
    const old = await tx.query<{ id: string }>(
      `select c.id from sprout_conversations c
        where c.settled_at is not null and c.works is not null and ${AT_REST} and ${READY}
          and (select ${GOES_AT} from item_rows i where i.id = c.item_id) < now()
        for update skip locked`,
    );
    const gone = await removeConversations(tx, old.map((r) => r.id));
    await tellSettled(tx, [...days, ...quiet]);
    return { settled: [...days.map((r) => r.id), ...finished, ...quiet.map((r) => r.id)], ...gone };
  });
}

interface Settled {
  readonly id: string;
  readonly user_id: string;
  readonly works: string | null;
}

/** Settles those of the ended days' conversations that are still at rest. */
async function settleDays(tx: Db, ids: readonly string[]): Promise<Settled[]> {
  if (!ids.length) return [];
  return tx.query<Settled>(`update sprout_conversations c set settled_at = now(), settled_why = 'day', brought_back_at = null where c.id = any($1::text[]) and c.settled_at is null and c.state <> 'waiting' and ${AT_REST} returning c.id, c.user_id, c.works`, [ids]);
}
