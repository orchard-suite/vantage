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
import { NOT_HELD, type Hold } from './records.ts';
import { HttpError } from '../http.ts';
import { SHOW_TOOLS, type Ask, type ConversationEvent, type ConversationMode, type ConversationState, type ConversationSummary, type Effort, type EventBody, type PageRef, type SproutAttachment, type Background } from './contract.ts';
import type { Spent } from './meter.ts';
import type { GoPoints } from '../go/acts.ts';
import { tellItemPeople, type Works } from './on-item.ts';

/** A conversation's stream: its listeners hear the newest `seq`, then read what they lack. */
export const CONVERSATION_CHANNEL_PREFIX = 'vantage_sprout';
/** A person's own list: it hears a conversation's id when its summary changes. */
export const SPROUT_PERSON_PREFIX = 'vantage_sprout_person';
/** Every copy of the hub hears a conversation's id when a message waits for a runner. */
export const SPROUT_WORK_CHANNEL = 'vantage_sprout_work';

export interface ConversationRow {
  readonly id: string;
  /** Begun while the organization kept conversations as records (VAN-5029): a delete hides it, and the hub removes it once the floor has passed. */
  readonly kept: boolean;
  readonly org_id: string;
  readonly user_id: string;
  readonly title: string;
  readonly state: ConversationState;
  readonly model: string;
  readonly mode: ConversationMode;
  readonly effort: Effort | null;
  /** The persona it follows; none before its first turn names one. */
  readonly persona: string | null;
  readonly session_id: string | null;
  /** The machine it runs on (ORC-0077); none runs in the hub. */
  readonly host: string | null;
  /** The agent it runs in, as its host names it (ORC-0077 point 2); none is Sprout's own. */
  readonly template: string | null;
  /** The fired job's run it is, null for a person's own (ORC-0077 point 1): its install's budget pays for it, and its person's list leaves it out. */
  readonly job_run: string | null;
  /** A space job's conversation: the space it belongs to, whose owners read it (ORC-0077 point 1). */
  readonly space_id: string | null;
  /** The item it was opened from, and how it works it: a step's button or Start (VAN-5085); none for a card's Ask. */
  readonly item_id: string | null;
  readonly works: Works | null;
  /** The copy of the hub that runs it now, and until when, if any does. */
  readonly runner: string | null;
  readonly runner_until: Date | null;
  /** A bigint: Postgres reads it as a string, PGlite as a number. */
  readonly seq: string | number;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly pinned_at: Date | null;
  readonly pin_key: string | null;
  readonly active_key: string | null;
  readonly settled_at: Date | null;
  readonly unsettled_at: Date | null;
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
  /** When the hub last asked it, quiet, to compact before its cache ran out. */
  readonly quiet_at: Date | null;
}

const iso = (d: Date | null | undefined): string | undefined => (d ? d.toISOString() : undefined);

export function summaryOf(r: ConversationRow): ConversationSummary {
  const list: Record<string, string | undefined> = {
    pinnedAt: iso(r.pinned_at),
    pinKey: r.pin_key ?? undefined,
    activeKey: r.active_key ?? undefined,
    settledAt: iso(r.settled_at),
    unsettledAt: iso(r.unsettled_at),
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
  return { id: r.id, title: r.title, state: r.state, model: r.model, mode: r.mode, ...(r.effort ? { effort: r.effort } : {}), ...(r.persona ? { persona: r.persona } : {}), ...(r.host ? { host: r.host } : {}), ...(r.template ? { template: r.template } : {}), createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), seq: Number(r.seq), ...set, ...(r.side ? { side: true as const } : {}), ...(r.day ? { day: r.day } : {}) };
}

export interface Owner {
  readonly orgId: string;
  readonly userId: string;
}

