/** A conversation that waits for a place on the shared host, and the one line its person reads of it. */
import { maybe, type Db } from '../db/db.ts';
import type { Hosted } from './hosted-row.ts';
import { openOnHost, SHARED_HOST } from './hosts.ts';
import { appendIn } from './store.ts';

/**
 * Whether the conversation must wait to open on the shared host: its person
 * holds as many open there as one may (ORC-0077 point 15). A quiet one holds
 * no sandbox and counts for nothing, and a job's is held to its install's
 * budget instead. The person's line is held until the transaction ends, so
 * two that open at once cannot both take the last place.
 */
export async function full(tx: Db, at: Hosted): Promise<boolean> {
  if (at.host !== SHARED_HOST || at.job_run !== null) return false;
  await tx.query("select pg_advisory_xact_lock(hashtext('vantage.sprout.hosted'), hashtext($1))", [at.user_id]);
  return (await openOnHost(tx, at.org_id, at.user_id, at.id)) >= at.cap;
}

/** Says once, on the message that waits, that the person's other conversations on the shared host hold every place. */
export async function tellFull(tx: Db, at: Hosted): Promise<void> {
  const m = await maybe<{ id: string }>(
    tx,
    "update sprout_queue set told_at = now() where id = (select id from sprout_queue where conversation_id = $1 and state in ('queued', 'taken') order by created_at limit 1) and told_at is null returning id",
    [at.id],
  );
  if (m) await appendIn(tx, at.id, [{ kind: 'queue.waiting', id: m.id, why: 'hosted' }]);
}
