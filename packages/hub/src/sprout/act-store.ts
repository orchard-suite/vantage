/**
 * The rows of the acts a conversation holds for its person's Send
 * (ORC-0068, GRF-2014): keeping one, counting those that wait, and what
 * Sprout is told of those that ended. It reaches nothing past the
 * database, so the turn's code reads it without the code that sends.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import type { Holding } from '../live/held.ts';
import type { ActOutcome } from './contract.ts';

/** The most cards one conversation holds at once; a call past it is not kept. */
export const MAX_WAITING = 20;
/** What Sprout reads when a conversation already holds as many cards as it may. */
export const TOO_MANY = `This reaches other people, so it would wait for the person's own Send, but ${MAX_WAITING} acts already wait on them in this conversation. It was not kept and nothing has gone. Tell the person to send or cancel what waits first.`;

export interface ActRow {
  readonly id: string;
  readonly conversation_id: string;
  readonly org_id: string;
  readonly user_id: string;
  readonly via: 'hub' | 'gate' | 'host';
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly title: string;
  readonly gate_act: string | null;
  readonly state: 'waiting' | 'sending' | ActOutcome;
  readonly result: string | null;
}

export interface ActOwner {
  readonly conversationId: string;
  readonly orgId: string;
  readonly userId: string;
}

/**
 * Keeps a held call for its person. The same call already waiting in the
 * conversation is the same card, so `fresh` is false; a conversation that
 * holds too many keeps no more and answers `full`.
 */
export async function keepAct(db: Db, o: ActOwner, h: Holding): Promise<{ readonly id: string; readonly fresh: boolean } | 'full'> {
  const args = JSON.stringify(h.args);
  const same = await maybe<{ id: string }>(db, "select id from sprout_acts where conversation_id = $1 and state = 'waiting' and via = $2 and tool = $3 and args = $4::jsonb limit 1", [o.conversationId, h.via, h.tool, args]);
  if (same) return { id: same.id, fresh: false };
  if ((await actsWaiting(db, o.conversationId)) >= MAX_WAITING) return 'full';
  const id = `act_${randomId()}`;
  await db.query('insert into sprout_acts (id, conversation_id, org_id, user_id, via, tool, args, title, gate_act) values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)', [id, o.conversationId, o.orgId, o.userId, h.via, h.tool, args, h.body.title, h.gateAct ?? null]);
  return { id, fresh: true };
}

/** How many cards of a conversation still wait on its person. */
export async function actsWaiting(db: Db, conversationId: string): Promise<number> {
  const r = await maybe<{ n: number }>(db, "select count(*)::int as n from sprout_acts where conversation_id = $1 and state in ('waiting', 'sending')", [conversationId]);
  return r?.n ?? 0;
}

/**
 * What Sprout reads, with the person's next message, of each act that
 * ended since it last heard: told once, then never again.
 */
export async function untoldActs(db: Db, conversationId: string): Promise<string | undefined> {
  const rows = await db.query<{ title: string; state: ActOutcome; result: string | null; created_at: Date }>(
    "update sprout_acts set told = true where conversation_id = $1 and not told and state in ('sent', 'cancelled', 'failed') returning title, state, result, created_at",
    [conversationId],
  );
  if (!rows.length) return undefined;
  const lines = rows
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
    .map((r) => {
      if (r.state === 'sent') return `- "${r.title}": the person pressed Send and it went.${r.result ? ` It answered: ${r.result}` : ''}`;
      if (r.state === 'cancelled') return `- "${r.title}": the person cancelled it. It did not go. Do not make it again unless they ask.`;
      return `- "${r.title}": the person pressed Send and it did not go.${r.result ? ` ${r.result}` : ''} It no longer waits; ask before you make it again.`;
    });
  return `[Since your last turn, of the acts that waited for the person's Send:\n${lines.join('\n')}]`;
}
