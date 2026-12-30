/**
 * Work an agent left running, cut off by the end of its session. A
 * subagent or a command in the background lives in the session that
 * started it, so once a conversation closes on its host nothing of it runs,
 * and no host is left to say so. The hub writes each end itself, marked
 * `cut`: a conversation never shows an agent at work in a session that is
 * gone.
 *
 * Its agent does not know either. It is told with the next words it is
 * handed, whoever wrote them, and a chat whose work was cut off wakes to be
 * told. It wakes once: work cut off again before anyone wrote waits for its
 * person, so a session that keeps ending never spends without end. A builder
 * is started again by its item (tracking/rest.ts), and a job by its schedule.
 */
import type { Db } from '../db/db.ts';
import type { EventBody } from './contract.ts';
import type { Hosted } from './hosted-row.ts';
import { appendIn, enqueue } from './store.ts';

/** How the words that tell of it open. */
export const CUT_OPENING = 'Vantage: your last session ended while work you left running was under way';
/** The most pieces of work it names, and the most of each name. */
const NAMED = 12;
const NAME_MAX = 160;

/** Ends what the conversation's agent left running. */
export async function cutLeft(tx: Db, conversationId: string): Promise<void> {
  const left = await tx.query<{ task: string }>(
    `select task from (
       select distinct on (body ->> 'task') body ->> 'task' as task, body ->> 'kind' as kind, seq from sprout_events
        where conversation_id = $1 and body ->> 'kind' in ('task.started', 'task.ended') order by body ->> 'task', seq desc) last
      where kind = 'task.started' order by seq`,
    [conversationId],
  );
  await appendIn(tx, conversationId, left.map((t): EventBody => ({ kind: 'task.ended', task: t.task, status: 'stopped', summary: '', cut: true })));
}

/** What its agent is told of the work cut off since its last turn began; nothing when none was. */
export async function cutWords(tx: Db, conversationId: string): Promise<string | undefined> {
  const cut = await tx.query<{ description: string }>(
    `select s.body ->> 'description' as description from sprout_events e
       join lateral (select body from sprout_events where conversation_id = $1 and body ->> 'kind' = 'task.started' and body ->> 'task' = e.body ->> 'task' and seq < e.seq order by seq desc limit 1) s on true
      where e.conversation_id = $1 and e.body ->> 'kind' = 'task.ended' and e.body ? 'cut' and (s.body ->> 'background')::boolean
        and e.seq > coalesce((select max(seq) from sprout_events where conversation_id = $1 and body ->> 'kind' = 'turn.started'), 0)
      order by e.seq`,
    [conversationId],
  );
  if (!cut.length) return undefined;
  const names = cut.slice(0, NAMED).map((c) => `- ${c.description.length > NAME_MAX ? `${c.description.slice(0, NAME_MAX - 1).trimEnd()}…` : c.description || 'Work with no name'}`);
  return [`${CUT_OPENING}, and it was cut off:`, ...names, ...(cut.length > NAMED ? [`- and ${cut.length - NAMED} more`] : []), '', 'Look at how far it got before you count on it, and start again what is still needed.'].join('\n');
}

/** A chat that closed with work cut off in it wakes to be told, unless words already wait for it, or the last ones it had were these. */
export async function wakeCut(tx: Db, at: Pick<Hosted, 'id' | 'works' | 'job_run' | 'held'>): Promise<void> {
  if (at.works !== null || at.job_run !== null || at.held !== null) return;
  const words = await cutWords(tx, at.id);
  if (words === undefined) return;
  const [said] = await tx.query<{ last: string | null; waits: boolean }>("select (select text from sprout_queue where conversation_id = $1 order by created_at desc limit 1) as last, exists (select 1 from sprout_queue where conversation_id = $1 and state = 'queued') as waits", [at.id]);
  if (said?.waits || said?.last?.startsWith(CUT_OPENING)) return;
  await enqueue(tx, at.id, words, { scheduled: true });
}
