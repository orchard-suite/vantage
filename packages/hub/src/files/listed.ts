/**
 * A person's name list (VAN-5028 point 12): the names in their own store,
 * kept by the store's change feed, so the files tab and a search answer
 * from the hub's own rows. The feed says what changed since its marker;
 * the worker asks it, as the person. The first reading walks everything a
 * page at a time, and a marker the store no longer takes starts the walk
 * again while the old list stays up. Never a file's text.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import { HttpError } from '../http.ts';
import { OWN_DRIVE, isLinkId, partsOfId } from './address.ts';
import { KEPT, keptFile, type KeptRow } from './kept.ts';
import type { DriveItem } from './facts.ts';
import type { FilePage, FileRow, ListState } from './file-model.ts';
import { bytesOf, type Store } from './session.ts';

/** A person who looks at their files has the list read again once it is this old. */
export const LOOK_FRESH_MS = 60_000;
/** Rows on one page of the list. */
export const PAGE = 50;
/** How many rows one ask of the feed answers at most. */
const FEED_PAGE = '500';
const FEED_BYTES = 32 << 20;
const FEED = { $select: 'id,name,eTag,webUrl,size,lastModifiedDateTime,folder,deleted,root,parentReference', $top: FEED_PAGE };

/** Marks that the person looks at their files now, and wakes the worker when their list is due. */
export async function lookAt(ctx: AppContext, p: Principal): Promise<void> {
  if (p.viewAs) return;
  const r = await ctx.db.query<{ due: boolean }>(
    `insert into drive_marks (user_id, org_id) values ($1, $2)
       on conflict (user_id) do update set looked_at = now()
       returning read_at < now() - make_interval(secs => $3) as due`,
    [p.userId, p.orgId, LOOK_FRESH_MS / 1000],
  );
  if (r[0]?.due) ctx.db.tell(WORK_CHANNEL, 'drive');
}

/** How a person's list stands. */
export async function listState(db: Db, userId: string): Promise<ListState> {
  const m = await maybe<{ listed_at: Date | null; gap: ListState['gap'] | null }>(db, 'select listed_at, gap from drive_marks where user_id = $1', [userId]);
  return { state: m?.listed_at ? 'whole' : 'adding', ...(m?.gap ? { gap: m.gap } : {}) };
}

/** Puts a file just made or changed on its person's list, ahead of the feed. */
export async function listFile(db: Db, p: Principal, f: FileRow): Promise<void> {
  if (isLinkId(f.id) || partsOfId(f.id).drive !== undefined) return;
  await db.query(
    `insert into drive_files (user_id, item_id, name, size, modified_at, open_url, walk) values ($1, $2, $3, $4, $5, $6, coalesce((select walk from drive_marks where user_id = $1), 1))
       on conflict (user_id, item_id) do update set name = excluded.name, size = excluded.size, modified_at = excluded.modified_at, open_url = coalesce(excluded.open_url, drive_files.open_url), walk = greatest(excluded.walk, drive_files.walk)`,
    [p.userId, f.id, f.name, f.size ?? null, f.modified ?? new Date().toISOString(), f.open ?? null],
  );
}

/** The file in the person's own store that a link just saved to opens, by the feed's own words for it. */
export const listedAt = async (db: Db, userId: string, link: string): Promise<string | undefined> =>
  (await maybe<{ item_id: string }>(db, "select item_id from drive_files where user_id = $1 and not is_folder and modified_at > now() - interval '1 day' and open_url = $2 order by modified_at desc limit 1", [userId, link]))?.item_id;

/** A row of the list as a file, its folder by the row that holds it; the top of the store has none. */
const LISTED = `d.item_id as file_id, d.name, 'onedrive' as home, 'Your OneDrive' as place, coalesce(o.name, '') as folder, d.open_url, d.size::float8 as size, f.version, d.modified_at`;
const HELD_BY = `left join drive_files o on o.user_id = d.user_id and o.item_id = d.parent_id and o.parent_id is not null
         left join person_files f on f.user_id = d.user_id and f.file_id = d.item_id`;

