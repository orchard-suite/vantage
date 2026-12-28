/**
 * What the worker does to people's files for them (VAN-5028 points 11 and
 * 12), as each person, apart from the name list, so a press never waits
 * on a long reading: an Undo they asked for; a file another tool saved,
 * read from its store so it stands on their list like any other; and a
 * deck's PowerPoint copy to save again. What fails for a moment is tried
 * again, each time later; what cannot be done says why.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { isLinkId } from './address.ts';
import { asPerson } from './as-person.ts';
import { passes, stillTheirs, tellFiles, undoChange, versionsOf, type UndoRow } from './changes.ts';
import { COPIES_DUE, COPIES_WAIT, copiesDue, tendCopy } from './copies.ts';
import { keepFiles } from './facts.ts';
import { fileFacts } from './files.ts';
import { listFile } from './listed.ts';
import { withStore, type Store } from './session.ts';

/** The least time between two passes. */
export const ACTS_MS = 250;
const PER_PASS = 60;
const AT_ONCE = 8;
/** How often a thing is tried before it is given up. */
const TRIES = 6;

interface ChangeRow extends UndoRow {
  readonly org_id: string;
  readonly user_id: string;
  readonly stamp: string | null;
  readonly undo: string | null;
  readonly read_from_store: boolean;
  readonly tries: number;
}

const WAITS = "(undo = 'asked' or not read_from_store)";

/** Runs `each` over `all`, a few at a time. */
export async function fewAtOnce<T>(all: readonly T[], at: number, each: (x: T) => Promise<unknown>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(at, all.length) }, async () => {
      while (next < all.length) await each(all[next++]!);
    }),
  );
}

/** One pass over what waits; answers how many people it acted for. */
export async function fileActs(ctx: AppContext): Promise<number> {
  const { db } = ctx;
  const rows = await db.query<ChangeRow>(
    `update file_changes c set taken_until = now() + interval '2 minutes', tries = c.tries + 1
       from (select id from file_changes where ${WAITS} and (taken_until is null or taken_until < now()) order by undo nulls last, at limit $1 for update skip locked) d
      where c.id = d.id
      returning c.id, c.org_id, c.user_id, c.file_id, c.version_before, c.version_after, c.stamp, c.stands, c.undo, c.undo_from, c.read_from_store, c.tries`,
    [PER_PASS],
  );
  const copies = await db.query<{ org_id: string; user_id: string }>(`${COPIES_DUE} limit ${PER_PASS}`);
  const people = new Map<string, { orgId: string; userId: string; rows: ChangeRow[] }>();
  for (const r of [...rows, ...copies]) {
    const one = people.get(r.user_id) ?? { orgId: r.org_id, userId: r.user_id, rows: [] };
    if ('id' in r) one.rows.push(r);
    people.set(r.user_id, one);
  }
  await fewAtOnce([...people.values()], AT_ONCE, async (one) => {
    const p = await asPerson(db, one.orgId, one.userId);
    if (!p) return void (await Promise.all(one.rows.map((r) => giveUp(ctx, r, 'its person left'))));
    try {
      await withStore(ctx, p, async (store) => {
        // Undo first: a person waits on it.
        for (const r of [...one.rows].sort((a, b) => Number(b.undo === 'asked') - Number(a.undo === 'asked'))) await act(ctx, p, store, r).catch((err: unknown) => failed(ctx, r, err));
        for (const c of await copiesDue(ctx, p.userId)) await tendCopy(ctx, p, store, c.id).catch((err: unknown) => ctx.log.warn('files.copy.failed', { copyId: c.id, error: (err as Error).message }));
      });
    } catch (err) {
      await Promise.all(one.rows.map((r) => failed(ctx, r, err)));
    }
    await tellFiles(db, p.userId);
  });
  if (people.size) ctx.log.info('files.acts', { people: people.size, changes: rows.length });
  return people.size;
}

