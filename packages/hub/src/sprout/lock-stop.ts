/**
 * A person ends the agent that holds a lock on an item (tracking/lock.ts):
 * its conversation ends, so what it was handed is free at once. A request
 * it was still sorting goes back to be worked by people, and the rest it
 * was handed go to a new run.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { conflict } from '../http.ts';
import { recheckInstall } from '../jobs/fire.ts';
import { giveBack } from '../jobs/triage.ts';
import { findItem, requireAuthor } from '../tracking/access.ts';
import { lockOf } from '../tracking/lock.ts';
import { endConversation, type Ending } from './end-conversation.ts';

export async function stopLock(ctx: AppContext, p: Principal, key: string): Promise<void> {
  const f = await findItem(ctx, p, key);
  requireAuthor(f);
  const l = await lockOf(ctx.db, p.orgId, f.item.id);
  if (!l) return;
  const c = await maybe<Ending & { install: string | null }>(
    ctx.db,
    'select c.id, c.user_id, h.turn, j.install_id as install from sprout_conversation_rows c left join sprout_hosted h on h.conversation_id = c.id left join job_fires j on j.org_id = c.org_id and j.run = c.job_run where c.id = $1',
    [l.conversation],
  );
  if (!c) throw conflict(`${f.item.key} is free already`);
  await endConversation(ctx, p.orgId, c);
  ctx.log.info('lock.stopped', { item: f.item.key, why: l.why, conversationId: c.id });
  if (l.why !== 'triage' || !c.install) return;
  await giveBack(ctx.db, p.orgId, f.item.id, 'triage', 'A person stopped the triage agent, so this comes back to be worked here.');
  await recheckInstall(ctx.db, p.orgId, c.install);
}
