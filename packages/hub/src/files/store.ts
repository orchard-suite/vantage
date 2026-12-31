/**
 * What a person does with a file in their own store beside the chat
 * (VAN-5028 points 7 to 12): see its card and the versions its store
 * keeps, see the file itself, make a new one, and put a version from
 * before back. Each reaches the store as the person, through `withStore`.
 *
 * A preview link is a key to the file (point 10): it goes to the person's
 * browser in the answer to the one call that asks for it, fresh each
 * time, and is never logged, kept, or put in a conversation.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest, conflict } from '../http.ts';
import { answerOf } from '../live/gate.ts';
import { noteVisit } from '../web/recent.ts';
import { OWN_DRIVE, fileAddress, isLinkId, itemPath, requireFileId } from './address.ts';
import { noteChange, tellFiles, type Changed } from './changes.ts';
import { fileOf, keepFiles, type DriveItem } from './facts.ts';
import { OFFICE_TYPES, officeKind, type FileRow, type FileVersion, type OfficeKind } from './file-model.ts';
import { fileFacts } from './files.ts';
import { foldersNamed } from './listed.ts';
import { servedBy } from './preview.ts';
import { PAGE_LIMIT_MS, asked, refused, withStore, type Asking, type Coming, type Store } from './session.ts';

/** Forgets a file the store says is not there for this person: a list never names what they may not open. */
async function forgetGone(ctx: AppContext, p: Principal, id: string, err: unknown): Promise<never> {
  if (err instanceof HttpError && err.status === 404) {
    await ctx.db.query('delete from person_files where user_id = $1 and file_id = $2', [p.userId, id]);
    await tellFiles(ctx.db, p.userId);
  }
  throw err;
}

async function cardAt(ctx: AppContext, p: Principal, store: Store, id: string): Promise<{ readonly file: FileRow; readonly versions: readonly FileVersion[] }> {
  const [file, v] = await Promise.all([fileFacts(ctx, p, store, id), asked<{ value?: { id?: string; lastModifiedDateTime?: string }[] }>(store, { path: `${itemPath(id)}/versions`, query: { $top: '10' } })]);
  return { file, versions: (v.value ?? []).flatMap((x) => (x.id ? [{ id: x.id, ...(x.lastModifiedDateTime ? { modified: x.lastModifiedDateTime } : {}) }] : [])) };
}

/** A file's card: its name, the version it holds, and the versions its store keeps. */
export async function fileCard(ctx: AppContext, p: Principal, id: string): Promise<{ readonly file: FileRow; readonly versions: readonly FileVersion[] }> {
  requireFileId(id);
  return withStore(ctx, p, (store) => cardAt(ctx, p, store, id), { limitMs: PAGE_LIMIT_MS });
}

/** How the browser shows a file: the store's preview when it gives one, a PDF copy the hub serves, and where it opens in its app. */
export interface FileView {
  readonly file: FileRow;
  /** The store's preview, a key to the file for this browser alone; never kept or logged. */
  readonly preview?: string;
  /** The hub's PDF copy of it. */
  readonly pdf: string;
}

/** A file's facts and its preview, asked for side by side. */
async function seenAt(ctx: AppContext, p: Principal, store: Store, id: string): Promise<FileView> {
  const previewOf = async (at: string): Promise<string | undefined> => {
    const said = await store.call('preview', { method: 'POST', path: `${itemPath(at)}/preview`, body: {} });
    return said.state === 'succeeded' ? (JSON.parse(answerOf(said.text).body || '{}') as { getUrl?: string }).getUrl : undefined;
  };
  const facts = fileFacts(ctx, p, store, id).catch((err: unknown) => forgetGone(ctx, p, id, err));
  // A file named by its link is found first; any other is asked for both at once.
  const [file, url] = await Promise.all([facts, isLinkId(id) ? facts.then((f) => previewOf(f.id)) : previewOf(id)]);
  // A preview is shown only from the store itself, which is all the page's policy lets it frame.
  const preview = url && servedBy(ctx.config.SPROUT_FILES_PREVIEWS, url) ? url : undefined;
  if (url && !preview) ctx.log.warn('files.preview.elsewhere', { host: new URL(url).host });
  return { file, ...(preview ? { preview } : {}), pdf: `/api/v1/files/${encodeURIComponent(file.id)}/pdf` };
}

