/**
 * Sprout's conversations (VAN-5027): each person's own. Every read here
 * names its owner, so no route can hand one person's conversation to
 * another, an admin included. A conversation changes only by appending
 * events through `append`, which numbers them, keeps the row's summary in
 * step, and tells the conversation's listeners on every copy of the hub
 * after the commit.
 */
import type { Db } from '../db/db.ts';
import { channelName, keepable, maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { enqueue as enqueueJob } from '../worker/jobs.ts';
import { NOT_HELD, type Hold } from './records.ts';
import { HttpError } from '../http.ts';
import { COMPACT, SHOW_TOOLS, type Ask, type ConversationEvent, type ConversationState, type ConversationSummary, type Effort, type EventBody, type PageRef, type SproutAttachment, type SettledWhy } from './contract.ts';
import type { ChatMark } from './mark-shape.ts';
import type { GoPoints } from '../go/acts.ts';
import type { NewsLine } from '../tracking/wake-words.ts';
import { tellItemPeople, type Works } from './on-item.ts';
import { queueGoPass } from '../tracking/go-queue.ts';
import { queueRunNotice } from '../tracking/run-notice-queue.ts';

/** A conversation's stream: its listeners hear the newest `seq`, then read what they lack. */
export const CONVERSATION_CHANNEL_PREFIX = 'vantage_sprout';
/** A person's own list: it hears a conversation's id when its summary changes. */
export const SPROUT_PERSON_PREFIX = 'vantage_sprout_person';

export interface ConversationRow {
  readonly id: string;
  /** Begun while the organization kept conversations as records (VAN-5029): a delete hides it, and the hub removes it once the floor has passed. */
  readonly kept: boolean;
  readonly org_id: string;
  readonly user_id: string;
  readonly title: string;
  readonly state: ConversationState;
  readonly model: string;
  /** The model its last turn ran on, by its exact id; none before its first. */
  readonly ran: string | null;
  readonly effort: Effort | null;
  /** The persona it follows; none before its first turn names one. */
  readonly persona: string | null;
  /** The builder it is, by the name the estate's shed declares; none for a chat, or a build no builder is declared for. */
  readonly builder: string | null;
  /** The machine it runs on (ORC-0077): the shared host, or one of its person's. */
  readonly host: string;
  /** The agent it runs in, as its host names it (ORC-0077 point 2); none until its host says. */
  readonly template: string | null;
  /** The fired job's run it is, null for a person's own (ORC-0077 point 1): its install's budget pays for it, and its person's list leaves it out. */
  readonly job_run: string | null;
  /** A space job's conversation: the space it belongs to, whose owners read it (ORC-0077 point 1). */
  readonly space_id: string | null;
  /** The item it was opened from, and how it works it: a step's button or Start (VAN-5085); none for a card's Ask. */
  readonly item_id: string | null;
  readonly works: Works | null;
  /** The state its item stood in as a step's button opened it (VAN-5087); none for any other. */
  readonly step: string | null;
  /** The thing Ask Sprout opened it on, by its lasting key (thing-chat.ts); a person has one for each. None for any other. */
  readonly about_key: string | null;
  /** A bigint: Postgres reads it as a string, PGlite as a number. */
  readonly seq: string | number;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly pinned_at: Date | null;
  readonly pin_key: string | null;
  readonly active_key: string | null;
  readonly settled_at: Date | null;
  readonly unsettled_at: Date | null;
  /** Why the hub settled it by itself (VAN-5087); none when its person did. */
  readonly settled_why: SettledWhy | null;
  readonly snoozed_until: Date | null;
  readonly snoozed_at: Date | null;
  readonly visited_at: Date | null;
  readonly sent_at: Date | null;
  readonly ended_at: Date | null;
  readonly state_at: Date | null;
  readonly forked_from: string | null;
  readonly side: boolean;
  /** The day it is its person's conversation for, YYYY-MM-DD in their zone; a one-off has none. */
  readonly day: string | null;
  /** The space its person keeps it in (space.ts), by id; never one it is read by. */
  readonly in_space: string | null;
}

const iso = (d: Date | null | undefined): string | undefined => (d ? d.toISOString() : undefined);

/** A conversation as its list holds it, with the mark of the item it was opened on and the space it belongs to, for its person (marks.ts). */
export function summaryOf(r: ConversationRow, mark?: ChatMark, space?: ConversationSummary['space'], work?: ConversationSummary['work']): ConversationSummary {
  const list: Record<string, string | undefined> = {
    pinnedAt: iso(r.pinned_at),
    pinKey: r.pin_key ?? undefined,
    activeKey: r.active_key ?? undefined,
    settledAt: iso(r.settled_at),
    unsettledAt: iso(r.unsettled_at),
    settledWhy: r.settled_at ? (r.settled_why ?? undefined) : undefined,
    snoozedUntil: iso(r.snoozed_until),
    snoozedAt: iso(r.snoozed_at),
    visitedAt: iso(r.visited_at),
    sentAt: iso(r.sent_at),
    endedAt: iso(r.ended_at),
    stateAt: iso(r.state_at),
    forkedFrom: r.forked_from ?? undefined,
  };
  // Only what is set goes on the wire.
  const set = Object.fromEntries(Object.entries(list).filter(([, v]) => v !== undefined));
  return { id: r.id, title: r.title, state: r.state, model: r.model, ...(r.ran ? { ran: r.ran } : {}), ...(r.effort ? { effort: r.effort } : {}), ...(r.persona ? { persona: r.persona } : {}), host: r.host, ...(r.template ? { template: r.template } : {}), createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), seq: Number(r.seq), ...set, ...(r.side ? { side: true as const } : {}), ...(r.day ? { day: r.day } : {}), ...(mark ? { mark } : {}), ...(space ? { space } : {}), ...(work ? { work } : {}) };
}