/** A new conversation. With `host`, one that runs on that machine of its person's (ORC-0077): the caller holds the machine to being theirs. With `template`, the agent template it runs on, which the caller held to one its person may use. */
export async function createConversation(db: Db, owner: Owner, model: string, host?: string, template?: string, jobRun?: string, item?: { readonly id: string; readonly works?: Works | undefined }): Promise<ConversationRow> {
  const id = `cnv_${randomId()}`;
  return db.transaction(async (tx) => {
    // Its template is the one picked, else the agent its machine last said it runs; a machine not heard from yet says so when the conversation opens there.
    const rows = await tx.query<ConversationRow>(
      'insert into sprout_conversations (id, org_id, user_id, model, host, template, job_run, item_id, works) values ($1, $2, $3, $4, $5, coalesce($6, (select agent from sprout_hosts where org_id = $2 and user_id = $3 and machine = $5)), $7, $8, $9) returning *',
      [id, owner.orgId, owner.userId, model, host ?? null, template ?? null, jobRun ?? null, item?.id ?? null, item?.works ?? null],
    );
    if (host !== undefined) await tx.query('insert into sprout_hosted (conversation_id) values ($1)', [id]);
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
export async function dayConversation(db: Db, owner: Owner, model: string, day: string, title: string, place: { readonly host?: string; readonly template?: string } = {}): Promise<{ readonly row: ConversationRow; readonly made: boolean }> {
  const id = `cnv_${randomId()}`;
  const made = await db.transaction(async (tx) => {
    const [row] = await tx.query<ConversationRow>(
      'insert into sprout_conversations (id, org_id, user_id, model, day, title, host, template) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (org_id, user_id, day) where day is not null do nothing returning *',
      [id, owner.orgId, owner.userId, model, day, title, place.host ?? null, place.template ?? null],
    );
    // On a host, the day's conversation runs there as any other does (ORC-0080).
    if (row && place.host !== undefined) await tx.query('insert into sprout_hosted (conversation_id) values ($1)', [id]);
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

/** The runner's read: a conversation by id alone, for the copy that holds its lease. */
export async function conversationById(db: Db, id: string): Promise<ConversationRow | undefined> {
  return maybe<ConversationRow>(db, 'select * from sprout_conversations where id = $1', [id]);
}

/** The summary columns an event moves, beside the place and the time every event moves. */
function summaryChange(bodies: readonly EventBody[]): { sql: string; params: unknown[] } {
  // The last event of a kind in the batch is the one that holds.
  const last = new Map<string, string | null>();
  for (const b of bodies) {
    if (b.kind === 'state') last.set('state', b.state);
    else if (b.kind === 'titled') last.set('title', b.title);
    else if (b.kind === 'model') last.set('model', b.model);
    else if (b.kind === 'persona') last.set('persona', b.persona);
    else if (b.kind === 'mode') last.set('mode', b.mode);
    else if (b.kind === 'effort') last.set('effort', b.effort);
  }
  // The times the list reads. A message brings a settled conversation back, from the time it came back.
  const times = new Set<string>();
  for (const b of bodies) {
    if (b.kind === 'sent' || b.kind === 'queued') times.add(', sent_at = now(), unsettled_at = case when settled_at is null then unsettled_at else now() end, settled_at = null');
    else if (b.kind === 'turn.ended') times.add(', ended_at = now()');
    else if (b.kind === 'state') times.add(', state_at = now()');
  }
  return { sql: [...last.keys()].map((c, i) => `, ${c} = $${i + 3}`).join('') + [...times].join(''), params: [...last.values()] };
}

/** The conversation is not this engine copy's to write: another copy took it over, or it is gone. */
export class LeaseLost extends Error {
  constructor(conversationId: string) {
    super(`conversation ${conversationId} runs on another copy now`);
    this.name = 'LeaseLost';
  }
}

export interface AppendOptions {
  /** The engine copy that writes, as the conversation's runner. A copy that no longer holds the lease writes nothing and gets `LeaseLost` (VAN-5033 point 7). */
  readonly runner?: string;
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
  // Taking a conversation over changes its runner in one statement, so this one check is the whole fence.
  const fence = o.runner === undefined ? '' : ` and runner = $${change.params.length + 3}`;
  const row = await maybe<{ seq: string | number; user_id: string; works: Works | null }>(tx, `update sprout_conversations set seq = seq + $2${o.quiet ? '' : ', updated_at = now()'}${change.sql} where id = $1${fence} returning seq, user_id, works`, [
    conversationId,
    bodies.length,
    ...change.params,
    ...(o.runner === undefined ? [] : [o.runner]),
  ]);
  if (!row && o.runner !== undefined) throw new LeaseLost(conversationId);
  if (!row) throw new HttpError(404, 'no such conversation');
  await o.also?.(tx);
  const last = Number(row.seq);
  const first = last - bodies.length + 1;
  const at = await tx.query<{ at: Date }>('insert into sprout_events (conversation_id, seq, body) select $1, s, b from unnest($2::bigint[], $3::jsonb[]) as e(s, b) returning at', [
    conversationId,
    bodies.map((_, i) => first + i),
    bodies.map((b) => JSON.stringify(b)),
  ]);
  const when = (at[0]?.at ?? new Date()).toISOString();
  await tx.notify(channelName(CONVERSATION_CHANNEL_PREFIX, conversationId), String(last));
  if (change.sql) await tx.notify(channelName(SPROUT_PERSON_PREFIX, row.user_id), conversationId);
  // Where it stands shows on the item it works, by its opening or its claim (VAN-5085).
  if (change.sql) await tellItemPeople(tx, [conversationId]);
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

export interface Waiting {
  readonly id: string;
  readonly text: string;
  readonly page: PageRef | null;
  /** The time zone of the device it was written on, when the chat said. */
  readonly zone: string | null;
  /** Seconds the message waited before a turn took it. */
  readonly waited: number;
  /** The turn that has the message: a new one, or the one a copy that stopped or died had begun. */
  readonly turn: string;
  /** Times the turn moved to another copy: 0 for a turn that starts now. */
  readonly moves: number;
  /** The copy that had the turn handed it over, with Claude Code's transcript of it kept. */
  readonly handed: boolean;
  /** What the turn had spent when its copy was last heard from. */
  readonly spent: Spent | null;
  /** The person cleared the session before this message: its turn begins a new one. */
  readonly fresh: boolean;
  /** The turn the hub cut short that this message's turn goes on with, when the person pressed Resume. */
  readonly resumes: string | null;
  /** The files sent with it. */
  readonly attachments: readonly SproutAttachment[];
  /** What a door outside the hub handed in with it. */
  readonly points: GoPoints | null;
  /** The hub sent it, not its person: a quiet conversation's `/compact`. */
  readonly scheduled: boolean;
  /** The person sent it to the background, on this budget. */
  readonly background: Background | null;
}

/**
 * Keeps a message until a turn takes it, and wakes the engine. A message a
 * schedule sent is let in after every person's own. One sent `ahead` is taken
 * before the rest of its conversation that wait.
 */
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
  /** The person sent it to the background, on this budget. */
  readonly background?: Background | undefined;
}

export async function enqueue(db: Db, conversationId: string, text: string, o: Enqueue = {}): Promise<string> {
  const id = `msg_${randomId()}`;
  const { page, scheduled = false, zone, ahead = false, fresh = false, background } = o;
  const files = o.attachments?.length ? o.attachments : undefined;
  const points = o.points;
  await db.query('insert into sprout_queue (id, conversation_id, text, page, scheduled, zone, ahead, fresh, attachments, background, points) values ($1, $2, $3, $4, $5, $6, case when $7 then now() end, $8, $9, $10, $11)', [id, conversationId, text, page ? JSON.stringify(page) : null, scheduled, zone ?? null, ahead, fresh, files ? JSON.stringify(files) : null, background ? JSON.stringify(background) : null, points ? JSON.stringify(points) : null]);
  await append(db, conversationId, [{ kind: 'queued', id, text, ...(scheduled ? { hub: true as const } : {}), ...(page ? { page } : {}), ...(fresh ? { fresh: true as const } : {}), ...(files ? { attachments: files } : {}), ...(points ? { points } : {}), ...(background ? { background } : {}) }, ...(ahead ? [{ kind: 'queue.ahead' as const, id }] : [])]);
  await db.notify(SPROUT_WORK_CHANNEL, conversationId);
  return id;
}

/** A message a turn has: taken, naming its turn, and not done. With no copy running its conversation, the turn is one to take up. */
export const RUNNING = "q.state = 'taken' and q.turn is not null and q.steered is null";

/**
 * The message this copy's next turn works on, marked taken so no other turn
 * takes it: the one a turn already had when its copy stopped or died, or
 * else one its person sent ahead of the rest, or else the oldest that
 * waits. Only the copy that holds the conversation's lease takes one.
 */
export async function takeNext(db: Db, conversationId: string, runner: string): Promise<Waiting | undefined> {
  return maybe<Waiting>(
    db,
    `with pick as (
       select q.id, q.state, q.handed from sprout_queue q
        where q.conversation_id = $1 and (q.state = 'queued' or (${RUNNING}))
          and exists (select 1 from sprout_conversations c where c.id = $1 and c.runner = $2)
        order by (q.state = 'taken') desc, q.ahead nulls last, q.created_at limit 1 for update of q skip locked)
     update sprout_queue q set state = 'taken', turn = coalesce(q.turn, $3), moves = q.moves + (pick.state = 'taken')::int, handed = false
       from pick where q.id = pick.id
     returning q.id, q.text, q.page, q.zone, extract(epoch from now() - q.created_at)::float8 as waited, q.turn, q.moves, pick.handed, q.spent, q.fresh, q.resumes, coalesce(q.attachments, '[]'::jsonb) as attachments, q.points, q.scheduled, q.background`,
    [conversationId, runner, `trn_${randomId()}`],
  );
}

/** The turn that had the message ended. */
export async function finishMessage(tx: Db, id: string): Promise<void> {
  await tx.query("update sprout_queue set state = 'done' where id = $1", [id]);
}

/** The copy that runs the message's turn is stopping, and leaves it for another with Claude Code's transcript of it kept. */
export async function handMessage(tx: Db, id: string, spent: Spent): Promise<void> {
  await tx.query('update sprout_queue set handed = true, spent = $2 where id = $1', [id, JSON.stringify(spent)]);
}

/** Keeps what a running turn has spent, so a copy that takes it up after this one dies holds it to the same limits. */
export async function keepSpent(db: Db, conversationId: string, runner: string, id: string, spent: Spent): Promise<void> {
  await db.query('update sprout_queue q set spent = $4 where q.id = $3 and exists (select 1 from sprout_conversations c where c.id = $1 and c.runner = $2)', [conversationId, runner, id, JSON.stringify(spent)]);
}

/** A conversation whose person is gone or switched off runs nothing more: what waits in it is dropped, so it never holds the line. */
export async function dropWaiting(db: Db, conversationId: string): Promise<void> {
  const rows = await db.query<{ id: string; was: string }>(
    `update sprout_queue q set state = 'dropped' from (select id, state from sprout_queue where conversation_id = $1 and state in ('queued', 'taken') for update) o where q.id = o.id returning o.id, o.state as was`,
    [conversationId],
  );
  if (rows.length) await append(db, conversationId, [...rows.filter((r) => r.was === 'queued').map((r) => ({ kind: 'queue.dropped' as const, id: r.id })), { kind: 'state', state: 'failed' }]);
}

/** Whether this copy still runs the conversation. */
export async function holdsLease(db: Db, conversationId: string, runner: string): Promise<boolean> {
  return (await maybe(db, 'select 1 as held from sprout_conversations where id = $1 and runner = $2', [conversationId, runner])) !== undefined;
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

/** Holds every lease this copy runs for another `ms`; answers the ones it no longer holds. */
export async function renewLeases(db: Db, runner: string, ids: readonly string[], ms: number): Promise<string[]> {
  if (ids.length === 0) return [];
  const kept = await db.query<{ id: string }>(`update sprout_conversations set runner_until = now() + make_interval(secs => $3::double precision / 1000) where id = any($2::text[]) and runner = $1 returning id`, [runner, ids, ms]);
  const held = new Set(kept.map((r) => r.id));
  return ids.filter((id) => !held.has(id));
}

export async function releaseLease(db: Db, conversationId: string, runner: string): Promise<void> {
  await db.query('update sprout_conversations set runner = null, runner_until = null, turn_at = null where id = $1 and runner = $2', [conversationId, runner]);
}

/** Names the Claude Code session the conversation's runner opened. */
export async function setSession(db: Db, conversationId: string, sessionId: string, runner: string): Promise<void> {
  await db.query('update sprout_conversations set session_id = $2 where id = $1 and runner = $3 and session_id is distinct from $2', [conversationId, sessionId, runner]);
}

/**
 * The person pressed Resume: the conversation's last turn, which the hub cut
 * short, goes on in a new turn, ahead of anything that waits. Its message is
 * sent again as it was; the person wrote nothing, so it is never queued for
 * them to see. Answers the message, or nothing when the last turn is not one
 * to go on with: it ended by itself, a message came after it, or one is
 * already on its way.
 */
export async function resumeTurn(db: Db, conversationId: string): Promise<string | undefined> {
  return db.transaction(async (tx) => {
    const [c] = await tx.query<{ state: string }>('select state from sprout_conversations where id = $1 for update', [conversationId]);
    if (!c || c.state === 'working') return undefined;
    const [last] = await tx.query<{ turn: string; resumable: boolean }>(
      `select body->>'turn' as turn, coalesce((body->>'resumable')::boolean, false) as resumable from sprout_events
        where conversation_id = $1 and body->>'kind' in ('turn.ended', 'sent') order by seq desc limit 1`,
      [conversationId],
    );
    if (!last?.resumable) return undefined;
    const waiting = await tx.query("select 1 from sprout_queue where conversation_id = $1 and state in ('queued', 'taken')", [conversationId]);
    if (waiting.length > 0) return undefined;
    const [m] = await tx.query<{ text: string; page: PageRef | null; zone: string | null; attachments: readonly SproutAttachment[] | null; points: GoPoints | null }>('select text, page, zone, attachments, points from sprout_queue where conversation_id = $1 and turn = $2', [conversationId, last.turn]);
    if (!m) return undefined;
    const id = `msg_${randomId()}`;
    await tx.query("insert into sprout_queue (id, conversation_id, text, page, zone, ahead, resumes, attachments, points) values ($1, $2, $3, $4, $5, now(), $6, $7, $8)", [id, conversationId, m.text, m.page ? JSON.stringify(m.page) : null, m.zone, last.turn, m.attachments ? JSON.stringify(m.attachments) : null, m.points ? JSON.stringify(m.points) : null]);
    await tx.notify(SPROUT_WORK_CHANNEL, conversationId);
    return id;
  });
}

/**
 * The person cleared the session: the next turn begins a new one, and Claude
 * Code's transcript of the old one goes, since nothing resumes it again.
 * Only the copy that holds the conversation clears it.
 */
export async function clearSession(db: Db, conversationId: string, runner: string): Promise<void> {
  await db.transaction(async (tx) => {
    const old = await tx.query<{ session_id: string | null }>(
      'update sprout_conversations c set session_id = null from (select id, session_id from sprout_conversations where id = $1 and runner = $2 for update) o where c.id = o.id returning o.session_id',
      [conversationId, runner],
    );
    await forgetSessions(tx, old);
  });
}

/** Deletes a person's conversations, with their Claude Code transcripts; all of them when `ids` is absent. Answers the ids it deleted, whose files go next. */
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
 * until the sweep removes it (VAN-5029); any other is deleted, with its
 * Claude Code transcript. Its item's people and its own person are told.
 * Answers the ids deleted, whose files go next, and those hidden. Run it
 * inside a transaction.
 */
export async function removeConversations(tx: Db, ids: readonly string[]): Promise<{ readonly removed: string[]; readonly hidden: string[] }> {
  if (!ids.length) return { removed: [], hidden: [] };
  // Told before they go: an item a deleted conversation worked shows it no more (VAN-5085).
  await tellItemPeople(tx, ids);
  const hidden = await tx.query<{ id: string; user_id: string; session_id: string | null }>('update sprout_conversation_rows set hidden_at = now(), day = null where id = any($1::text[]) and kept and hidden_at is null returning id, user_id, session_id', [ids]);
  const removed = await tx.query<{ id: string; user_id: string; session_id: string | null }>('delete from sprout_conversations where id = any($1::text[]) and not kept returning id, user_id, session_id', [ids]);
  await forgetSessions(tx, [...removed, ...hidden]);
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
  return db.transaction(async (tx) => {
    const gone = await tx.query<{ id: string; session_id: string | null }>(`delete from sprout_conversation_rows c where ${PAST_KEEPING} returning id, session_id`, [orgId, days, keeping.floorDays, JSON.stringify(keeping.holds)]);
    await forgetSessions(tx, gone);
    return gone.map((g) => g.id);
  });
}

async function forgetSessions(tx: Db, gone: readonly { session_id: string | null }[]): Promise<void> {
  const sessions = gone.map((g) => g.session_id).filter((s): s is string => s !== null);
  // A fork that has not run yet still resumes the session it came from.
  if (sessions.length) await tx.query('delete from sprout_transcripts t where t.session_id = any($1::text[]) and not exists (select 1 from sprout_conversations c where c.session_id = t.session_id)', [sessions]);
}
