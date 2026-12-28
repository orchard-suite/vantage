/**
 * The worker's pass that keeps people's file names fresh (VAN-5028 point
 * 12), as each person: a minute after the last reading while they look,
 * every ten minutes for everyone who was here in the last thirty days.
 * One reading asks the store's change feed what moved, reads again the
 * files they met on other sites, looks up the files their work names,
 * and tells a change made in an app from the store's own notes. A worker
 * takes each person it reads for a few minutes, so two never read the
 * same list.
 */
import type { AppContext } from '../context.ts';
import { noProving } from '../proving/org.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { fewAtOnce } from './acts.ts';
import { asPerson } from './as-person.ts';
import { stillTheirs, tellFiles, versionsOf } from './changes.ts';
import { checkCopies, copiesGone } from './copies.ts';
import { keepFiles } from './facts.ts';
import type { ListState } from './file-model.ts';
import { fileFacts } from './files.ts';
import { dropList, LOOK_FRESH_MS, readFeed } from './listed.ts';
import { openNamed, readNamed } from './mentions.ts';
import { withStore, type Store } from './session.ts';

/** The least time between two passes. */
export const LISTS_MS = 1_000;
const PER_PASS = 60;
const AT_ONCE = 8;
const LOOKING = "interval '30 minutes'";
const ACTIVE = "interval '30 days'";
const WARM = "interval '10 minutes'";
/** How long a person whose tools are off, or who must sign in first, is left alone while they do not look. */
const GAP = "interval '1 hour'";
const SWEEP_MS = 3_600_000;
/** How many files on other sites one reading asks about, and how old their facts get. */
const ELSEWHERE = 20;

let swept = 0;

/** When a person's list is due: soon while they look, now and then while they are here at all, never before a worker that took it is done. */
const DUE_AT = `greatest(coalesce(m.taken_until, 'epoch'), least(
    case when m.looked_at > now() - ${LOOKING} and m.gap is distinct from 'no-feed' then m.read_at + interval '${LOOK_FRESH_MS / 1000} seconds' end,
    case when greatest(m.looked_at, u.day_looked) > now() - ${ACTIVE} then m.read_at + case when m.gap in ('off', 'sign-in', 'no-feed') then ${GAP} else ${WARM} end end))`;
const PEOPLE = 'drive_marks m join users u on u.id = m.user_id and u.disabled_at is null';

/** One pass: the lists due, read; answers how many. */
export async function refreshLists(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  if (Date.now() - swept > SWEEP_MS) {
    swept = Date.now();
    await sweep(ctx);
  }
  // An organization's files are read only where an admin switched the tools on.
  const orgs = await db.query<{ org_id: string }>(`select org_id from tool_switches where template = $1 and is_on and ${noProving('org_id')}`, [ctx.config.SPROUT_FILES_TEMPLATE]);
  for (const { org_id } of orgs) await readNamed(ctx, org_id);
  await db.query(
    `insert into drive_marks (user_id, org_id, looked_at) select id, org_id, 'epoch' from users
       where org_id = any($1::text[]) and disabled_at is null and day_looked > now() - ${ACTIVE} on conflict do nothing`,
    [orgs.map((o) => o.org_id)],
  );
  const due = await db.query<{ org_id: string; user_id: string }>(
    `update drive_marks d set taken_until = now() + interval '5 minutes'
       from (select m.user_id from ${PEOPLE} where ${DUE_AT} <= now() order by m.looked_at > now() - ${LOOKING} desc, m.read_at limit $1 for update of m skip locked) x
      where d.user_id = x.user_id returning d.org_id, d.user_id`,
    [PER_PASS],
  );
  await fewAtOnce(due, AT_ONCE, async (d) => {
    const p = await asPerson(db, d.org_id, d.user_id);
    if (p) await readOne(ctx, p);
  });
  if (due.length) ctx.log.info('files.lists.read', { people: due.length });
  return due.length;
}

/** How long until a list is due, in milliseconds; the sweep comes hourly. */
export async function listsDue(ctx: AppContext): Promise<number> {
  const [r] = await ctx.db.query<{ wait: number | null }>(`select (extract(epoch from min(${DUE_AT}) - now()) * 1000)::float8 as wait from ${PEOPLE}`);
  return Math.min(r?.wait ?? Infinity, swept + SWEEP_MS - Date.now());
}