/** How long until something waits, in milliseconds; none when nothing does. */
export async function fileActsDue(ctx: AppContext): Promise<number | undefined> {
  const [r] = await ctx.db.query<{ wait: number | null }>(
    `select (extract(epoch from least((select min(coalesce(taken_until, now())) from file_changes where ${WAITS}), (${COPIES_WAIT})) - now()) * 1000)::float8 as wait`,
  );
  return r?.wait ?? undefined;
}

async function act(ctx: AppContext, p: Principal, store: Store, r: ChangeRow): Promise<void> {
  const { db } = ctx;
  if (r.undo === 'asked') {
    const u = await undoChange(ctx, p, store, r, (id) => fileFacts(ctx, p, store, id));
    if ('refused' in u) await giveUp(ctx, r, u.refused);
    else await db.query("update file_changes set undo = 'done', undo_at = now(), undo_why = null, read_from_store = true, taken_until = null where id = $1", [r.id]);
    return;
  }
  const file = await fileFacts(ctx, p, store, r.file_id);
  const versions = await versionsOf(store, file.id, 3);
  const newest = versions[0]?.id ?? null;
  await db.transaction(async (tx) => {
    if (r.stamp === null) {
      // Another tool saved it: which file it is, and the version before, the store says now.
      const before = versions[1]?.id ?? null;
      await tx.query(
        `update file_changes set file_id = $2, verb = $3, what = $4, version_before = $5, version_after = $6, stamp = $7, stands = $7, read_from_store = true, tries = 0, taken_until = null where id = $1`,
        [r.id, file.id, before ? 'changed' : 'made', before ? 'Saved as a new version' : 'Made new', before, newest, file.version],
      );
      if (isLinkId(r.file_id)) {
        await tx.query('delete from person_files where user_id = $1 and file_id = $2', [p.userId, r.file_id]);
        await tx.query('insert into file_links (org_id, user_id, written, file_id) values ($1, $2, $3, $4) on conflict (user_id, written) do update set file_id = excluded.file_id, read_at = now()', [p.orgId, p.userId, r.file_id, file.id]);
      }
    } else {
      const ours = file.version === r.stamp || stillTheirs(versions, r);
      await tx.query('update file_changes set version_after = $2, stands = coalesce($3, stands), read_from_store = true, tries = 0, taken_until = null where id = $1', [r.id, ours ? newest : null, ours ? file.version : null]);
    }
    await keepFiles(tx, p, [file]);
    await listFile(tx, p, file);
  });
}

/** An act that failed: tried again later when it may pass, else given up with its reason. */
async function failed(ctx: AppContext, r: ChangeRow, err: unknown): Promise<void> {
  const why = err instanceof HttpError ? err.message : 'the store did not answer';
  if (passes(err) && r.tries < TRIES) {
    await ctx.db.query('update file_changes set taken_until = now() + make_interval(secs => $2) where id = $1', [r.id, Math.min(300, 5 * 3 ** (r.tries - 1))]);
    ctx.log.info('files.act.again', { changeId: r.id, tries: r.tries, why });
    return;
  }
  ctx.log.warn('files.act.failed', { changeId: r.id, undo: r.undo, why });
  await giveUp(ctx, r, passes(err) ? 'OneDrive did not answer' : err instanceof HttpError && err.status === 404 ? 'the file is not where it was' : why);
}

async function giveUp(ctx: AppContext, r: ChangeRow, why: string): Promise<void> {
  if (r.undo === 'asked') return void (await ctx.db.query("update file_changes set undo = 'refused', undo_why = $2, undo_at = now(), read_from_store = true, taken_until = null where id = $1", [r.id, why]));
  // A change nobody can read from the store: one of another tool's is no change the person can see, the hub's own keeps its row.
  if (r.stamp !== null) return void (await ctx.db.query('update file_changes set read_from_store = true, taken_until = null where id = $1', [r.id]));
  await ctx.db.query('delete from file_changes where id = $1', [r.id]);
  await ctx.db.query('delete from person_files where user_id = $1 and file_id = $2', [r.user_id, r.file_id]);
}
