/**
 * A run of the detectors after an event (VAN-3032): queued once for a
 * burst of writes, held back a little, so the writes of one burst are one
 * run. It never fails the write that queued it.
 */
import type { AppContext } from '../context.ts';
import { enqueue } from '../worker/jobs.ts';

/** How long a run after an event waits, so the writes of one burst are one run. */
export const DEBOUNCE_MS = 30_000;

export async function queueDetectors(ctx: AppContext, orgId: string): Promise<void> {
  try {
    await enqueue(ctx.db, { orgId, kind: 'insights', payload: { by: 'event' }, runAt: new Date(Date.now() + DEBOUNCE_MS), dedupeKey: `insights:${orgId}` });
  } catch (err) {
    ctx.log.warn('insights.queue.failed', { orgId, error: (err as Error).message });
  }
}