const asking = (signal?: AbortSignal): Asking => ({ limitMs: PAGE_LIMIT_MS, ...(signal ? { signal } : {}) });

/** What the browser shows of a file on its own page; opening it puts it on the person's lists. */
export async function fileView(ctx: AppContext, p: Principal, id: string, signal?: AbortSignal): Promise<FileView> {
  requireFileId(id);
  return withStore(
    ctx,
    p,
    async (store) => {
      const shown = await seenAt(ctx, p, store, id);
      await keepFiles(ctx.db, p, [shown.file], true);
      await noteVisit(ctx, p.orgId, p.userId, 'file', shown.file.id);
      return shown;
    },
    asking(signal),
  );
}

/** A file behind a link in a page's words, as its reader may see it: `closed` when their store shows them none, with no word of why or of its name. */
export type FileGlance = FileView | { readonly closed: true };

/** What a rest on a link shows of its file. A glance is no visit: it puts the file on no list. */
export async function fileGlance(ctx: AppContext, p: Principal, id: string, signal?: AbortSignal): Promise<FileGlance> {
  requireFileId(id);
  return withStore(ctx, p, (store) => seenAt(ctx, p, store, id), asking(signal)).catch((err: unknown) => {
    if (err instanceof HttpError && err.status === 404) return { closed: true as const };
    throw err;
  });
}

/** A PDF copy of a file, as its store converts it; a file that is a PDF, as it is. */
export async function filePdf(ctx: AppContext, p: Principal, id: string, signal?: AbortSignal): Promise<Coming> {
  requireFileId(id);
  return withStore(ctx, p, (store) => store.take(`${itemPath(id)}/content`, { query: { format: 'pdf' } }), signal ? { signal } : {});
}

export const PDF = 'application/pdf';
export type NewKind = OfficeKind | 'pdf';
export interface NewName {
  readonly name: string;
  readonly kind: NewKind;
  /** The folder of the person's store it goes in, by name; none for the top. */
  readonly folder?: string;
}

