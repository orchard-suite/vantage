/**
 * What the files tab, a file's page, and the chat's cards show of a
 * person's files (VAN-5028 point 12), from the hub's own rows alone, so
 * none of them waits for the store. Only the person themselves sees it:
 * someone viewing as them sees none of their files.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { signInLink } from '../live/gate.ts';
import { fileAddress, isLinkId, requireFileId } from './address.ts';
import { changesOf } from './changes.ts';
import type { FileChange, FileHere, FileRow, FilesHome } from './file-model.ts';
import { KEPT, keptFile, type KeptRow } from './kept.ts';
import { listPage, listState } from './listed.ts';
import { namedInWork, workNaming } from './mentions.ts';

/** How many rows each short group of the tab shows. */
const ROWS = 5;
const NAMED_IN = 12;

export async function filesHome(ctx: AppContext, p: Principal): Promise<FilesHome> {
  if (p.viewAs) return { changed: [], named: [], opened: [], all: { files: [] }, list: { state: 'whole' }, hidden: true };
  const db = ctx.dbRead;
  const [changed, named, opened, all, list] = await Promise.all([
    changesOf(db, p.userId, { newest: ROWS }),
    namedInWork(ctx, p, ROWS),
    db.query<KeptRow>(`select ${KEPT} from person_files f where f.user_id = $1 and f.opened_at is not null order by f.opened_at desc limit $2`, [p.userId, ROWS]),
    listPage(db, p.userId),
    listState(db, p.userId),
  ]);
  const signIn = list.gap === 'sign-in' ? await signInFor(ctx, p) : undefined;
  return { changed, named, opened: opened.map(keptFile), all, list: { ...list, ...(signIn ? { signIn } : {}) } };
}

/** Where the person signs in for their file tools. */
async function signInFor(ctx: AppContext, p: Principal): Promise<string | undefined> {
  const [u] = await ctx.dbRead.query<{ email: string | null }>('select lower(email) as email from users where id = $1', [p.userId]);
  return u?.email ? signInLink(ctx, u.email) : undefined;
}

/** The file an id is to this person: its own, or the one a link opens for them. */
async function ownId(ctx: AppContext, userId: string, id: string): Promise<string> {
  if (!isLinkId(id)) return id;
  return (await ctx.dbRead.query<{ file_id: string }>('select file_id from file_links where user_id = $1 and written = $2 and file_id is not null', [userId, id]))[0]?.file_id ?? id;
}

/** The facts the hub keeps of files, by the id each was asked by: one it met here, or one on the name list. */
async function known(ctx: AppContext, userId: string, ids: readonly string[]): Promise<Map<string, FileRow>> {
  const rows = await ctx.dbRead.query<KeptRow>(
    `select ${KEPT} from person_files f where f.user_id = $1 and f.file_id = any($2::text[])
     union all
     select d.item_id, d.name, 'onedrive', 'Your OneDrive', coalesce(o.name, ''), d.open_url, d.size::float8, null, d.modified_at
       from drive_files d left join drive_files o on o.user_id = d.user_id and o.item_id = d.parent_id and o.parent_id is not null
      where d.user_id = $1 and d.item_id = any($2::text[]) and not d.is_folder and not exists (select 1 from person_files f where f.user_id = $1 and f.file_id = d.item_id)`,
    [userId, [...ids]],
  );
  return new Map(rows.map((r) => [r.file_id, keptFile(r)]));
}

/** One file's page before its store has said a word: what the hub knows of it, Sprout's changes to it, and the work that names it. */
export async function fileHere(ctx: AppContext, p: Principal, asked: string): Promise<FileHere & { readonly id: string }> {
  requireFileId(asked);
  if (p.viewAs) return { id: asked, changes: [], namedIn: [] };
  const id = await ownId(ctx, p.userId, asked);
  const file = (await known(ctx, p.userId, [id])).get(id);
  const [changes, namedIn] = await Promise.all([changesOf(ctx.dbRead, p.userId, { files: [id] }), workNaming(ctx, p, id, file?.open, NAMED_IN)]);
  return { id, ...(file ? { file } : {}), changes, namedIn };
}

/** What a chat's file cards show, for all of them at once: each file and its changes, by the address its card names. */
export interface FileCard {
  readonly address: string;
  readonly file?: FileRow;
  readonly changes: readonly FileChange[];
}

export async function fileCards(ctx: AppContext, p: Principal, asked: readonly string[]): Promise<FileCard[]> {
  asked.forEach(requireFileId);
  if (p.viewAs || !asked.length) return [];
  const links = asked.filter(isLinkId);
  const named = new Map(links.length ? (await ctx.dbRead.query<{ written: string; file_id: string }>('select written, file_id from file_links where user_id = $1 and written = any($2::text[]) and file_id is not null', [p.userId, links])).map((r) => [r.written, r.file_id]) : []);
  const ids = [...new Set(asked.map((a) => named.get(a) ?? a))];
  const [files, changes] = await Promise.all([known(ctx, p.userId, ids), changesOf(ctx.dbRead, p.userId, { files: ids })]);
  return asked.map((a) => {
    const id = named.get(a) ?? a;
    const file = files.get(id);
    return { address: fileAddress(a), ...(file ? { file } : {}), changes: changes.filter((c) => c.file.id === id) };
  });
}
