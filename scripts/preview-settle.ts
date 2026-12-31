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

/** The minutes a real item of each size takes at least, since the seed does its work in a moment; one with no size takes `none`. */
const TAKES_MIN = { S: 25, M: 60, L: 150, XL: 320, none: 40 };

/** Gives each item the seed finished in a moment the time its work would take, by its size and its key, so what a page measures is the same on every run. */
export async function workTime({ db }: Pick<AppContext, 'db'>): Promise<void> {
  await db.query(`with done as (
      select e.item_id, max(e.position) as position, make_interval(mins => coalesce(($1::jsonb ->> (i.labels ->> 'size'))::int, ${TAKES_MIN.none}) + abs(hashtext(i.key)) % 20) as took
        from item_events e join item_rows i on i.id = e.item_id
       where e.type = 'moved' and e.data ->> 'class' = 'done'
         and e.at - (select min(c.at) from item_events c where c.item_id = e.item_id and c.type = 'claimed') between interval '0' and interval '5 minutes'
       group by e.item_id, i.key, i.labels),
    earlier as (update item_events e set at = e.at - d.took from done d where e.item_id = d.item_id and e.position < d.position)
    update item_rows i set created_at = i.created_at - d.took, began = i.began - d.took from done d where i.id = d.item_id`, [JSON.stringify(TAKES_MIN)]);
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

/** How long the seed takes at most, in the hub's own time: what it wrote since then was written now. */
const SEEDED_IN = '5 minutes';

/** Puts what sorts by time in one order on every run: all the seed did now at one time, whatever minute a busy machine wrote it in, anything older to its minute, and in one time by key, since work done side by side is written in any order. */
export async function level({ db }: Pick<AppContext, 'db'>): Promise<void> {
  const at = ['created_at', 'updated_at', 'active_at'].map((c) => `${c} = case when i.${c} > now() - interval '${SEEDED_IN}' then now() - interval '1 minute' else date_trunc('minute', i.${c}) end - o.n * interval '1 millisecond'`).join(', ');
  await db.query(`update item_rows i set ${at} from (select id, row_number() over (order by length(key) desc, key desc) as n from item_rows) o where o.id = i.id`);
  // A chat the seed held now moved last whenever its turn ended, and turns end side by side: the one begun last comes first.
  await db.query(`update sprout_conversation_rows c set updated_at = now() - interval '1 minute' - o.n * interval '1 millisecond'
    from (select id, row_number() over (order by created_at desc, id desc) as n from sprout_conversation_rows where updated_at > now() - interval '${SEEDED_IN}') o where o.id = c.id`);
  // The builders took their work side by side too.
  await db.query(`update item_events e set at = i.updated_at from item_rows i where i.id = e.item_id and e.type = 'claimed' and i.claim_run like 'conversation:%' and i.claim_until > now() and e.at > now() - interval '5 minutes'`);
}