export interface Owner {
  readonly orgId: string;
  readonly userId: string;
}

/** A new conversation. With `host`, one that runs on that machine of its person's (ORC-0077): the caller holds the machine to being theirs. With `template`, the agent template it runs on, which the caller held to one its person may use. With `aboutKey`, its person's one conversation on that thing. With `inSpace`, one its person keeps in that space (space.ts), which the caller held to one they may open. With `builder`, the builder it is. */
export async function createConversation(db: Db, owner: Owner, model: string, host: string, template?: string, jobRun?: string, item?: { readonly id: string; readonly works?: Works | undefined }, aboutKey?: string, inSpace?: string, builder?: string): Promise<ConversationRow> {
  const id = `cnv_${randomId()}`;
  return db.transaction(async (tx) => {
    // Its template is the one picked, else the agent its machine last said it runs; a machine not heard from yet says so when the conversation opens there.
    const rows = await tx.query<ConversationRow>(
      `insert into sprout_conversations (id, org_id, user_id, model, host, template, job_run, item_id, works, about_key, in_space, builder, step) values ($1, $2, $3, $4, $5, coalesce($6, (select agent from sprout_hosts where org_id = $2 and user_id = $3 and machine = $5)), $7, $8, $9, $10, $11, $12, (select state from item_rows where id = $8 and $9::text = 'step')) returning *`,
      [id, owner.orgId, owner.userId, model, host, template ?? null, jobRun ?? null, item?.id ?? null, item?.works ?? null, aboutKey ?? null, inSpace ?? null, builder ?? null],
    );
    await tx.query('insert into sprout_hosted (conversation_id) values ($1)', [id]);
    await tx.notify(channelName(SPROUT_PERSON_PREFIX, owner.userId), id);
    // A conversation that works an item shows on it at once (VAN-5085).
    if (item?.works) await tellItemPeople(tx, [id]);
    return rows[0]!;
  });
}

/**
 * The person's conversation for a day, made at their first message of it
 * (VAN-5042 point 5). Two first messages at once make one: the second finds
 * the first's.
 */
export async function dayConversation(db: Db, owner: Owner, model: string, day: string, title: string, place: { readonly host: string; readonly template?: string }): Promise<{ readonly row: ConversationRow; readonly made: boolean }> {
  const id = `cnv_${randomId()}`;
  const made = await db.transaction(async (tx) => {
    const [row] = await tx.query<ConversationRow>(
      'insert into sprout_conversations (id, org_id, user_id, model, day, title, host, template) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (org_id, user_id, day) where day is not null do nothing returning *',
      [id, owner.orgId, owner.userId, model, day, title, place.host, place.template ?? null],
    );
    // The day's conversation runs on its host as any other does (ORC-0080).
    if (row) await tx.query('insert into sprout_hosted (conversation_id) values ($1)', [id]);
    return row;
  });
  if (made) {
    await db.notify(channelName(SPROUT_PERSON_PREFIX, owner.userId), id);
    return { row: made, made: true };
  }
  const row = await maybe<ConversationRow>(db, 'select * from sprout_conversations where org_id = $1 and user_id = $2 and day = $3', [owner.orgId, owner.userId, day]);
  if (!row) throw new HttpError(409, "today's conversation was just deleted; send again");
  return { row, made: false };
}

