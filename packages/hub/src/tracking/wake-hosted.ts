/**
 * A wake for a conversation that runs in the sandbox (ORC-1021). A
 * listener resumes a session on its person's machine; nothing listens in
 * the shared host, where a conversation turns only on a message in its
 * queue. So when an item a sandbox conversation started on wakes, such as
 * one whose Start card's work is done, the hub sends that conversation the
 * words a listener would have resumed its session with, and keeps the wake
 * as landed.
 */
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { advance } from '../sprout/hosted.ts';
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
}

/** Sends the wake to the waiter's newest sandbox conversation on the item, if it has one; answers whether it did. */
export async function wakeHosted(ctx: AppContext, w: MadeWake): Promise<boolean> {
  const c = await maybe<{ id: string }>(
    ctx.db,
    `select id from sprout_conversations where org_id = $1 and item_id = $2 and user_id = $3 and host = $4 and works = 'start' order by created_at desc limit 1`,
    [w.orgId, w.itemId, w.userId, SHARED_HOST],
  );
  if (!c) return false;
  await enqueue(ctx.db, c.id, wakeMessage({ item: w.key, title: w.title }), { scheduled: true });
  // The sandbox hears it now: nothing else there turns the conversation until its next event.
  await advance(ctx, c.id);
  await reportWake(ctx.db, { orgId: w.orgId, userId: w.userId }, wakeId({ item: w.key, run: w.run, until: w.until }), 'landed', 'the hub sent it to its conversation in the sandbox');
  ctx.log.info('item.woke-hosted', { item: w.key, conversationId: c.id });
  return true;
}
