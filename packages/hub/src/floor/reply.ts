/**
 * Write to an agent that stopped (VANW-7700): its turn ended with work
 * still in its hands and it asked nothing, so its person tells it what to
 * do next from its panel, and the same conversation goes on. A
 * conversation the hub opened takes the words as its person's next
 * message. A session on a person's machine is reopened by the listener
 * there, with the words in a wake that holds no item, so the claim stands.
 * Nothing is written on the item: the agent would hear it twice.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { conversationOfRun, turnChat } from '../sprout/answer-back.ts';
import { enqueue } from '../sprout/store.ts';
import { wakeHolds } from '../tracking/wake-hold.ts';
import { noteWake } from '../tracking/wake-outcome.ts';
import { WAKE_HOLD_MINUTES } from '../tracking/wake-shape.ts';
import { seatOf, unreachable } from './pick-up.ts';
import type { FloorRun } from './read.ts';
import { repliesTo, STEER_MAX } from './words.ts';

/** What an agent's panel offers the person it stopped on: a box for their words, what they sent, or why nothing reaches it. */
export interface Reply {
  /** The item it still holds; none when it was handed work and holds none now. */
  readonly holds: string | null;
  /** Its last step. */
  readonly last: { readonly what: string; readonly at: string } | null;
  /** Why no words reach it from here. */
  readonly why?: string;
  /** What its person sent, until its next turn starts. */
  readonly sent?: string;
  /** When its person's last words were sent, if its machine never picked them up. */
  readonly missed?: string;
}

/** Its session is gone, or its machine cannot open it: no more words reach it there. */
const GONE = ['no-session', 'app-gone'];

interface Said {
  readonly said: string;
  readonly at: Date;
  readonly until: Date;
  readonly picked: boolean;
  readonly outcome: string | null;
  readonly reason: string | null;
}

/** What its person last wrote to a session on a machine, while no turn ran on it since. */
const lastSaid = (db: Db, orgId: string, run: string): Promise<Said | undefined> =>
  maybe<Said>(db, 'select said, woke_at as at, until, picked_at is not null as picked, outcome, reason from (select * from wake_outcomes where org_id = $1 and run = $2 and said is not null order by woke_at desc limit 1) w where turn_at is null', [orgId, run]);

/** What the run's page offers its reader, when it stopped on them with nothing asked. */
export async function replyOf(db: Db, p: Principal, f: FloorRun): Promise<Reply | null> {
  if (!repliesTo(f, p.userId)) return null;
  const facts = {
    holds: f.claimed && f.item ? f.item.key : null,
    last: f.last ? { what: f.last.key === f.item?.key ? f.last.what : `on ${f.last.key}, ${f.last.what}`, at: f.last.at } : null,
  };
  const chat = await conversationOfRun(db, p.orgId, f.id);
  if (chat) {
    const next = await maybe<{ text: string }>(db, "select text from sprout_queue where conversation_id = $1 and state = 'queued' and not scheduled order by created_at desc limit 1", [chat.id]);
    return { ...facts, ...(next ? { sent: next.text } : {}) };
  }
  const r = await seatOf(db, p.orgId, f.id);
  const why = r ? await unreachable(db, p.orgId, f.id, r) : 'its session is gone';
  if (why) return { ...facts, why };
  const w = await lastSaid(db, p.orgId, f.id);
  if (!w) return facts;
  if (w.outcome && GONE.includes(w.outcome)) return { ...facts, why: w.reason ?? 'its machine could not open its conversation' };
  // Its machine has it: a turn starts within the hold, or the words went nowhere. Until then they wait for that machine.
  const waits = w.picked ? w.until > new Date() : w.outcome !== 'missed' && (await wakeHolds(db, p.orgId, f.id, w.until.toISOString()));
  return { ...facts, ...(waits ? { sent: w.said } : { missed: w.at.toISOString() }) };
}

/** What a session on a machine hears. */
export const replyWords = (on: { readonly key: string; readonly title: string }, said: string): string => `Vantage: your person wrote to you from Orchestrate. You stopped before you finished ${on.key} (${on.title}). They say:\n\n${said}\n\nRead where ${on.key} stands, then go on.`;

/** The work in its hands: the item its line is about, else the first still open of those it was handed. */
async function workOf(db: Db, orgId: string, f: FloorRun): Promise<{ readonly id: string; readonly key: string; readonly title: string } | undefined> {
  const one = f.item && (await maybe<{ id: string; key: string; title: string }>(db, 'select id, key, title from items where org_id = $1 and key = $2', [orgId, f.item.key]));
  return one || maybe(db, "select i.id, i.key, i.title from runs r join items i on i.org_id = r.org_id and r.handout -> 'items' ? i.key where r.org_id = $1 and r.id = $2 and i.class not in ('done', 'parked') order by i.key limit 1", [orgId, f.id]);
}

/** Sends a person's words to their own agent that stopped, in its own conversation. Answers what was sent, and the machine that opens it. */
export async function replyRun(ctx: AppContext, p: Principal, f: FloorRun, text: string): Promise<{ readonly said: string; readonly machine?: string }> {
  if (p.module || p.agent) throw forbidden('a person writes to their agent; an agent or an app never does');
  if (f.person.id !== p.userId) throw forbidden(`only the person run ${f.id} acts for writes to it`);
  const said = text.trim();
  if (!said) throw badRequest('a message has words');
  if (said.length > STEER_MAX) throw badRequest(`a message is at most ${STEER_MAX} characters; say more on the item itself`);
  if (!repliesTo(f, p.userId)) throw new HttpError(409, f.asks ? `run ${f.id} asked a question: answer it` : `run ${f.id} does not wait for a message now`);
  const chat = await conversationOfRun(ctx.db, p.orgId, f.id);
  if (chat) {
    await enqueue(ctx.db, chat.id, said);
    await turnChat(ctx, chat.id);
    ctx.log.info('run.reply', { run: f.id, conversationId: chat.id });
    return { said };
  }
  const r = await seatOf(ctx.db, p.orgId, f.id);
  if (!r) throw new HttpError(404, `no agent run ${f.id}`);
  const why = await unreachable(ctx.db, p.orgId, f.id, r);
  if (why) throw badRequest(`nothing reaches run ${f.id}: ${why}`);
  const on = await workOf(ctx.db, p.orgId, f);
  if (!on) throw new HttpError(409, `run ${f.id} has no unfinished work in its hands now`);
  const seat = r.seat!;
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  await noteWake(ctx.db, { orgId: p.orgId, itemId: on.id, key: on.key, run: f.id, userId: p.userId, seat, until, message: replyWords(on, said), said });
  ctx.log.info('run.reply', { run: f.id, item: on.key, machine: seat.machine, app: seat.app });
  return { said, machine: seat.machine! };
}
