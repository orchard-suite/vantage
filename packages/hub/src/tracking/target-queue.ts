/** Queues the look that sets every open request's next target moment again (target-notices.ts): what moves them queues this, and never the telling. */
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

/** In one space whose lanes changed, or in the whole organization, whose working time did. */
export async function queueTargets(db: Db, orgId: string, workspaceId?: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'target-notice', payload: workspaceId ? { workspace: workspaceId } : {}, dedupeKey: `targets:${workspaceId ?? orgId}` });
}
