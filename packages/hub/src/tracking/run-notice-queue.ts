/** Queues what a started run tells its person (run-notices.ts) from the transaction that wrote it. Its writers import this, never the telling. */
import type { Db } from '../db/db.ts';
import { enqueue } from '../worker/jobs.ts';

/** A question the hub asked on an item, or an ask or a held act of a run's own conversation. */
export type RunNotice = { readonly item: string; readonly question: string } | { readonly conversation: string; readonly ask: string } | { readonly conversation: string; readonly act: string };

export async function queueRunNotice(tx: Db, orgId: string, told: RunNotice): Promise<void> {
  await enqueue(tx, { orgId, kind: 'run-notice', payload: told, dedupeKey: `run-notice:${'question' in told ? told.question : 'ask' in told ? `${told.conversation}:${told.ask}` : told.act}` });
}
