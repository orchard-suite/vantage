/**
 * An answer goes back to the Sprout conversation that asked (VAN-3146).
 * Sprout asks on an item, or puts a proposed record before its person, in
 * the middle of a chat, and its turn ends there. The answer is the chat's
 * next message, however the chat was opened: from a step's button, from a
 * card, or by its person. It needs no claim on the item, and it waits on
 * nothing the item waits on. The message is kept in the answer's own
 * write, so an answer is never saved with its chat untold. A Start's run
 * is not told here: it holds its item, and the item's wake carries the
 * answer to it (tracking/wake.ts).
 */
import type { AppContext } from '../context.ts';
import { AGENT_RUN, HOSTED_RUN, hostedConversation, hubSession, type Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { placedById, refOf } from '../decisions/repo.ts';
import { answersOwed, lineOf } from '../tracking/answer-words.ts';
import type { Appended } from '../tracking/notify-items.ts';
import type { EventData, ItemState, Question } from '../tracking/state.ts';
import { SPROUT_AGENT } from './agent.ts';
import { advance } from './hosted.ts';
import { enqueue } from './store.ts';

/** How a run Sprout works under begins: the conversation's id follows. */
const SPROUT_RUN = hubSession(SPROUT_AGENT.id, '');

/** A conversation that asked, and how it works its item, if it does. */
interface Asker {
  readonly id: string;
  readonly works: string | null;
}

/** The person's conversation a run is: Sprout's own run for it, the shared host's name for it, or a session its host opened on a machine. None for any other run, for a job's, or once it is deleted. */
export async function conversationOfRun(db: Db, orgId: string, run: string | null | undefined): Promise<Asker | undefined> {
  if (!run) return undefined;
  const named = run.startsWith(SPROUT_RUN) ? run.slice(SPROUT_RUN.length) : hostedConversation(run);
  if (named) return maybe<Asker>(db, 'select id, works from sprout_conversations where id = $1 and org_id = $2 and job_run is null', [named, orgId]);
  if (run.startsWith(AGENT_RUN)) return undefined;
  return maybe<Asker>(
    db,
    `select c.id, c.works from runs r join sprout_hosted h on h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session') join sprout_conversations c on c.id = h.conversation_id and c.org_id = r.org_id and c.user_id = r.user_id
      where r.org_id = $1 and r.id = $2 and c.job_run is null order by c.created_at desc limit 1`,
    [orgId, run],
  );
}

/** The runs a conversation asks under, by name: Sprout's own for it, and the shared host's. A machine's session is found by its item's events alone. */
const runsOf = (chat: string): string[] => [`${SPROUT_RUN}${chat}`, `${HOSTED_RUN}${chat}`];

/** A question answered, as its event keeps it. */
export type AnsweredData = Extract<EventData, { type: 'answered' }>;

/** The conversation that asked a question, with how many more of its questions on the item are still open. */
export interface AskingChat {
  readonly id: string;
  readonly left: number;
}

/** What the answer's event keeps of the conversation that hears it. */
export const answeredIn = (chat: AskingChat): Pick<AnsweredData, 'chat' | 'held'> => ({ chat: chat.id, ...(chat.left ? { held: true as const } : {}) });

/** The conversation that asked a question and hears its answer; none when no conversation asked it, or a Start's run did. */
export async function chatThatAsked(db: Db, s: Pick<ItemState, 'id' | 'orgId' | 'questions'>, q: Pick<Question, 'id' | 'agent'>): Promise<AskingChat | undefined> {
  if (!q.agent) return undefined;
  const rows = await db.query<{ id: string; run: string | null }>("select data ->> 'id' as id, run from item_events where item_id = $1 and type = 'asked' and data ->> 'id' = any($2::text[])", [s.id, s.questions.map((x) => x.id)]);
  const runs = new Map(rows.map((r) => [r.id, r.run]));
  const run = runs.get(q.id);
  const c = await conversationOfRun(db, s.orgId, run);
  if (!c || c.works === 'start') return undefined;
  return { id: c.id, left: s.questions.filter((x) => x.id !== q.id && runs.get(x.id) === run).length };
}

/** What the conversation hears: each answer it is owed, and to go on. */
const goesOn = (s: Pick<ItemState, 'key' | 'title'>, lines: readonly string[]): string => [`Vantage: ${s.key} (${s.title}) has the ${lines.length === 1 ? 'answer' : 'answers'} you asked for.`, ...lines, `Read where ${s.key} stands now, then go on where you stopped.`].join('\n');

/** Keeps the answer as the conversation's next message, in the answer's own write. While more of its questions are open it waits for the last, which carries them all. The caller turns the conversation once the write is in (`turnChat`). */
export async function sendAnswer(tx: Db, s: Pick<ItemState, 'id' | 'key' | 'title'>, q: Pick<Question, 'text'>, chat: AskingChat, data: AnsweredData): Promise<void> {
  if (chat.left) return;
  await enqueue(tx, chat.id, goesOn(s, [...(await answersOwed(tx, s, { id: chat.id, runs: runsOf(chat.id) })), lineOf(s.key, q.text, data)]), { scheduled: true });
}

/** Sends a conversation the answers on its item that nothing sent it yet: a press on the button that continues it. A Start's run is woken by its item instead. Answers whether it sent any. */
export async function sendOwed(ctx: AppContext, s: Pick<ItemState, 'id' | 'key' | 'title'>, chat: string): Promise<boolean> {
  const sent = await ctx.db.transaction(async (tx) => {
    // Held here, so two presses send it once.
    if (!(await tx.query("select 1 from sprout_conversation_rows where id = $1 and works is distinct from 'start' for update", [chat])).length) return false;
    const lines = await answersOwed(tx, s, { id: chat, runs: runsOf(chat) }, true);
    if (lines.length) await enqueue(tx, chat, goesOn(s, lines), { scheduled: true });
    return lines.length > 0;
  });
  if (sent) await turnChat(ctx, chat);
  return sent;
}

/** Has the conversation's host take its next message now. A failure is logged and never the writer's: the message is kept, and the host's next look takes it. */
export async function turnChat(ctx: AppContext, chat: string): Promise<void> {
  await advance(ctx, chat).then(
    () => ctx.log.info('sprout.answer-back', { conversationId: chat }),
    (err: unknown) => ctx.log.warn('sprout.answer-back.failed', { conversationId: chat, error: err instanceof Error ? err.message : String(err) }),
  );
}

/** Turns each conversation these writes sent an answer to, once they are in. */
export async function turnAnswered(ctx: AppContext, told: readonly Appended[]): Promise<void> {
  const chats = told.flatMap(({ data: d }) => (d.type === 'answered' && d.chat && !d.held ? [d.chat] : []));
  for (const id of new Set(chats)) await turnChat(ctx, id);
}

/**
 * Tells the conversation that proposed a record, or a change to one, how it
 * was ruled, so it goes on. Nothing while the record still waits, when the
 * ruling was made in that conversation, or when an item's wake carries the
 * ruling there. `change` is how a proposed change to an accepted record
 * was ruled.
 */
export async function tellProposer(ctx: AppContext, p: Pick<Principal, 'orgId' | 'conversation'>, id: string, reason?: string, change?: 'accepted' | 'declined'): Promise<void> {
  const c = await maybe<Asker>(
    ctx.db,
    `select c.id, c.works from decision_revisions r join sprout_conversations c on c.id = r.conversation_id and c.org_id = r.org_id
      where r.decision_id = $1 and r.org_id = $2 and c.job_run is null order by r.created_at desc limit 1`,
    [id, p.orgId],
  );
  if (!c || c.works === 'start' || c.id === p.conversation) return;
  const row = await placedById(ctx.db, p.orgId, id);
  if (!row || row.status === 'proposed') return;
  const waiting = await ctx.db.query<{ run: string }>("select i.waiter ->> 'run' as run from item_links l join items i on i.id = l.item_id where i.org_id = $1 and l.rel = 'waits-on' and l.target = $2 and i.waiter is not null and i.class not in ('done', 'parked')", [p.orgId, `record:${id}`]);
  for (const w of waiting) if ((await conversationOfRun(ctx.db, p.orgId, w.run))?.id === c.id) return;
  const said = reason?.trim().replace(/^(accepted|declined)\b[:,]?\s*/, '').replace(/[.\s]+$/, '');
  const why = said ? ` The ruling's note: ${said}.` : '';
  const ruled = change ? `the change you proposed to ${refOf(row)} (${row.title}) was ${change}.` : `${refOf(row)} (${row.title}), which you proposed, was ruled: it is ${row.status} now.`;
  await enqueue(ctx.db, c.id, `Vantage: ${ruled}${why}\nGo on where you stopped.`, { scheduled: true });
  await turnChat(ctx, c.id);
}
