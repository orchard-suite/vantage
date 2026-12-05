/**
 * A run of the detectors after a change (VAN-3032, VAN-3123 point 7). The
 * insights model reads the item feed from its own bookmark and queues one
 * run for each organization a stretch of the feed touched, held back a
 * little, so the writes of one burst are one run; a write never queues one.
 * A change that is not on the feed (a decision record) asks for the run
 * itself. Asking never fails the write that asked.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Model } from '../models/model.ts';
import { enqueue } from '../worker/jobs.ts';

/** How long a run after a change waits, so the writes of one burst are one run. */
export const DEBOUNCE_MS = 30_000;

/** Queues the organization's run, unless one already waits. */
async function wantRun(db: Db, orgId: string): Promise<void> {
  await enqueue(db, { orgId, kind: 'insights', payload: { by: 'event' }, runAt: new Date(Date.now() + DEBOUNCE_MS), dedupeKey: `insights:${orgId}` });
}

/** The insights model: it keeps no rows, and queues a run for each organization a stretch touched. */
export const insights: Model = {
  name: 'insights',
  version: 0,
  async fold(tx, from, to) {
    const orgs = await tx.query<{ org_id: string }>('select distinct org_id from item_events where position > $1 and position <= $2', [from, to]);
    for (const o of orgs) await wantRun(tx, o.org_id);
  },
  // Nothing is kept: the feed before the bookmark was run on when it was written, and the nightly net runs every organization.
  async rebuild() {},
};

/** A change off the item feed asks for a run itself. */
export async function queueDetectors(ctx: AppContext, orgId: string): Promise<void> {
  try {
    await wantRun(ctx.db, orgId);
  } catch (err) {
    ctx.log.warn('insights.queue.failed', { orgId, error: (err as Error).message });
  }
}