/** A person's conversations, newest first, every one not settled before any settled one, so a long settled shelf never pushes out a pinned one. */
export async function listConversations(db: Db, owner: Owner, limit: number): Promise<ConversationRow[]> {
  return db.query<ConversationRow>('select * from sprout_conversations where org_id = $1 and user_id = $2 and job_run is null order by (settled_at is null) desc, updated_at desc limit $3', [owner.orgId, owner.userId, limit]);
}

/** The owner's conversation; one that is missing and one that is someone else's answer alike, so neither is told from the other. A space job's is its space's, never its installer's own. */
export async function ownConversation(db: Db, owner: Owner, id: string): Promise<ConversationRow> {
  const row = await maybe<ConversationRow>(db, 'select * from sprout_conversations where id = $1 and org_id = $2 and user_id = $3 and space_id is null', [id, owner.orgId, owner.userId]);
  if (!row) throw new HttpError(404, 'no such conversation');
  return row;
}

/** A conversation by id alone, for the hub's own reads that name no owner. */
export async function conversationById(db: Db, id: string): Promise<ConversationRow | undefined> {
  return maybe<ConversationRow>(db, 'select * from sprout_conversations where id = $1', [id]);
}

/** The hub put it away: a builder whose item waits, or a plan's read that gave its answer. */
const HUB_AWAY = "(settled_why = 'paused' or (settled_why = 'finished' and works = 'refresh'))";

/** The hub's own work on a quiet conversation (quiet.ts): it keeps its place in its person's list, and nothing in it is new to them. */
const isUpkeep = (b: EventBody): boolean => ((b.kind === 'sent' || b.kind === 'queued') && b.hub === true && b.text === COMPACT) || (b.kind === 'turn.ended' && b.upkeep === true);

/** The summary columns an event moves, beside the place and the time every event moves. */
function summaryChange(bodies: readonly EventBody[]): { sql: string; params: unknown[] } {
  // The last event of a kind in the batch is the one that holds.
  const last = new Map<string, string | null>();
  for (const b of bodies) {
    if (b.kind === 'state') last.set('state', b.state);
    else if (b.kind === 'titled') last.set('title', b.title);
    else if (b.kind === 'model') last.set('model', b.model);
    else if (b.kind === 'persona') last.set('persona', b.persona);
    else if (b.kind === 'effort') last.set('effort', b.effort);
    // A turn whose model its host did not say, as one the hub ended itself, leaves the last one known.
    else if ((b.kind === 'turn.started' || b.kind === 'turn.ended') && b.model) last.set('ran', b.model);
  }
  // The times the list reads. A message brings a settled conversation back, from the time it came back.
  const times = new Set<string>();
  for (const b of bodies) {
    if (isUpkeep(b)) continue;
    if (b.kind === 'sent' || b.kind === 'queued') times.add(', sent_at = now(), unsettled_at = case when settled_at is null then unsettled_at else now() end, settled_at = null, settled_why = null, active_key = null');
    else if (b.kind === 'turn.ended') times.add(', ended_at = now()');
    // An agent the hub put off the list may begin a turn itself, as work it left running ends: it works, so it is back in the list.
    else if (b.kind === 'turn.started' && !bodies.some((x) => x.kind === 'sent' || x.kind === 'queued')) times.add(`, unsettled_at = case when ${HUB_AWAY} then now() else unsettled_at end, settled_at = case when ${HUB_AWAY} then null else settled_at end, settled_why = case when ${HUB_AWAY} then null else settled_why end`);
    else if (b.kind === 'state') times.add(', state_at = now()');
  }
  return { sql: [...last.keys()].map((c, i) => `, ${c} = $${i + 3}`).join('') + [...times].join(''), params: [...last.values()] };
}

/** What changes how a conversation shows on the item it works, with no change to its own row. */
const ON_ITEM: ReadonlySet<EventBody['kind']> = new Set(['host', 'queue.waiting', 'ask', 'ask.answered', 'act.held', 'act.settled']);