/** A name a new file can take in the store, with its folder before it when one is named: no marks the store refuses, and its kind's end. */
export function newName(name: string): NewName {
  const [n = '', folder, ...deeper] = name.split('/').map((s) => s.trim()).reverse();
  const kind = officeKind(n) ?? (/\.pdf$/i.test(n) ? 'pdf' : undefined);
  if (!kind) throw badRequest(`${n || 'that'} names no office file: end it with .docx, .xlsx, .pptx, or .pdf`);
  if (deeper.length) throw badRequest(`name one folder at most, such as Reviews/${n}`);
  for (const part of folder === undefined ? [n] : [n, folder]) if (!part || part.length > 200 || /[\\:*?"<>|#%]/.test(part) || part.startsWith('.')) throw badRequest(`${part || 'that'} cannot be a file's name: leave out / \\ : * ? " < > | # %`);
  return { name: n, kind, ...(folder !== undefined ? { folder } : {}) };
}

const NO_SHARE = "your file tools hold no share tool, so it has no link others can open yet: an admin adds share to the files template in Sprout's tools";

export const typeOf = (kind: NewKind): string => (kind === 'pdf' ? PDF : OFFICE_TYPES[kind].type);

/** How a new file is made: shared with the person's organization when it is made to share, and what it was made from. */
export interface Making {
  readonly share?: boolean;
  readonly what?: string;
  readonly from?: Changed['from'];
}

/**
 * Saves new bytes as a new file in the person's store, at the top or in
 * the folder its name says; a name already there is refused, never
 * written over. A file made to share (a deck made into PowerPoint) comes
 * back with a link anyone in the person's organization opens, where the
 * template can share; any other stays the person's own.
 */
export async function makeFile(ctx: AppContext, p: Principal, name: string, bytes: Uint8Array | ReadableStream<Uint8Array>, how: Making = {}): Promise<FileRow> {
  const n = newName(name);
  const folder = n.folder === undefined ? undefined : await folderNamed(ctx, p, n.folder);
  return withStore(ctx, p, async (store) => {
    const made = await makeAt(store, n.name, typeOf(n.kind), bytes, folder);
    await noteChange(ctx, p, { file: made, verb: 'made', what: how.what ?? 'Made new', ...(how.from ? { from: how.from } : {}) });
    if (!how.share) return made;
    if (!store.has('share')) return { ...made, unshared: NO_SHARE };
    // The file is saved by now, so a share the store refuses leaves it made, and says so.
    return shareAt(store, made.id).then(
      (url) => ({ ...made, share: url }),
      (err: unknown) => ({ ...made, unshared: `it is saved, but the store did not share it (${err instanceof Error ? err.message : String(err)}); share it from its app` }),
    );
  });
}

/** One folder of the person's own store by its name, from their name list; a name none or two of them hold is refused. */
async function folderNamed(ctx: AppContext, p: Principal, name: string): Promise<{ readonly id: string; readonly name: string }> {
  const [one, two] = await foldersNamed(ctx.db, p.userId, name);
  if (!one) throw badRequest(`no folder named ${name} is in your OneDrive, as the hub knows it: make the file at the top, files/new/<name>, or name another folder`);
  if (two) throw badRequest(`more than one folder in your OneDrive is named ${name}: make the file at the top, files/new/<name>, and move it`);
  return one;
}

/** A view link to a file for anyone in the person's organization, as the store makes one. */
export async function shareAt(store: Pick<Store, 'call'>, id: string): Promise<string> {
  const said = await asked<{ link?: { webUrl?: string } }>(store, { method: 'POST', path: `${itemPath(id)}/createLink`, body: { type: 'view', scope: 'organization' } }, 'share');
  const url = said.link?.webUrl;
  if (!url || !/^https:\/\//.test(url)) throw new HttpError(502, 'the store shared the file but named no link');
  return url;
}

async function makeAt(store: Store, name: string, type: string, bytes: Uint8Array | ReadableStream<Uint8Array>, folder?: { readonly id: string; readonly name: string }): Promise<FileRow> {
  const said = await store.send(`${OWN_DRIVE}/items/${folder?.id ?? 'root'}:/${encodeURIComponent(name)}:/content`, type, bytes);
  if (said.state !== 'succeeded') {
    if (answerOf(said.text).status === 412) throw conflict(`a file named ${name} is already in your store: pick another name, or change that one`);
    throw refused(said);
  }
  const made = fileOf(JSON.parse(answerOf(said.text).body || '{}') as DriveItem, undefined, undefined, true);
  if (!made) throw new HttpError(502, `the store saved ${name} but did not say where`);
  return folder ? { ...made, folder: folder.name } : made;
}

/** Puts a version from before back as the newest, only while the file still holds the version the change saved. */
export async function restoreFile(ctx: AppContext, p: Principal, id: string, version: string, expected: string): Promise<FileRow> {
  requireFileId(id);
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(version)) throw badRequest('version names one of the versions the file card lists');
  return withStore(ctx, p, async (store) => {
    const now = await cardAt(ctx, p, store, id);
    if (now.file.version !== expected) throw conflict(`${now.file.name} changed since; its version before is still in its history, in its app`);
    if (!now.versions.some((v) => v.id === version)) throw badRequest(`${fileAddress(id)} keeps no version ${version}`);
    const said = await store.call('restore', { method: 'POST', path: `${itemPath(id)}/versions/${version}/restoreVersion` });
    if (said.state !== 'succeeded') throw refused(said);
    const file = await fileFacts(ctx, p, store, id);
    await noteChange(ctx, p, { file, verb: 'changed', what: 'A version from before put back', ...(now.versions[0] ? { before: now.versions[0].id } : {}) });
    return file;
  });
}
