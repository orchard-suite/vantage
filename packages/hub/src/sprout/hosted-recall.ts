/**
 * What a new session of a conversation on a host is told of the
 * conversation so far (ORC-0063, Design): the hub's record is what a
 * session is rebuilt from, and the files its host kept, the agent's own
 * session among them, are a speed-up. A session the host let go, a
 * sandbox that was lost, a chat the hub ran itself before it ran none, and an agent
 * that cannot read its old session all open a session that knows nothing;
 * its first message carries what was said before, as the person still
 * sees it. What a person went back past, and what came before they began
 * again, stays out, as it did for the session that held it.
 */
import type { Db } from '../db/db.ts';
import { eventsAfter } from './store.ts';
import { Transcript } from './transcript.ts';

/** The most of the conversation a new session is told, in bytes: the newest of it, where it has more. */
export const RECALL_BYTES = 120_000;
/** Read a page at a time. */
const PAGE = 1000;

const HEADER = [
  "[From the hub, not the person: this conversation began before the session you run in now, and you remember none of it. Here is what was said in it so far, as the hub kept it: the person's messages, your answers, and the tools you used. Go on from it as your own memory; files it names may still be in your work folder. The person's new message follows it.]",
  '',
].join('\n');

/**
 * What was said in the conversation before one of the person's messages,
 * for a session that knows nothing of it; none when nothing was, or when
 * that message begins again on purpose. `called` is what the agent goes by
 * in it (persona-follow.ts).
 */
export async function recallBefore(db: Db, conversationId: string, message: string, called?: string, most = RECALL_BYTES): Promise<string | undefined> {
  const past = new Transcript(HEADER, false, called);
  // What the conversation was opened from, as an earlier session read it; one no turn read yet goes with the message itself (hosted-words.ts).
  const told = new Set(
    (
      await db.query<{ seq: string | number }>(
        "select a.seq from sprout_events a where a.conversation_id = $1 and a.body->>'kind' = 'about' and exists (select 1 from sprout_events t where t.conversation_id = a.conversation_id and t.seq > a.seq and t.body->>'kind' = 'turn.started')",
        [conversationId],
      )
    ).map((r) => Number(r.seq)),
  );
  let after = 0;
  for (;;) {
    const events = await eventsAfter(db, conversationId, after, PAGE);
    for (const e of events) {
      if (e.kind === 'sent' && e.fresh) past.clear();
      if (e.kind === 'rewound') past.cut(e.message);
      if (e.kind === 'about' && told.has(e.seq)) past.opened(e.about.title, e.about.text);
      past.add(e);
    }
    const last = events.at(-1);
    if (!last || events.length < PAGE) break;
    after = last.seq;
  }
  // The message is the last thing said, where the hub wrote it already: the session reads it as the message it answers.
  past.unsay(message);
  return past.empty ? undefined : past.text(most);
}
