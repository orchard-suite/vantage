/**
 * Sprout's conversations (VAN-5027): each person's own. Every read here
 * names its owner, so no route can hand one person's conversation to
 * another, an admin included. A conversation changes only by appending
 * events through `append`, which numbers them, keeps the row's summary in
 * step, and tells the conversation's listeners on every copy of the hub
 * after the commit.
 */
import type { Db } from '../db/db.ts';
import { channelName, maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import type { ConversationEvent, ConversationMode, ConversationState, ConversationSummary, EventBody, PageRef } from './contract.ts';

/** A conversation's stream: its listeners hear the newest `seq`, then read what they lack. */
export const CONVERSATION_CHANNEL_PREFIX = 'vantage_sprout';
/** A person's own list: it hears a conversation's id when its summary changes. */
export const SPROUT_PERSON_PREFIX = 'vantage_sprout_person';
/** Every copy of the hub hears a conversation's id when a message waits for a runner. */
export const SPROUT_WORK_CHANNEL = 'vantage_sprout_work';

export interface ConversationRow {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly title: string;
  readonly state: ConversationState;
  readonly model: string;
  readonly mode: ConversationMode;
  readonly session_id: string | null;
  /** The copy of the hub that runs it now, and until when, if any does. */
  readonly runner: string | null;
  readonly runner_until: Date | null;
  /** A bigint: Postgres reads it as a string, PGlite as a number. */
  readonly seq: string | number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export function summaryOf(r: ConversationRow): ConversationSummary {
  return { id: r.id, title: r.title, state: r.state, model: r.model, mode: r.mode, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), seq: Number(r.seq) };
}

export interface Owner {
  readonly orgId: string;
  readonly userId: string;
}

export async function createConversation(db: Db, owner: Owner, model: string): Promise<ConversationRow> {
  const id = `cnv_${randomId()}`;
  const rows = await db.query<ConversationRow>('insert into sprout_conversations (id, org_id, user_id, model) values ($1, $2, $3, $4) returning *', [id, owner.orgId, owner.userId, model]);
  await db.notify(channelName(SPROUT_PERSON_PREFIX, owner.userId), id);
  return rows[0]!;
}

/** A person's conversations, newest first. */
export async function listConversations(db: Db, owner: Owner, limit: number): Promise<ConversationRow[]> {
  return db.query<ConversationRow>('select * from sprout_conversations where org_id = $1 and user_id = $2 order by updated_at desc limit $3', [owner.orgId, owner.userId, limit]);
}

/** The owner's conversation; one that is missing and one that is someone else's answer alike, so neither is told from the other. */
export async function ownConversation(db: Db, owner: Owner, id: string): Promise<ConversationRow> {
  const row = await maybe<ConversationRow>(db, 'select * from sprout_conversations where id = $1 and org_id = $2 and user_id = $3', [id, owner.orgId, owner.userId]);
  if (!row) throw new HttpError(404, 'no such conversation');
  return row;
}

/** The runner's read: a conversation by id alone, for the copy that holds its lease. */
export async function conversationById(db: Db, id: string): Promise<ConversationRow | undefined> {
  return maybe<ConversationRow>(db, 'select * from sprout_conversations where id = $1', [id]);
}

/** The summary columns an event moves, beside the place and the time every event moves. */
function summaryChange(bodies: readonly EventBody[]): { sql: string; params: unknown[] } {
  // The last event of a kind in the batch is the one that holds.
  const last = new Map<string, string>();
  for (const b of bodies) {
    if (b.kind === 'state') last.set('state', b.state);
    else if (b.kind === 'titled') last.set('title', b.title);
    else if (b.kind === 'model') last.set('model', b.model);
    else if (b.kind === 'mode') last.set('mode', b.mode);
  }
  return { sql: [...last.keys()].map((c, i) => `, ${c} = $${i + 3}`).join(''), params: [...last.values()] };
}

/** Appends events in order and answers them numbered. Listeners hear the last place after the commit. */
export async function append(db: Db, conversationId: string, bodies: readonly EventBody[]): Promise<ConversationEvent[]> {
  if (bodies.length === 0) return [];
  return db.transaction(async (tx) => {
    const change = summaryChange(bodies);
    const row = await maybe<{ seq: string | number; user_id: string }>(tx, `update sprout_conversations set seq = seq + $2, updated_at = now()${change.sql} where id = $1 returning seq, user_id`, [conversationId, bodies.length, ...change.params]);
    if (!row) throw new HttpError(404, 'no such conversation');
    const last = Number(row.seq);
    const first = last - bodies.length + 1;
    const at = await tx.query<{ at: Date }>('insert into sprout_events (conversation_id, seq, body) select $1, s, b from unnest($2::bigint[], $3::jsonb[]) as e(s, b) returning at', [
      conversationId,
      bodies.map((_, i) => first + i),
      bodies.map((b) => JSON.stringify(b)),
    ]);
    const when = (at[0]?.at ?? new Date()).toISOString();
    await tx.notify(channelName(CONVERSATION_CHANNEL_PREFIX, conversationId), String(last));
    if (change.params.length) await tx.notify(channelName(SPROUT_PERSON_PREFIX, row.user_id), conversationId);
    return bodies.map((b, i) => ({ ...b, seq: first + i, at: when }));
  });
}

/** Events after `after`, in order, at most `limit`. */
export async function eventsAfter(db: Db, conversationId: string, after: number, limit: number): Promise<ConversationEvent[]> {
  const rows = await db.query<{ seq: string | number; at: Date; body: EventBody }>('select seq, at, body from sprout_events where conversation_id = $1 and seq > $2 order by seq limit $3', [conversationId, after, limit]);
  return rows.map((r) => ({ ...r.body, seq: Number(r.seq), at: r.at.toISOString() }));
}

export interface Waiting {
  readonly id: string;
  readonly text: string;
  readonly page: PageRef | null;
}

/** Keeps a message until a turn takes it, and wakes a runner. */
export async function enqueue(db: Db, conversationId: string, text: string, page: PageRef | undefined): Promise<string> {
  const id = `msg_${randomId()}`;
  await db.query('insert into sprout_queue (id, conversation_id, text, page) values ($1, $2, $3, $4)', [id, conversationId, text, page ? JSON.stringify(page) : null]);
  await append(db, conversationId, [{ kind: 'queued', id, text, ...(page ? { page } : {}) }]);
  await db.notify(SPROUT_WORK_CHANNEL, conversationId);
  return id;
}

/** The oldest waiting message, marked taken so no other turn takes it. */
export async function takeNext(db: Db, conversationId: string): Promise<Waiting | undefined> {
  return maybe<Waiting>(
    db,
    `update sprout_queue set state = 'taken' where id = (select id from sprout_queue where conversation_id = $1 and state = 'queued' order by created_at limit 1 for update skip locked) returning id, text, page`,
    [conversationId],
  );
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

/** Takes the right to run a conversation for `ms`, when nobody holds it or the holder is this copy. */
export async function takeLease(db: Db, conversationId: string, runner: string, ms: number): Promise<boolean> {
  const rows = await db.query(
    `update sprout_conversations set runner = $2, runner_until = now() + make_interval(secs => $3::double precision / 1000)
      where id = $1 and (runner is null or runner = $2 or runner_until < now()) returning id`,
    [conversationId, runner, ms],
  );
  return rows.length > 0;
}

/** Holds every lease this copy runs for another `ms`; answers the ones it no longer holds. */
export async function renewLeases(db: Db, runner: string, ids: readonly string[], ms: number): Promise<string[]> {
  if (ids.length === 0) return [];
  const kept = await db.query<{ id: string }>(`update sprout_conversations set runner_until = now() + make_interval(secs => $3::double precision / 1000) where id = any($2::text[]) and runner = $1 returning id`, [runner, ids, ms]);
  const held = new Set(kept.map((r) => r.id));
  return ids.filter((id) => !held.has(id));
}

export async function releaseLease(db: Db, conversationId: string, runner: string): Promise<void> {
  await db.query('update sprout_conversations set runner = null, runner_until = null where id = $1 and runner = $2', [conversationId, runner]);
}

/** Conversations with a message waiting and no copy running them: a runner that stopped left them. */
export async function unattended(db: Db, limit: number): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    `select distinct c.id from sprout_conversations c join sprout_queue q on q.conversation_id = c.id and q.state = 'queued'
      where c.runner is null or c.runner_until < now() limit $1`,
    [limit],
  );
  return rows.map((r) => r.id);
}

