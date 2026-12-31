/** Brings a seeded preview hub to rest, so that the first picture taken of it and the last show the same work. */
import type { AppContext } from '../packages/hub/src/context.ts';
import { badgePass } from '../packages/hub/src/badges/pass.ts';
import { settleMoved } from '../packages/hub/src/tracking/ask-settle.ts';
import type { Worker } from '../packages/hub/src/worker/loop.ts';

/** What the worker does later than this, in the hub's own time, is no part of the seed. */
const SOON = '1 minute';
/** The most looks for work the seed left: some kinds of work queue themselves again. */
const LOOKS = 5;

/** Does all the work the seed left for the worker, and the work that leaves, whenever it is due. */
export async function settle(ctx: AppContext, worker: Pick<Worker, 'drain'>): Promise<void> {
  const { db } = ctx;
  // Each person's badges are read whole again, or what was seeded after their first read shows up whenever they next do something.
  await db.query('update badge_people set wanted_at = now(), full_at = null where arrived_at is not null');
  while (await badgePass(ctx, ctx.log));
  for (let i = 0; i < LOOKS; i++) {
    await worker.drain();
    const asks = await settleMoved(ctx);
    if (!asks && !(await db.query(`update jobs set run_at = now() where state = 'queued' and run_at <= now() + interval '${SOON}' returning id`)).length) break;
  }
}

/** How long nobody takes up work before the builders are all at theirs, and the longest that is waited for. */
const QUIET_S = 8;
const MOST_S = 60;

/** Waits until every builder the seed started holds its item: they come one by one once the hub answers, and a picture would catch some and miss others. */
export async function buildersIn({ db }: Pick<AppContext, 'db'>): Promise<void> {
  const held = async (): Promise<number> => (await db.query<{ n: number }>('select count(*)::int as n from item_rows where claim_until > now()'))[0]!.n;
  let was = await held();
  for (let s = 0, quiet = 0; s < MOST_S && quiet < QUIET_S; s++) {
    await Bun.sleep(1000);
    const n = await held();
    quiet = n === was ? quiet + 1 : 0;
    was = n;
  }
}

/** Puts what sorts by time in one order on every run: each time to its minute, and in a minute by key, since work done side by side is written in any order. */
export async function level({ db }: Pick<AppContext, 'db'>): Promise<void> {
  const at = ['created_at', 'updated_at', 'active_at'].map((c) => `${c} = date_trunc('minute', i.${c}) - o.n * interval '1 millisecond'`).join(', ');
  await db.query(`update item_rows i set ${at} from (select id, row_number() over (order by length(key) desc, key desc) as n from item_rows) o where o.id = i.id`);
  // The builders took their work side by side too.
  await db.query(`update item_events e set at = i.updated_at from item_rows i where i.id = e.item_id and e.type = 'claimed' and i.claim_run like 'conversation:%' and i.claim_until > now() and e.at > now() - interval '5 minutes'`);
}
