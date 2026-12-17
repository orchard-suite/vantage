/**
 * A Sprout turn a person started joins their journal's waiting turns when
 * it ends (JNL-5002), the same as a laptop's: Sprout never journals in the
 * turn itself. A turn the hub started (a schedule) is not the person's.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { receiveTurn } from '../journal/turns.ts';
import { turnsSaved } from '../jobs/fire.ts';
import { quotesToPlainText } from './quotes.ts';
import { hubSession } from '../auth/principal.ts';
import { SPROUT_AGENT } from './principal.ts';

export interface SproutTurn {
  readonly orgId: string;
  readonly userId: string;
  readonly conversationId: string;
  readonly turn: string;
  /** The queued message the turn answered. */
  readonly message: string;
}

/** What the person wrote and when the turn began, or nothing for a message the hub queued on a schedule. */
async function asked(ctx: AppContext, t: SproutTurn): Promise<{ prompt: string; startedAt: Date } | undefined> {
  const row = await maybe<{ text: string; scheduled: boolean; started: Date | null }>(
    ctx.db,
    `select q.text, q.scheduled,
            (select min(e.at) from sprout_events e where e.conversation_id = q.conversation_id and e.body->>'kind' = 'turn.started' and e.body->>'turn' = $2) as started
       from sprout_queue q where q.id = $1`,
    [t.message, t.turn],
  );
  if (!row || row.scheduled) return undefined;
  return { prompt: quotesToPlainText(row.text), startedAt: row.started ?? new Date() };
}

/** The answer's text the turn wrote, one string per part, in order. */
async function answerParts(ctx: AppContext, conversationId: string, turn: string): Promise<string[]> {
  const rows = await ctx.db.query<{ block: number; text: string }>(
    `select (e.body->>'block')::int as block, string_agg(e.body->>'delta', '' order by e.seq) as text
       from sprout_events e
      where e.conversation_id = $1
        and e.seq >= (select min(s.seq) from sprout_events s where s.conversation_id = $1 and s.body->>'kind' = 'turn.started' and s.body->>'turn' = $2)
        and e.body->>'kind' = 'text' and e.body->>'turn' = $2
      group by 1 order by 1`,
    [conversationId, turn],
  );
  return rows.map((r) => r.text.trim()).filter((t) => t !== '');
}

/** Sends a finished Sprout turn to the person's journal job. Never throws: a journal miss must not fail a turn. */
export async function journalSproutTurn(ctx: AppContext, t: SproutTurn): Promise<void> {
  try {
    const ask = await asked(ctx, t);
    if (!ask?.prompt.trim()) return;
    const home = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' and disabled_at is null limit 1", [t.orgId, t.userId]);
    if (!home) return;
    const messages = await answerParts(ctx, t.conversationId, t.turn);
    const id = await receiveTurn(ctx.db, t.orgId, t.userId, home.id, { source: 'sprout', conversation: t.conversationId, startedAt: ask.startedAt.toISOString(), endedAt: new Date().toISOString(), prompt: ask.prompt, messages, run: hubSession(SPROUT_AGENT.id, t.conversationId) });
    if (!id) return;
    ctx.metrics.journalTurns.add(1, { source: 'sprout', outcome: 'received' });
    const jobs = await turnsSaved(ctx, t.orgId, t.userId);
    ctx.log.info('journal.turn.received', { source: 'sprout', kept: true, jobs, conversationId: t.conversationId });
  } catch (err) {
    ctx.log.error('journal.turn.failed', { source: 'sprout', conversationId: t.conversationId, error: err });
  }
}
