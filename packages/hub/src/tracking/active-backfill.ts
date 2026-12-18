/**
 * Gives each item from before the hub kept an item's last activity its
 * last write as its activity, after the migration that made the column
 * (0260). The migration changes the shape alone, so it holds item_rows
 * only for a moment while the hub serves; the rows are filled here, a
 * batch at a time, each batch its own short commit that skips any row a
 * writer holds, so it never waits on a writer and no writer waits on it.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { settling, steady } from '../db/migrate.ts';

const BATCH = 2000;

/** Answers how many items it filled; once the column is held to not null it reads one row and does nothing. */
export async function backfillActivity(db: Db, log: Logger): Promise<number> {
  if (await held(db)) return 0;
  // An item a tracker brought keeps its last write as its activity only until its mirror reads its ticket whole:
  // every live Jira mirror owes that read once, while items still wait for an activity.
  if (await waiting(db)) await settling(log, 'activity.mirrors', () => db.query("update workspace_mirrors set read_all = true where live and tracker = 'jira' and not read_all"));
  let filled = 0;
  for (;;) {
    const rows = await settling(log, 'activity.batch', () =>
      db.query<{ id: string }>(
        `update item_rows r set active_at = r.updated_at
           from (select id from item_rows where active_at is null order by id limit ${BATCH} for update skip locked) b
          where r.id = b.id and r.active_at is null
          returning r.id`,
      ),
    );
    filled += rows.length;
    if (rows.length) continue;
    // What is left is held by a writer, or by another process filling it.
    if (!(await waiting(db))) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  await settling(log, 'activity.held', () =>
    db.transaction(async (tx) => {
      await steady(tx);
      if (await held(tx)) return;
      await tx.exec('alter table item_rows alter column active_at set not null');
    }),
  );
  // A read filters on the column; until it is analyzed the planner guesses almost no row passes.
  await db.exec('analyze item_rows');
  log.info('activity.backfilled', { filled });
  return filled;
}

async function held(db: Db): Promise<boolean> {
  const [col] = await db.query<{ held: boolean }>("select attnotnull as held from pg_attribute where attrelid = 'item_rows'::regclass and attname = 'active_at'");
  return col?.held ?? true;
}

async function waiting(db: Db): Promise<boolean> {
  return (await db.query('select 1 as x from item_rows where active_at is null limit 1')).length > 0;
}
