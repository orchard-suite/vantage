/**
 * A wake for a conversation the hub opened (ORC-1021). A listener resumes
 * a session its person opened themself; a conversation of the hub's turns
 * on a message in its queue, in the sandbox and on a machine alike. So when
 * an item wakes whose waiter is the session of a conversation, whether a
 * Start opened it or it took the item up in a chat, the hub sends that
 * conversation the words a listener would have resumed its session with,
 * and keeps the wake as landed: the same chat opens again, wherever it was
 * put away.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { advance } from '../sprout/hosted.ts';
import { conversationOfRun } from '../sprout/answer-back.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { enqueue } from '../sprout/store.ts';
import { wakeId, wakeMessage } from './listener.ts';
import { reportWake } from './wake-outcome.ts';

/** A wake the pass made: the item, the run that waited, its person, and until when the item is held for it. */
export interface MadeWake {
  readonly orgId: string;
  readonly itemId: string;
  readonly key: string;
  readonly title: string;
  readonly run: string;
  readonly userId: string;
  readonly until: string;
  /** How its waits ended, in a line. */
  readonly how?: string;
}

/** Sends the wake to the conversation that waited: the one a Start opened on the item whose session waited, on any host, or the newest in the sandbox, else the conversation the run itself is. Answers whether there is one. */
export async function wakeHosted(ctx: AppContext, w: MadeWake): Promise<boolean> {
  const started = await maybe<{ id: string }>(
    ctx.db,
    `select c.id from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id
      where c.org_id = $1 and c.item_id = $2 and c.user_id = $3 and c.works = 'start'
        and (c.host = $4 or h.session = (select coalesce(r.seat ->> 'thread', r.seat ->> 'session') from runs r where r.org_id = $1 and r.id = $5))
      order by c.created_at desc limit 1`,
    [w.orgId, w.itemId, w.userId, SHARED_HOST, w.run],
  );
  const c = started ?? (await conversationOfRun(ctx.db, w.orgId, w.run));
  if (!c) return false;
  await enqueue(ctx.db, c.id, wakeMessage({ item: w.key, title: w.title, ...(w.how ? { how: w.how } : {}) }), { scheduled: true });
  // Its host hears it now: nothing else there turns the conversation until its next event.
  await advance(ctx, c.id);
  await reportWake(ctx.db, { orgId: w.orgId, userId: w.userId }, wakeId({ item: w.key, run: w.run, until: w.until }), 'landed', 'the hub sent it to the conversation it opened for the work');
  ctx.log.info('item.woke-hosted', { item: w.key, conversationId: c.id });
  return true;
}
