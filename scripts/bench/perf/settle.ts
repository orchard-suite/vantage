/**
 * Waits for a bench hub to be where a hub in use stands at the start of an
 * hour: every read model at the end of the feed, and each person's Desk
 * kept (`desk_rows`). A run that starts before that times the hub's own
 * catching up and not its pages.
 */
import type { Db } from '../../../packages/hub/src/db/db.ts';
import { connectPostgres } from '../../../packages/hub/src/db/postgres.ts';
import { silentLogger } from '../../../packages/hub/src/log.ts';
import { wantDesks } from '../../../packages/hub/src/models/desk.ts';
import { lags, type Lag } from '../../../packages/hub/src/models/model.ts';
import { MODELS } from '../../../packages/hub/src/models/models.ts';

/** Half seconds a run waits for its hub's read models before it stops and says which is behind. */
const CAUGHT_UP_TRIES = 240;
/** Seconds a run waits for its people's Desks. */
const DESK_TRIES = 1_800;
/** Minutes the kept hub may stand where it is before it is stuck, not slow; the first builds of its read models show no progress, so they have longer. */
const STUCK_MINUTES = 5;
const BUILD_MINUTES = 30;

/** People whose Desk waits to be built: marked wanted, kept past its time, or not kept yet. */
export const desksWaiting = async (db: Db): Promise<number> =>
  (
    await db.query<{ n: number }>(
      `select count(*)::int as n from users u where u.disabled_at is null
         and (not exists (select 1 from desk_rows d where d.user_id = u.id and d.until > now()) or exists (select 1 from desk_wanted w where w.user_id = u.id))`,
    )
  )[0]!.n;

/** Asks for the Desk of each person who has none kept, as their first look would: on a hub in use everyone who works has one. */
export async function wantMissingDesks(db: Db): Promise<void> {
  const rows = await db.query<{ org_id: string; ids: string[] }>('select u.org_id, array_agg(u.id) as ids from users u where u.disabled_at is null and not exists (select 1 from desk_rows d where d.user_id = u.id) group by u.org_id');
  for (const r of rows) await wantDesks(db, r.org_id, r.ids);
}

/** What a kept hub has left before a run can copy it. */
export interface Left {
  readonly built: boolean;
  readonly behind: number;
  readonly asks: number;
  readonly waiting: number;
  readonly desks: number;
}

/**
 * Watches a kept hub get closer to ready. The bench holds this machine's
 * landing line while it waits, so a hub that stands still ends the run,
 * with what is left and what its database was doing.
 */
export function movesBy(db: Db): (left: Left) => Promise<void> {
  let was = '';
  let since = performance.now();
  return async ({ built, behind, asks, waiting, desks }) => {
    const now = JSON.stringify([built, behind, asks, waiting, desks]);
    if (now !== was) {
      was = now;
      since = performance.now();
      return;
    }
    const minutes = built ? STUCK_MINUTES : BUILD_MINUTES;
    if (performance.now() - since < minutes * 60_000) return;
    const busy = await db.query<{ line: string }>(
      `select concat_ws(' ', state, coalesce(wait_event, 'running'), round(extract(epoch from now() - state_change)) || ' s', left(regexp_replace(query, '\\s+', ' ', 'g'), 160)) as line
         from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and state <> 'idle' order by state_change`,
    );
    const what = built ? `${behind} positions, ${asks} of the question pass, ${waiting} facts marks and ${desks} Desks` : 'the read models this code keeps';
    throw new Error(`the kept hub stood still for ${minutes} minutes with ${what} still to do; its database was running ${busy.length ? `\n${busy.map((b) => b.line).join('\n')}` : 'nothing, so its worker is stuck'}`);
  };
}

/**
 * Moves the kept hub's kept Desks on to today: each is due again at
 * midnight, and a run on a new day would build a thousand of them, minutes
 * of work, to show made-up items one day older.
 */
export async function desksToToday(db: Db): Promise<void> {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  await db.query('update desk_rows set until = $1 where until <= now()', [midnight]);
}

/**
 * Sets when each person's day was last read to a moment in the last ten
 * minutes: the worker reads every day again that often (day/copy.ts
 * WARM_MS), so on a hub in use they come due in turn. A copy made an hour
 * ago has them all due at once, and the run would time that.
 */
export async function daysInTurn(db: Db): Promise<void> {
  await db.query("update day_copies set read_at = now() - random() * interval '10 minutes', wanted_at = null, taken_until = null");
}

/**
 * Reads a hub's whole database into memory, as it stands on a server that
 * has run for days: a fresh copy is all on disk, and its first minutes
 * would time the disk. The largest go first, so the small ones people read
 * most are the last in Postgres's own cache.
 */
export async function inMemory(db: Db): Promise<void> {
  await db.exec('create extension if not exists pg_prewarm');
  await db.query("select sum(pg_prewarm(r.oid)) from (select c.oid from pg_class c where c.relkind in ('r', 'i', 't', 'm') and c.relpersistence = 'p' order by pg_relation_size(c.oid) desc) r");
}

/** The read models that have not folded the whole feed, how far each is behind, and for how many seconds. */
export async function lagging(url: string): Promise<Lag[]> {
  const db = connectPostgres(url, silentLogger, { max: 1 });
  try {
    return (await lags(db, MODELS)).filter((l) => l.behind > 0);
  } finally {
    await db.close();
  }
}

/** A person who just saved waits for the read models to reach their save, up to CATCH_UP_MS a page, so a run that starts with one behind times that wait and not the page. */
export async function caughtUp(url: string): Promise<void> {
  for (let i = 0; ; i++) {
    const behind = await lagging(url);
    if (!behind.length) return;
    if (i === CAUGHT_UP_TRIES) throw new Error(`the run's hub never caught up: ${behind.map((l) => `${l.model} ${l.behind} positions behind`).join(', ')}`);
    await Bun.sleep(500);
  }
}

/**
 * Waits until the hub has done what readying a run's people left it: the
 * read models folded, and each Desk that readying touched built again.
 * People at work start their hour on kept Desks, so a run that starts
 * with them still to build times a first morning and not the pages.
 */
export async function readied(url: string, log: (line: string) => void): Promise<void> {
  const db = connectPostgres(url, silentLogger, { max: 1 });
  try {
    for (let i = 0; ; i++) {
      const left = await desksWaiting(db);
      if (!left) break;
      if (i === DESK_TRIES) throw new Error(`${left} Desks were still to build after ${DESK_TRIES / 60} minutes`);
      if (i % 30 === 0) log(`run: ${left} Desks still to build before the people start`);
      await Bun.sleep(1_000);
    }
  } finally {
    await db.close();
  }
  await caughtUp(url);
}