export interface AppendOptions {
  /** More to change with the events, in their transaction: all of it is kept, or none. */
  readonly also?: (tx: Db) => Promise<void>;
  /** The events tell of a turn long ended, kept after the fact: the conversation keeps its place in its person's list. */
  readonly quiet?: true;
}

/** Appends events in order and answers them numbered. Listeners hear the last place after the commit. */
export async function append(db: Db, conversationId: string, bodies: readonly EventBody[], o: AppendOptions = {}): Promise<ConversationEvent[]> {
  if (bodies.length === 0) return [];
  return db.transaction((tx) => appendIn(tx, conversationId, bodies, o));
}

/** Appends events inside a transaction its caller holds, so they are kept with what the caller changes or not at all. */
export async function appendIn(tx: Db, conversationId: string, bodies: readonly EventBody[], o: AppendOptions = {}): Promise<ConversationEvent[]> {
  if (bodies.length === 0) return [];
  const change = summaryChange(bodies);
  const row = await maybe<{ seq: string | number; org_id: string; user_id: string; works: Works | null; job_run: string | null }>(tx, `update sprout_conversations set seq = seq + $2${o.quiet ? '' : ', updated_at = now()'}${change.sql} where id = $1 returning seq, org_id, user_id, works, job_run`, [conversationId, bodies.length, ...change.params]);
  if (!row) throw new HttpError(404, 'no such conversation');
  await o.also?.(tx);
  const last = Number(row.seq);
  const first = last - bodies.length + 1;
  const at = await tx.query<{ at: Date }>('insert into sprout_events (conversation_id, seq, body) select $1, s, b from unnest($2::bigint[], $3::jsonb[]) as e(s, b) returning at', [
    conversationId,
    bodies.map((_, i) => first + i),
    bodies.map((b) => keepable(JSON.stringify(b))),
  ]);
  const when = (at[0]?.at ?? new Date()).toISOString();
  await tx.notify(channelName(CONVERSATION_CHANNEL_PREFIX, conversationId), String(last));
  if (change.sql) await tx.notify(channelName(SPROUT_PERSON_PREFIX, row.user_id), conversationId);
  // Where it stands, what it holds for its person, and whether its machine is away show on the item it works, by its opening or its claim (VAN-5085).
  if (change.sql || (row.works && bodies.some((b) => ON_ITEM.has(b.kind)))) await tellItemPeople(tx, [conversationId]);
  // A start that failed is its order's to say, so its person may press it again (VAN-3211).
  if (row.works === 'start' && bodies.some((b) => b.kind === 'state' && b.state === 'failed')) await enqueueJob(tx, { orgId: row.org_id, kind: 'go-pass', payload: { failed: conversationId }, dedupeKey: `start-failed:${conversationId}` });
  // What a started run holds for its person reaches them where they are (ORC-0069 point 9).
  if (row.works === 'start' && !row.job_run)
    for (const b of bodies) if (b.kind === 'ask' || b.kind === 'act.held') await queueRunNotice(tx, row.org_id, b.kind === 'ask' ? { conversation: conversationId, ask: b.ask } : { conversation: conversationId, act: b.act });
  // The work an agent of the hub's held is free once it stops, so a start its lock held goes on (tracking/lock.ts).
  if ((row.works === 'refresh' || row.job_run) && bodies.some((b) => b.kind === 'state' && b.state !== 'working')) await queueGoPass(tx, row.org_id);
  return bodies.map((b, i) => ({ ...b, seq: first + i, at: when }));
}

/** Events after `after`, in order, at most `limit`. */
export async function eventsAfter(db: Db, conversationId: string, after: number, limit: number): Promise<ConversationEvent[]> {
  const rows = await db.query<{ seq: string | number; at: Date; body: EventBody }>('select seq, at, body from sprout_events where conversation_id = $1 and seq > $2 order by seq limit $3', [conversationId, after, limit]);
  return rows.map((r) => ({ ...r.body, seq: Number(r.seq), at: r.at.toISOString() }));
}