/** One page of everything in the person's own store, newest first; `after` is where the page before it ended. */
export async function listPage(db: Db, userId: string, after?: string): Promise<FilePage> {
  const m = after === undefined ? undefined : /^(\d{1,16})~([A-Za-z0-9!._-]{1,200})$/.exec(after);
  if (after !== undefined && !m) throw new HttpError(400, 'after is the next a page before it answered');
  const rows = await db.query<KeptRow>(
    `select ${LISTED} from (
       select * from drive_files where user_id = $1 and not is_folder and modified_at is not null
          ${m ? "and (modified_at, item_id) < (to_timestamp($3::float8 / 1000), $4)" : ''}
        order by modified_at desc, item_id desc limit $2) d
         ${HELD_BY}
      order by d.modified_at desc, d.item_id desc`,
    [userId, PAGE + 1, ...(m ? [Number(m[1]), m[2]] : [])],
  );
  const files = rows.slice(0, PAGE).map(keptFile);
  const last = files.at(-1);
  return { files, ...(rows.length > PAGE && last?.modified ? { next: `${new Date(last.modified).getTime()}~${last.id}` } : {}) };
}

/** The words of a search as patterns a name must hold, each one. */
const patterns = (q: string): string[] => q.trim().split(/\s+/).filter(Boolean).slice(0, 12).map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);

/** How many files the hub answers a search with by itself. */
export const KNOWN = 25;

/** The files the hub knows of the person's whose name holds every word of `q`, newest first: their own store's list, and each file they met here. */
export async function knownFiles(db: Db, userId: string, q: string, limit = KNOWN): Promise<FileRow[]> {
  const words = patterns(q);
  if (!words.length) return [];
  const rows = await db.query<KeptRow>(
    `select ${KEPT} from (
       (select ${LISTED} from (
          select * from drive_files where user_id = $1 and not is_folder and name ilike all($2::text[]) order by modified_at desc nulls last limit $3) d
            ${HELD_BY})
       union all
       (select ${KEPT} from person_files f
          where f.user_id = $1 and f.name ilike all($2::text[]) and not exists (select 1 from drive_files d where d.user_id = f.user_id and d.item_id = f.file_id)
          order by f.modified_at desc nulls last limit $3)) f
      order by f.modified_at desc nulls last limit $3`,
    [userId, words, limit],
  );
  return rows.map(keptFile);
}

/** The folders of the person's own store with a name, whatever its case. */
export async function foldersNamed(db: Db, userId: string, name: string): Promise<{ readonly id: string; readonly name: string }[]> {
  return db.query('select item_id as id, name from drive_files where user_id = $1 and is_folder and parent_id is not null and lower(name) = lower($2) limit 2', [userId, name]);
}

interface Mark {
  readonly drive_id: string | null;
  readonly next: string | null;
  readonly walk: number;
  readonly listed_at: Date | null;
}

/** What one reading of the feed found: whether anything moved, the files that are gone, and whether it stopped before the feed's end. */
export interface Read {
  readonly moved: boolean;
  readonly gone: readonly string[];
  readonly more: boolean;
}

/** The most pages of the feed one reading takes, so a large first reading gives way to other people's. */
const FEED_PAGES = 20;

interface FeedPage {
  readonly value?: DriveItem[];
  readonly '@odata.nextLink'?: string;
  readonly '@odata.deltaLink'?: string;
}

/** The query of the feed's own link to what comes next, its marker with it, however the store writes that. */
export function nextQuery(link: string): Record<string, string> {
  const u = new URL(link);
  const query = Object.fromEntries(u.searchParams);
  const inPath = /\/(?:delta|microsoft\.graph\.delta)\(token='([^']*)'\)$/.exec(decodeURIComponent(u.pathname))?.[1];
  return { ...FEED, ...query, ...(inPath ? { token: inPath } : {}) };
}

/** Whether the store no longer takes the marker it gave: the walk starts over. */
const expired = (err: unknown): boolean => err instanceof HttpError && /^the store answered 410\b/.test(err.message);

