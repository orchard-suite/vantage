/** Brings a seeded preview hub to rest, so that the first picture taken of it and the last show the same work. */
import type { AppContext } from '../packages/hub/src/context.ts';
import { settleMoved } from '../packages/hub/src/tracking/ask-settle.ts';
import type { Worker } from '../packages/hub/src/worker/loop.ts';

/** What the worker does later than this, in the hub's own time, is no part of the seed. */
const SOON = '1 minute';
/** The most looks for work the seed left: some kinds of work queue themselves again. */
const LOOKS = 5;

/** Does all the work the seed left for the worker, and the work that leaves, whenever it is due. */
export async function settle(ctx: AppContext, worker: Pick<Worker, 'drain'>): Promise<void> {
  const { db } = ctx;
  for (let i = 0; i < LOOKS; i++) {
    await worker.drain();
    const asks = await settleMoved(ctx);
    if (!asks && !(await db.query(`update jobs set run_at = now() where state = 'queued' and run_at <= now() + interval '${SOON}' returning id`)).length) break;
  }
  // Work done side by side touches items in any order, and a list shows the last touched first: the newest of them were touched last, on every run.
  await db.query(`update item_rows i set updated_at = now() - o.n * interval '1 millisecond' from (select id, row_number() over (order by length(key) desc, key desc) as n from item_rows where updated_at > now() - interval '5 minutes') o where o.id = i.id`);
}