/** Reads one person's list, and what of theirs hangs on it. */
async function readOne(ctx: AppContext, p: Principal): Promise<void> {
  const settle = (gap: ListState['gap'] | null, more = false) => ctx.db.query(`update drive_marks set gap = $2, taken_until = null${more ? '' : ', read_at = now()'} where user_id = $1`, [p.userId, gap]);
  let reached = false;
  try {
    await withStore(ctx, p, async (store) => {
      reached = true;
      let moved = false;
      let gap: ListState['gap'] | null = null;
      let more = false;
      try {
        const feed = await readFeed(ctx, p, store, () => tellFiles(ctx.db, p.userId));
        await copiesGone(ctx, p.userId, feed.gone);
        ({ moved, more } = feed);
      } catch (err) {
        // The tools hold no change feed: what they do hold still works.
        if (!(err instanceof HttpError) || (err.status !== 409 && err.status !== 404)) throw err;
        gap = 'no-feed';
        ctx.log.info('files.list.no_feed', { userId: p.userId, why: err.message });
      }
      const was = await ctx.db.query<{ gap: string | null; listed: boolean; links: string }>('select gap, listed_at is not null as listed, (select count(*) from file_links where user_id = $1 and file_id is not null) as links from drive_marks where user_id = $1', [p.userId]);
      await readElsewhere(ctx, p, store);
      await openNamed(ctx, p, store);
      const stands = await checkMoved(ctx, p, store);
      await checkCopies(ctx, p, store);
      await settle(gap, more);
      const [now] = await ctx.db.query<{ links: string }>('select count(*) as links from file_links where user_id = $1 and file_id is not null', [p.userId]);
      if (moved || stands || was[0]?.gap !== gap || now?.links !== was[0]?.links) await tellFiles(ctx.db, p.userId);
    });
  } catch (err) {
    const gap = !(err instanceof HttpError) ? 'failed' : err.status === 403 ? 'sign-in' : err.status === 409 && !reached ? 'off' : 'failed';
    if (gap !== 'failed') await dropList(ctx.db, p.userId);
    ctx.log.warn('files.list.failed', { userId: p.userId, gap, error: (err as Error).message });
    await settle(gap);
    await tellFiles(ctx.db, p.userId);
  }
}

/** Reads again the files a person met outside their own drive, which no feed of theirs names: oldest first, a few at a time. One they may not open any more leaves their lists. */
async function readElsewhere(ctx: AppContext, p: Principal, store: Store): Promise<void> {
  const rows = await ctx.db.query<{ file_id: string }>(
    `select f.file_id from person_files f join drive_marks m on m.user_id = f.user_id
      where f.user_id = $1 and position('~' in f.file_id) > 0 and f.read_at < now() - case when m.looked_at > now() - ${LOOKING} then ${WARM} else interval '1 day' end
      order by f.read_at limit $2`,
    [p.userId, ELSEWHERE],
  );
  await fewAtOnce(rows, 4, async ({ file_id }) => {
    try {
      await keepFiles(ctx.db, p, [await fileFacts(ctx, p, store, file_id)]);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      if (err.status !== 404 && !/^the store answered 403\b/.test(err.message)) return;
      await ctx.db.query('delete from person_files where user_id = $1 and file_id = $2', [p.userId, file_id]);
      await copiesGone(ctx, p.userId, [file_id]);
    }
  });
}

/** Looks at each file whose mark moved since Sprout's last change to it: when its newest version is still that change, Undo stays. Answers whether any did. */
async function checkMoved(ctx: AppContext, p: Principal, store: Store): Promise<boolean> {
  const rows = await ctx.db.query<{ id: string; file_id: string; version: string; version_before: string | null; version_after: string | null }>(
    `select * from (
       select distinct on (c.file_id) c.id, c.file_id, c.undo, f.version, c.version_before, c.version_after, c.stands, c.checked from file_changes c join person_files f on f.user_id = c.user_id and f.file_id = c.file_id
        where c.user_id = $1 and c.at > now() - interval '7 days' order by c.file_id, c.at desc) t
      where undo is null and version_after is not null and version is not null and version is distinct from stands and checked is distinct from version limit 20`,
    [p.userId],
  );
  let any = false;
  await fewAtOnce(rows, 4, async (r) => {
    const ours = stillTheirs(await versionsOf(store, r.file_id, 3), r);
    any ||= ours;
    await ctx.db.query('update file_changes set checked = $2, stands = case when $3 then $2 else stands end where id = $1', [r.id, r.version, ours]);
  });
  return any;
}

/** Forgets the files of people who left, and what work that is gone named. */
async function sweep(ctx: AppContext): Promise<void> {
  for (const table of ['drive_files', 'drive_marks', 'person_files', 'file_links']) await ctx.db.query(`delete from ${table} where user_id in (select id from users where disabled_at is not null)`);
  await ctx.db.query(
    `delete from file_mentions m where not exists (select 1 from item_rows i where m.source_kind = 'item' and i.id = m.source_id)
        and not exists (select 1 from decisions d where m.source_kind = 'record' and d.id = m.source_id)
        and not exists (select 1 from documents d where m.source_kind = 'document' and d.id = m.source_id)`,
  );
}
