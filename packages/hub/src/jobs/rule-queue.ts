/**
 * The one hook a workspace's makers call (VAN-3112): a workspace made, or
 * changed to another kind of space, queues the installs its kind's rules
 * owe it. It reads only the database, so sign-in and a profile change
 * never wait on the catalog.
 */
import { maybe, type Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

/** Queues the rules' installs for a workspace made or changed just now; an organization with no rules queues nothing. Call inside the transaction that made or changed it. */
export async function queueRules(db: Db, orgId: string, workspaceId: string): Promise<void> {
  if (!(await maybe(db, 'select 1 as x from job_rules where org_id = $1 and removed_at is null limit 1', [orgId]))) return;
  await enqueue(db, { orgId, kind: 'job-rules', payload: { workspace: workspaceId }, dedupeKey: `job-rules:${workspaceId}` });
}