export async function setSession(db: Db, conversationId: string, sessionId: string): Promise<void> {
  await db.query('update sprout_conversations set session_id = $2 where id = $1 and session_id is distinct from $2', [conversationId, sessionId]);
}

/** Deletes a person's conversations, with their Claude Code transcripts; all of them when `ids` is absent. */
export async function deleteConversations(db: Db, owner: Owner, ids?: readonly string[]): Promise<number> {
  return db.transaction(async (tx) => {
    const gone = ids
      ? await tx.query<{ id: string; session_id: string | null }>('delete from sprout_conversations where org_id = $1 and user_id = $2 and id = any($3::text[]) returning id, session_id', [owner.orgId, owner.userId, ids])
      : await tx.query<{ id: string; session_id: string | null }>('delete from sprout_conversations where org_id = $1 and user_id = $2 returning id, session_id', [owner.orgId, owner.userId]);
    await forgetSessions(tx, gone);
    if (gone.length) await tx.notify(channelName(SPROUT_PERSON_PREFIX, owner.userId), gone.map((g) => g.id).join(','));
    return gone.length;
  });
}

/** Deletes every conversation in the organization untouched for `days`; answers how many. */
export async function deleteOlderThan(db: Db, orgId: string, days: number): Promise<number> {
  return db.transaction(async (tx) => {
    const gone = await tx.query<{ id: string; session_id: string | null }>(
      `delete from sprout_conversations where org_id = $1 and updated_at < now() - make_interval(days => $2) and state <> 'working' returning id, session_id`,
      [orgId, days],
    );
    await forgetSessions(tx, gone);
    return gone.length;
  });
}

async function forgetSessions(tx: Db, gone: readonly { session_id: string | null }[]): Promise<void> {
  const sessions = gone.map((g) => g.session_id).filter((s): s is string => s !== null);
  if (sessions.length) await tx.query('delete from sprout_transcripts where session_id = any($1::text[])', [sessions]);
}