/**
 * Reads the feed on from where the person's list stands, each page kept as
 * it comes, so a worker that stops goes on from the last, and one that holds
 * the reading holds it for as long as pages come. `told` is called after
 * each page of a first reading, so an open page fills as the list does.
 */
export async function readFeed(ctx: AppContext, p: Principal, store: Store, told: () => Promise<void>): Promise<Read> {
  const { db } = ctx;
  let mark = (await maybe<Mark>(db, 'select drive_id, next, walk, listed_at from drive_marks where user_id = $1', [p.userId]))!;
  let moved = false;
  const gone: string[] = [];
  let restarted = false;
  for (let n = 1; ; n++) {
    let page: FeedPage;
    try {
      const came = await store.take(`${OWN_DRIVE}/root/delta`, { query: mark.next ? nextQuery(mark.next) : FEED });
      page = JSON.parse(new TextDecoder().decode(await bytesOf(came.body, FEED_BYTES))) as FeedPage;
    } catch (err) {
      if (!expired(err) || restarted) throw err;
      restarted = true;
      mark = { ...mark, next: null, walk: mark.walk + 1 };
      await db.query('update drive_marks set next = null, walk = $2 where user_id = $1', [p.userId, mark.walk]);
      continue;
    }
    // The feed may name one item more than once: its last word stands.
    const last = new Map((page.value ?? []).flatMap((d) => (d.id ? [[d.id, d] as const] : [])));
    const drive = [...last.values()].find((d) => d.parentReference?.driveId)?.parentReference?.driveId;
    const here = [...last.values()].filter((d) => !d.deleted && (d.name || d.root));
    const out = [...last.values()].filter((d) => d.deleted).map((d) => d.id!);
    const done = page['@odata.deltaLink'];
    const next = done ?? page['@odata.nextLink'];
    if (!next) throw new HttpError(502, 'the store named no way to go on with the change feed');
    await db.transaction(async (tx) => {
      if (here.length) {
        await tx.query(
          `insert into drive_files (user_id, item_id, name, is_folder, parent_id, size, modified_at, open_url, walk)
             select $1, d.id, d.name, d.folder, d.parent, d.size, d.modified, d.open, $3
               from jsonb_to_recordset($2::jsonb) as d(id text, name text, folder boolean, parent text, size bigint, modified timestamptz, open text)
             on conflict (user_id, item_id) do update set name = excluded.name, is_folder = excluded.is_folder, parent_id = excluded.parent_id, size = excluded.size, modified_at = excluded.modified_at, open_url = coalesce(excluded.open_url, drive_files.open_url), walk = excluded.walk`,
          [p.userId, JSON.stringify(here.map((d) => ({ id: d.id, name: d.name ?? '', folder: Boolean(d.folder ?? d.root), parent: d.root ? null : (d.parentReference?.id ?? null), size: d.size ?? null, modified: d.lastModifiedDateTime ?? null, open: d.webUrl ?? null }))), mark.walk],
        );
        // The files the person met here take the same news: a rename, a move, a new version.
        await tx.query(
          `update person_files f set name = d.name, folder = coalesce((select o.name from drive_files o where o.user_id = $1 and o.item_id = d.parent and o.parent_id is not null), ''), size = d.size, version = coalesce(d.version, f.version), modified_at = d.modified, open_url = coalesce(d.open, f.open_url), read_at = now()
             from jsonb_to_recordset($2::jsonb) as d(id text, name text, parent text, size bigint, modified timestamptz, version text, open text)
            where f.user_id = $1 and f.file_id = d.id`,
          [p.userId, JSON.stringify(here.filter((d) => !d.folder && !d.root).map((d) => ({ id: d.id, name: d.name, parent: d.parentReference?.id, size: d.size ?? null, modified: d.lastModifiedDateTime ?? null, version: d.eTag, open: d.webUrl })))],
        );
      }
      if (out.length) gone.push(...(await drop(tx, p.userId, out)));
      if (done && !mark.listed_at) await tx.query('update drive_marks set listed_at = now() where user_id = $1', [p.userId]);
      if (done) {
        // What a walk from the start did not see is there no more.
        const old = await tx.query<{ item_id: string }>('select item_id from drive_files where user_id = $1 and walk < $2', [p.userId, mark.walk]);
        if (old.length) gone.push(...(await drop(tx, p.userId, old.map((r) => r.item_id))));
      }
      if (drive && drive !== mark.drive_id) await learnDrive(tx, p, drive);
      await tx.query("update drive_marks set next = $2, taken_until = now() + interval '5 minutes' where user_id = $1", [p.userId, next]);
    });
    moved ||= here.length > 0 || out.length > 0;
    const first = !mark.listed_at;
    mark = { ...mark, next, drive_id: drive ?? mark.drive_id };
    if (done || n >= FEED_PAGES) return { moved, gone, more: !done };
    if (first) await told();
  }
}

