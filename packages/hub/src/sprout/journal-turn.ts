/**
 * A Sprout turn joins its person's journal's waiting turns when it ends
 * (JNL-5002), the same as a laptop's: Sprout never journals in the turn
 * itself. A turn the hub opened (a wake, a Start, an answer passed on)
 * goes too, named as the hub's, since it is where the work a person asked
 * for ends (JNL-5005). A job's run sends its own words (jobs/journal-run.ts).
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

/** What a chat's agent says when a wake left it nothing to add (tracking/wake-words.ts). */
const NOTHING = /^nothing to add\.?$/i;

/** What opened the turn, whether the hub wrote it, and when it began and ended; nothing for a job's run. */
async function asked(ctx: AppContext, t: SproutTurn): Promise<{ prompt: string; byHub: boolean; startedAt: Date; endedAt: Date } | undefined> {
  const row = await maybe<{ text: string; scheduled: boolean; started: Date | null; ended: Date | null }>(
    ctx.db,
    `select q.text, q.scheduled,
            (select min(e.at) from sprout_events e where e.conversation_id = q.conversation_id and e.body->>'kind' = 'turn.started' and e.body->>'turn' = $2) as started,
            (select max(e.at) from sprout_events e where e.conversation_id = q.conversation_id and e.body->>'kind' = 'turn.ended' and e.body->>'turn' = $2) as ended
       from sprout_queue q join sprout_conversation_rows c on c.id = q.conversation_id where q.id = $1 and c.job_run is null`,
    [t.message, t.turn],
  );
  if (!row) return undefined;
  return { prompt: quotesToPlainText(row.text), byHub: row.scheduled, startedAt: row.started ?? new Date(), endedAt: row.ended ?? new Date() };
}

/** The answer's text the turn wrote, one string per part, in order. */
export async function answerParts(ctx: Pick<AppContext, 'db'>, conversationId: string, turn: string): Promise<string[]> {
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

/** Sends a finished Sprout turn to the person's journal job, and answers whether it was kept. Never throws: a journal miss must not fail a turn. */
export async function journalSproutTurn(ctx: AppContext, t: SproutTurn, again = false): Promise<boolean> {
  try {
    const ask = await asked(ctx, t);
    if (!ask?.prompt.trim()) return false;
    const home = await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and owner_user_id = $2 and kind = 'personal' and disabled_at is null limit 1", [t.orgId, t.userId]);
    if (!home) return false;
    const messages = await answerParts(ctx, t.conversationId, t.turn);
    if (ask.byHub && messages.every((m) => NOTHING.test(m))) return false;
    const id = await receiveTurn(ctx.db, t.orgId, t.userId, home.id, { source: 'sprout', conversation: t.conversationId, startedAt: ask.startedAt.toISOString(), endedAt: ask.endedAt.toISOString(), prompt: ask.prompt, byHub: ask.byHub, messages, again, run: hubSession(SPROUT_AGENT.id, t.conversationId) });
    if (!id) return false;
    ctx.metrics.journalTurns.add(1, { source: 'sprout', outcome: 'received' });
    const jobs = again ? 0 : await turnsSaved(ctx, t.orgId, t.userId);
    ctx.log.info('journal.turn.received', { source: 'sprout', kept: true, jobs, conversationId: t.conversationId });
    return true;
  } catch (err) {
    ctx.log.error('journal.turn.failed', { source: 'sprout', conversationId: t.conversationId, error: err });
    return false;
  }
}

/**
 * Sends a person's Sprout turns of some days to their journal again, for days
 * that are written again from the words themselves. A chat they deleted is
 * gone, and its turns with it. Answers how many turns were sent.
 */
export async function journalSproutAgain(ctx: AppContext, orgId: string, userId: string, from: Date, to: Date, within: (at: Date) => boolean): Promise<number> {
  const rows = await ctx.db.query<{ id: string; turn: string; conversation_id: string; created_at: Date }>(
    `select q.id, q.turn, q.conversation_id, q.created_at from sprout_queue q join sprout_conversations c on c.id = q.conversation_id
      where c.org_id = $1 and c.user_id = $2 and c.job_run is null and q.turn is not null and q.steered is null and q.created_at >= $3 and q.created_at < $4 order by q.created_at`,
    [orgId, userId, from, to],
  );
  let sent = 0;
  for (const r of rows) if (within(new Date(r.created_at)) && (await journalSproutTurn(ctx, { orgId, userId, conversationId: r.conversation_id, turn: r.turn, message: r.id }, true))) sent++;
  return sent;
}
