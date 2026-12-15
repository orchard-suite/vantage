/**
 * Who runs next (VAN-5033 points 2 to 5). A turn is let in before it
 * starts, by an engine copy that can hold its session, and the line is the
 * database's, so every copy lets in from one line. A person at the keyboard
 * goes ahead of a scheduled prompt. Among those, the person running the
 * fewest turns goes first, then the message that has waited longest: one
 * person's many turns never hold back another person's first. A person
 * runs a set number of turns at once, and their next waits for one to end.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { append, RUNNING } from './store.ts';

export interface Admission {
  /** The engine copy that asks. */
  readonly runner: string;
  readonly leaseMs: number;
  /** Turns one person runs at once. */
  readonly perPerson: number;
  /** Whether this copy can start a session it does not hold yet: a slot is free, or a warm session of its own can be let go. */
  readonly room: boolean;
}

/** The turns a conversation's person runs now: each was let in, and its runner still beats. */
const BUSY = '(select count(*) from sprout_conversations b where b.user_id = c.user_id and b.turn_at is not null and b.runner_until >= now())';
/** The hub's own to run, and no turn of it runs: none was let in, or the copy that ran it stopped beating. A conversation with a host is its host's to run (ORC-0077). */
const FREE = '(c.host is null and (c.turn_at is null or c.runner_until is null or c.runner_until < now()))';

/** Holds the line until the transaction ends: no copy lets a turn in meanwhile. */
export async function holdLine(tx: Db): Promise<void> {
  await tx.query("select pg_advisory_xact_lock(hashtext('vantage.sprout.line'))");
}

/**
 * Lets the next turn in for this copy and answers its conversation, or
 * nothing when no turn it can run waits. A turn a copy began and then left,
 * because it stopped or died, goes ahead of every turn that has not begun
 * (VAN-5033 point 7). A conversation warm on another
 * copy is that copy's to let in. Turns are let in one at a time across
 * every copy, so each reads the line as the one before left it: the order
 * holds exactly, and no person is let in one turn too many.
 */
export async function claimTurn(db: Db, a: Admission): Promise<string | undefined> {
  return db.transaction(async (tx) => {
    await holdLine(tx);
    const next = await maybe<{ id: string }>(
      tx,
      `update sprout_conversations set runner = $1, runner_until = now() + make_interval(secs => $4::double precision / 1000), turn_at = now()
        where id = (
          select c.id from sprout_conversations c
            join lateral (select min(q.created_at) as since, bool_and(q.scheduled) as scheduled, bool_or(q.state = 'taken') as begun from sprout_queue q where q.conversation_id = c.id and (q.state = 'queued' or (${RUNNING}))) w on w.since is not null
           where ${FREE}
             and (c.runner = $1 or c.runner is null or c.runner_until is null or c.runner_until < now())
             and ($2::boolean or (c.runner = $1 and c.runner_until >= now()))
             and ${BUSY} < $3
           order by w.begun desc, w.scheduled, ${BUSY}, w.since, c.id
           limit 1)
        returning id`,
      [a.runner, a.room, a.perPerson, a.leaseMs],
    );
    return next?.id;
  });
}

/** The turn ended, or had no message to take: the conversation may be let in again. */
export async function endTurnMark(db: Db, conversationId: string, runner: string): Promise<void> {
  await db.query('update sprout_conversations set turn_at = null where id = $1 and runner = $2', [conversationId, runner]);
}

/** A waiting message this new is not told yet: most are let in within the moment. */
const TOLD_AFTER = "interval '1 second'";
/** A message that waits for a slot and was not told: the first of a conversation with no turn running. */
const UNTOLD = `q.state = 'queued' and q.told_at is null
  and not exists (select 1 from sprout_queue o where o.conversation_id = q.conversation_id and o.state = 'queued' and (coalesce(o.ahead, 'infinity'), o.created_at) < (coalesce(q.ahead, 'infinity'), q.created_at))
  and exists (select 1 from sprout_conversations c where c.id = q.conversation_id and ${FREE})`;

export interface Told {
  /** Conversations told now that they wait. */
  readonly told: number;
  /** Messages that wait and are too new to be told: the caller asks again in a moment. */
  readonly soon: number;
}

/**
 * Tells each conversation whose message has waited over a second for a
 * slot that it waits, and why, once. A message behind its own
 * conversation's running turn is the ordinary queue and is told nothing.
 */
export async function tellWaiting(db: Db, perPerson: number): Promise<Told> {
  const rows = await db.query<{ id: string; conversation_id: string; busy: number }>(
    `with told as (
       update sprout_queue q set told_at = now() where ${UNTOLD} and q.created_at < now() - ${TOLD_AFTER}
       returning q.id, q.conversation_id)
     select t.id, t.conversation_id, (select ${BUSY} from sprout_conversations c where c.id = t.conversation_id)::int as busy from told t`,
  );
  for (const r of rows) await append(db, r.conversation_id, [{ kind: 'queue.waiting', id: r.id, why: r.busy >= perPerson ? 'person' : 'slots' }]);
  const soon = await maybe<{ n: number }>(db, `select count(*)::int as n from sprout_queue q where ${UNTOLD} and q.created_at >= now() - ${TOLD_AFTER}`);
  return { told: rows.length, soon: Number(soon?.n ?? 0) };
}

export interface Line {
  /** Turns that wait to be let in. */
  readonly depth: number;
  /** How long the oldest of them has waited. */
  readonly waitSeconds: number;
  /** Turns a copy began that no copy runs now: their copy stopped or died, and none has taken them up yet. */
  readonly orphans: number;
}

/** The line as it stands: every conversation with a message waiting and no turn running, and the turns left with no copy. */
export async function line(db: Db): Promise<Line> {
  const rows = await db.query<{ depth: number; wait: number; orphans: number }>(
    `select count(*)::int as depth, coalesce(extract(epoch from now() - min(w.since)), 0)::float8 as wait,
            (select count(*)::int from sprout_queue q join sprout_conversations c on c.id = q.conversation_id where ${RUNNING} and ${FREE}) as orphans
       from (select min(q.created_at) as since from sprout_queue q join sprout_conversations c on c.id = q.conversation_id where q.state = 'queued' and ${FREE} group by c.id) w`,
  );
  return { depth: Number(rows[0]?.depth ?? 0), waitSeconds: Math.max(0, Number(rows[0]?.wait ?? 0)), orphans: Number(rows[0]?.orphans ?? 0) };
}

/**
 * The minute inside its period a repeating prompt runs at: the same every
 * time for one prompt, and spread over the period across prompts, so they
 * never all start together on the hour (VAN-5033 point 5).
 */
export function spreadMinute(key: string, periodMinutes: number): number {
  const period = Math.floor(periodMinutes);
  if (period <= 1) return 0;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) % period;
}