/** What Sprout still waits on for this ask: its body, while no answer is written. */
export async function waitingAsk(db: Db, conversationId: string, ask: string): Promise<Ask | undefined> {
  const rows = await db.query<{ body: EventBody }>(
    `select body from sprout_events where conversation_id = $1 and body->>'kind' = 'ask' and body->>'ask' = $2
       and not exists (select 1 from sprout_events a where a.conversation_id = $1 and a.body->>'kind' = 'ask.answered' and a.body->>'ask' = $2)
     limit 1`,
    [conversationId, ask],
  );
  const body = rows[0]?.body;
  return body?.kind === 'ask' ? body.body : undefined;
}

/** The page a call of Sprout's drew, from what the call carried; none when the call drew no page. */
export async function drawnPage(db: Db, conversationId: string, call: string): Promise<string | undefined> {
  const rows = await db.query<{ html: unknown }>(
    `select body->'input'->'html' as html from sprout_events where conversation_id = $1 and body->>'kind' = 'tool.started' and body->>'call' = $2 and body->>'name' = $3 limit 1`,
    [conversationId, call, SHOW_TOOLS.page],
  );
  const html = rows[0]?.html;
  return typeof html === 'string' ? html : undefined;
}

/** How a message joins the line. */
export interface Enqueue {
  /** The page it was written on. */
  readonly page?: PageRef | undefined;
  /** The hub sent it, not its person at the keyboard. */
  readonly scheduled?: boolean;
  /** The time zone of the device it was written on. */
  readonly zone?: string | undefined;
  /** It goes ahead of the rest that wait. */
  readonly ahead?: boolean;
  /** Its turn begins a new session. */
  readonly fresh?: boolean;
  /** The files sent with it, already kept under the conversation. */
  readonly attachments?: readonly SproutAttachment[] | undefined;
  /** What a door outside the hub handed in with it, which the person said yes to. */
  readonly points?: GoPoints | undefined;
  /** It wakes the chief of staff: what is new, one line for each thing, as the chat draws it. */
  readonly news?: readonly NewsLine[] | undefined;
}

/**
 * Keeps a message until a turn takes it. A message a schedule sent is let in
 * after every person's own. One sent `ahead` is taken before the rest of its
 * conversation that wait. The caller wakes the conversation's host.
 */
export async function enqueue(db: Db, conversationId: string, text: string, o: Enqueue = {}): Promise<string> {
  const id = `msg_${randomId()}`;
  const { page, scheduled = false, zone, ahead = false, fresh = false, news } = o;
  const files = o.attachments?.length ? o.attachments : undefined;
  const points = o.points;
  await db.query('insert into sprout_queue (id, conversation_id, text, page, scheduled, zone, ahead, fresh, attachments, points, news) values ($1, $2, $3, $4, $5, $6, case when $7 then now() end, $8, $9, $10, $11)', [id, conversationId, text, page ? JSON.stringify(page) : null, scheduled, zone ?? null, ahead, fresh, files ? JSON.stringify(files) : null, points ? JSON.stringify(points) : null, news ? JSON.stringify(news) : null]);
  await append(db, conversationId, [{ kind: 'queued', id, text, ...(scheduled ? { hub: true as const } : {}), ...(page ? { page } : {}), ...(fresh ? { fresh: true as const } : {}), ...(files ? { attachments: files } : {}), ...(points ? { points } : {}), ...(news ? { news } : {}) }, ...(ahead ? [{ kind: 'queue.ahead' as const, id }] : [])]);
  return id;
}

/** A message a turn has: taken, naming its turn, and not done. */
export const RUNNING = "q.state = 'taken' and q.turn is not null and q.steered is null";

/** The turn that had the message ended. */
export async function finishMessage(tx: Db, id: string): Promise<void> {
  await tx.query("update sprout_queue set state = 'done' where id = $1", [id]);
}

/** Changes a waiting message's text; false when a turn already took it. */
export async function editQueued(db: Db, conversationId: string, id: string, text: string): Promise<boolean> {
  const rows = await db.query("update sprout_queue set text = $3 where id = $2 and conversation_id = $1 and state = 'queued' returning id", [conversationId, id, text]);
  if (rows.length) await append(db, conversationId, [{ kind: 'queue.edited', id, text }]);
  return rows.length > 0;
}

export async function dropQueued(db: Db, conversationId: string, id: string): Promise<boolean> {
  const rows = await db.query("update sprout_queue set state = 'dropped' where id = $2 and conversation_id = $1 and state = 'queued' returning id", [conversationId, id]);
  if (rows.length) await append(db, conversationId, [{ kind: 'queue.dropped', id }]);
  return rows.length > 0;
}

