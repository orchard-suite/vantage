/** Queues the look that sets every open request's next target moment again (target-notices.ts): what moves them queues this, and never the telling. */
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

/** Queues the look that sets every open request's next follow-up again (follow-job.ts), in one space or the whole organization. */
export async function queueFollowUps(db: Db, orgId: string, workspaceId?: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'follow-up', payload: workspaceId ? { workspace: workspaceId } : {}, dedupeKey: `follow-ups:${workspaceId ?? orgId}` });
}

/** In one space whose lanes changed, or in the whole organization, whose working time did. What moves a target's moment moves a follow-up's. */
export async function queueTargets(db: Db, orgId: string, workspaceId?: string): Promise<void> {
  await queueFollowUps(db, orgId, workspaceId);
  await enqueue(db, { orgId, kind: 'target-notice', payload: workspaceId ? { workspace: workspaceId } : {}, dedupeKey: `targets:${workspaceId ?? orgId}` });
}
