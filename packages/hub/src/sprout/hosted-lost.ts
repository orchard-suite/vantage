/**
 * What a session that ended leaves without an end. A host whose session is
 * gone says so with one event (`session.ended`), and a turn that was under
 * way there, or a message the host took and never began a turn for, may
 * have no end of its own before it. Nothing more comes for either, so the
 * hub ends them itself: a conversation never shows as working for a session
 * that is gone.
 */
import type { HostEvent } from '@vantage/host/contract';
import type { Db } from '../db/db.ts';
import type { Hosted } from './hosted-row.ts';
import { RUNNING } from './store.ts';

export const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** Why a session that ended without an error left a turn undone, as its person reads it. */
const CUT = 'The session on the host ended before this turn did.';

/**
 * The events the host owed before its session ended, for the hub to take as
 * the host's own: each steer the turn never read waits again, the turn under
 * way ends, and a message the host took with no turn begun ends as a turn
 * that did nothing. A message whose send the host has yet to answer is not
 * lost: the host refuses it, and it goes again.
 */
export async function owedBy(tx: Db, at: Hosted, end: Extract<HostEvent, { kind: 'session.ended' }>): Promise<HostEvent[]> {
  const over = (turn: string): HostEvent => ({ kind: 'turn.ended', turn, ...(end.why === 'stopped' ? { outcome: 'stopped' } : { outcome: 'failed', error: end.error ?? CUT }), model: '', tokens: NO_TOKENS, costUsd: 0, ms: 0 });
  const steers = at.turn === null ? [] : await tx.query<{ id: string }>("select id from sprout_queue where conversation_id = $1 and turn = $2 and state = 'taken' and steered is not null order by created_at", [at.id, at.turn]);
  const taken = await tx.query<{ id: string; turn: string }>(
    `select q.id, q.turn from sprout_queue q
      where q.conversation_id = $1 and ${RUNNING} and q.turn is distinct from $2 and q.turn is distinct from $3
        and not exists (select 1 from sprout_host_commands c where c.conversation_id = $1 and c.command ->> 'do' = 'send' and c.command ->> 'turn' = q.turn)`,
    [at.id, at.turn, at.held],
  );
  return [
    ...steers.map((s): HostEvent => ({ kind: 'steered', message: s.id, taken: false })),
    ...(at.turn === null ? [] : [over(at.turn)]),
    ...taken.flatMap((m): HostEvent[] => [{ kind: 'turn.started', turn: m.turn, message: m.id, model: '' }, over(m.turn)]),
  ];
}