/** Takes files off a person's lists; answers the ones they had met here. */
async function drop(tx: Db, userId: string, ids: readonly string[]): Promise<string[]> {
  await tx.query('delete from drive_files where user_id = $1 and item_id = any($2::text[])', [userId, [...ids]]);
  return (await tx.query<{ file_id: string }>('delete from person_files where user_id = $1 and file_id = any($2::text[]) returning file_id', [userId, [...ids]])).map((r) => r.file_id);
}

/**
 * Keeps which drive is the person's own, once the feed says it. A file of
 * theirs met before that, through a search or a link, was kept under its
 * drive; it takes the short form now, so one file is never two.
 */
async function learnDrive(tx: Db, p: Principal, drive: string): Promise<void> {
  await tx.query('update drive_marks set drive_id = $2 where user_id = $1', [p.userId, drive]);
  const prefix = `${drive}~`;
  await tx.query(
    `insert into person_files (org_id, user_id, file_id, name, home, place, folder, open_url, size, version, modified_at, opened_at, read_at)
       select org_id, user_id, substr(file_id, $3), name, 'onedrive', 'Your OneDrive', folder, open_url, size, version, modified_at, opened_at, read_at from person_files where user_id = $1 and starts_with(file_id, $2)
     on conflict (user_id, file_id) do update set opened_at = greatest(person_files.opened_at, excluded.opened_at)`,
    [p.userId, prefix, prefix.length + 1],
  );
  await tx.query('delete from person_files where user_id = $1 and starts_with(file_id, $2)', [p.userId, prefix]);
  for (const table of ['file_changes', 'file_links', 'file_copies']) await tx.query(`update ${table} set file_id = substr(file_id, $3) where user_id = $1 and starts_with(file_id, $2)`, [p.userId, prefix, prefix.length + 1]);
  await tx.query(
    `delete from recent_visits v where v.user_id = $1 and v.thing = 'file' and starts_with(v.thing_id, $2) and exists (select 1 from recent_visits o where o.user_id = $1 and o.thing = 'file' and o.thing_id = substr(v.thing_id, $3))`,
    [p.userId, prefix, prefix.length + 1],
  );
  await tx.query(`update recent_visits set thing_id = substr(thing_id, $3) where user_id = $1 and thing = 'file' and starts_with(thing_id, $2)`, [p.userId, prefix, prefix.length + 1]);
}

/** Forgets a person's name list: their tools may no longer read it. */
export async function dropList(db: Db, userId: string): Promise<void> {
  await db.query('delete from drive_files where user_id = $1', [userId]);
  await db.query('update drive_marks set next = null, listed_at = null, walk = walk + 1 where user_id = $1 and (next is not null or listed_at is not null)', [userId]);
}

/** Forgets every name the hub holds of an organization's files: their file tools were switched off. */
export async function dropFiles(db: Db, orgId: string): Promise<void> {
  await db.query('delete from drive_files d using drive_marks m where m.user_id = d.user_id and m.org_id = $1', [orgId]);
  for (const table of ['drive_marks', 'person_files', 'file_links', 'drive_sites']) await db.query(`delete from ${table} where org_id = $1`, [orgId]);
}