/** Puts a waiting message ahead of the rest, so the next turn takes it; false when a turn already took it. */
export async function aheadQueued(db: Db, conversationId: string, id: string): Promise<boolean> {
  const rows = await db.query("update sprout_queue set ahead = now() where id = $2 and conversation_id = $1 and state = 'queued' returning id", [conversationId, id]);
  if (rows.length) await append(db, conversationId, [{ kind: 'queue.ahead', id }]);
  return rows.length > 0;
}

/** Deletes a person's conversations; all of them when `ids` is absent. Answers the ids it deleted, whose files go next. */
export async function deleteConversations(db: Db, owner: Owner, ids?: readonly string[]): Promise<{ readonly removed: string[]; readonly hidden: string[] }> {
  return db.transaction(async (tx) => {
    const which = ids ? 'and id = any($3::text[])' : '';
    const args = ids ? [owner.orgId, owner.userId, ids] : [owner.orgId, owner.userId];
    const chosen = (await tx.query<{ id: string }>(`select id from sprout_conversations where org_id = $1 and user_id = $2 ${which}`, args)).map((r) => r.id);
    return removeConversations(tx, chosen);
  });
}

/**
 * Takes these conversations out of their people's lists for good, whoever
 * they belong to. A kept one leaves the list at once and stays a record
 * until the sweep removes it (VAN-5029); any other is deleted. Its item's people and its own person are told.
 * Answers the ids deleted, whose files go next, and those hidden. Run it
 * inside a transaction.
 */
export async function removeConversations(tx: Db, ids: readonly string[]): Promise<{ readonly removed: string[]; readonly hidden: string[] }> {
  if (!ids.length) return { removed: [], hidden: [] };
  // Told before they go: an item a deleted conversation worked shows it no more (VAN-5085).
  await tellItemPeople(tx, ids);
  const hidden = await tx.query<{ id: string; user_id: string }>('update sprout_conversation_rows set hidden_at = now(), day = null where id = any($1::text[]) and kept and hidden_at is null returning id, user_id', [ids]);
  const removed = await tx.query<{ id: string; user_id: string }>('delete from sprout_conversations where id = any($1::text[]) and not kept returning id, user_id', [ids]);
  const byPerson = new Map<string, string[]>();
  for (const g of [...removed, ...hidden]) byPerson.set(g.user_id, [...(byPerson.get(g.user_id) ?? []), g.id]);
  for (const [userId, gone] of byPerson) await tx.notify(channelName(SPROUT_PERSON_PREFIX, userId), gone.join(','));
  return { removed: removed.map((g) => g.id), hidden: hidden.map((g) => g.id) };
}

/** What the sweep keeps past a conversation's age: in records, the floor and the holds. */
export interface Keeping {
  readonly floorDays: number;
  readonly holds: readonly Hold[];
}

/** The conversations the sweep lets go of: $1 the organization, $2 the days kept, $3 the floor, $4 the holds. */
const PAST_KEEPING = `c.org_id = $1 and c.state <> 'working' and (
  (not c.kept and c.updated_at < now() - make_interval(days => $2))
  or (c.kept and (c.hidden_at is not null or c.updated_at < now() - make_interval(days => $2)) and c.updated_at < now() - make_interval(days => $3) and ${NOT_HELD(4)}))`;

/** How many conversations the next sweep would delete, without deleting them. */
export async function countOlderThan(db: Db, orgId: string, days: number, keeping: Keeping = { floorDays: 0, holds: [] }): Promise<number> {
  const [r] = await db.query<{ n: number }>(`select count(*)::int as n from sprout_conversation_rows c where ${PAST_KEEPING}`, [orgId, days, keeping.floorDays, JSON.stringify(keeping.holds)]);
  return Number(r?.n ?? 0);
}

/**
 * Deletes the organization's conversations untouched for `days`, and the
 * kept ones hidden or untouched once the floor has passed and no hold covers
 * them; answers their ids.
 */
export async function deleteOlderThan(db: Db, orgId: string, days: number, keeping: Keeping = { floorDays: 0, holds: [] }): Promise<string[]> {
  const gone = await db.query<{ id: string }>(`delete from sprout_conversation_rows c where ${PAST_KEEPING} returning id`, [orgId, days, keeping.floorDays, JSON.stringify(keeping.holds)]);
  return gone.map((g) => g.id);
}
