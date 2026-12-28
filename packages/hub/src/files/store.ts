/**
 * What a person does with a file in their own store beside the chat
 * (VAN-5028 points 7 to 12): find one by name, see its card and the
 * versions its store keeps, see the file itself, make a new one, and put
 * a version from before back. Each reaches the store as the person,
 * through `withStore`.
 *
 * A preview link is a key to the file (point 10): it goes to the person's
 * browser in the answer to the one call that asks for it, fresh each
 * time, and is never logged, kept, or put in a conversation.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest, conflict } from '../http.ts';
import { fileAddress, fileLink, refused, requireFileId, withStore, type Call } from './files.ts';
import { noteMade } from '../sprout/made.ts';
import { answerOf } from '../live/gate.ts';

const DRIVE = '/v1.0/me/drive';
const OFFICE = 'application/vnd.openxmlformats-officedocument';
/** The office files Sprout works on, by their name's end. */
export const OFFICE_TYPES = {
  word: { ext: 'docx', type: `${OFFICE}.wordprocessingml.document` },
  excel: { ext: 'xlsx', type: `${OFFICE}.spreadsheetml.sheet` },
  powerpoint: { ext: 'pptx', type: `${OFFICE}.presentationml.presentation` },
} as const;
export type OfficeKind = keyof typeof OFFICE_TYPES;

export const officeKind = (name: string): OfficeKind | undefined => (Object.keys(OFFICE_TYPES) as OfficeKind[]).find((k) => name.toLowerCase().endsWith(`.${OFFICE_TYPES[k].ext}`));

/** A file as the person sees it in a list or on its card. */
export interface FileRow {
  readonly id: string;
  readonly address: string;
  readonly name: string;
  readonly kind?: OfficeKind;
  /** The version stamp it holds now. */
  readonly version: string;
  readonly modified?: string;
  readonly size?: number;
  /** Where the file opens in its own app. */
  readonly open?: string;
  /** A link anyone in the person's organization opens it with, on a deck made to share (VAN-3187 point 2). */
  readonly share?: string;
  /** Why a file made to share has no such link: the fix, in words its reader acts on. */
  readonly unshared?: string;
}

/** One version the store keeps, newest first. */
export interface FileVersion {
  readonly id: string;
  readonly modified?: string;
}

interface DriveItem {
  readonly id?: string;
  readonly name?: string;
  readonly eTag?: string;
  readonly webUrl?: string;
  readonly size?: number;
  readonly lastModifiedDateTime?: string;
  readonly folder?: unknown;
}

const SELECT = 'id,name,eTag,webUrl,size,lastModifiedDateTime,folder';

function rowOf(d: DriveItem): FileRow | undefined {
  if (!d.id || !d.name || d.folder) return undefined;
  const kind = officeKind(d.name);
  return { id: d.id, address: fileAddress(d.id), name: d.name, ...(kind ? { kind } : {}), version: d.eTag ?? '', ...(d.lastModifiedDateTime ? { modified: d.lastModifiedDateTime } : {}), ...(d.size !== undefined ? { size: d.size } : {}), ...(d.webUrl ? { open: d.webUrl } : {}) };
}

async function json<T>(call: Call, inputs: Record<string, unknown>, tool: Parameters<Call>[0] = 'read'): Promise<T> {
  const said = await call(tool, inputs);
  if (said.state !== 'succeeded') throw refused(said);
  const body = answerOf(said.text).body.trim();
  return (body ? JSON.parse(body) : {}) as T;
}

/** Files whose name or words hold `q`, as the store's own search finds them, office files first. */
export async function findFiles(ctx: AppContext, p: Principal, q: string): Promise<FileRow[]> {
  const words = q.trim();
  if (!words) throw badRequest('say what to look for: a word of the file name or its text');
  if (words.length > 200) throw badRequest('look for 200 characters or fewer');
  const found = await withStore(ctx, p, (call) => json<{ value?: DriveItem[] }>(call, { path: `${DRIVE}/root/search(q='${words.replace(/'/g, "''")}')`, query: { $select: SELECT, $top: '25' } }));
  const rows = (found.value ?? []).flatMap((d) => rowOf(d) ?? []);
  return [...rows.filter((r) => r.kind), ...rows.filter((r) => !r.kind)];
}

async function cardAt(call: Call, id: string): Promise<{ readonly file: FileRow; readonly versions: readonly FileVersion[] }> {
  const item = rowOf(await json<DriveItem>(call, { path: `${DRIVE}/items/${id}`, query: { $select: SELECT } }));
  if (!item) throw badRequest(`${fileAddress(id)} is a folder, not a file`);
  const v = await json<{ value?: { id?: string; lastModifiedDateTime?: string }[] }>(call, { path: `${DRIVE}/items/${id}/versions`, query: { $top: '10' } });
  return { file: item, versions: (v.value ?? []).flatMap((x) => (x.id ? [{ id: x.id, ...(x.lastModifiedDateTime ? { modified: x.lastModifiedDateTime } : {}) }] : [])) };
}

/** A file's card: its name, the version it holds, and the versions its store keeps. */
export async function fileCard(ctx: AppContext, p: Principal, id: string): Promise<{ readonly file: FileRow; readonly versions: readonly FileVersion[] }> {
  requireFileId(id);
  return withStore(ctx, p, (call) => cardAt(call, id));
}

/** How the browser shows a file: the store's preview when it gives one, a PDF copy the hub serves, and where it opens in its app. */
export interface FileView {
  readonly file: FileRow;
  /** The store's preview, a key to the file for this browser alone; never kept or logged. */
  readonly preview?: string;
  /** The hub's PDF copy of it. */
  readonly pdf: string;
}

/** Whether a link is served by one of `origins`, read as a content security policy reads them: `*.` is every host under it. */
export function servedBy(origins: readonly string[], link: string): boolean {
  const u = URL.parse(link);
  return u !== null && origins.some((o) => (o.startsWith('https://*.') ? u.protocol === 'https:' && u.host.endsWith(o.slice('https://*'.length).toLowerCase()) : u.origin === o.toLowerCase()));
}

export async function fileView(ctx: AppContext, p: Principal, id: string): Promise<FileView> {
  requireFileId(id);
  return withStore(ctx, p, async (call) => {
    const item = rowOf(await json<DriveItem>(call, { path: `${DRIVE}/items/${id}`, query: { $select: SELECT } }));
    if (!item) throw badRequest(`${fileAddress(id)} is a folder, not a file`);
    const said = await call('preview', { method: 'POST', path: `${DRIVE}/items/${id}/preview`, body: {} });
    const url = said.state === 'succeeded' ? (JSON.parse(answerOf(said.text).body || '{}') as { getUrl?: string }).getUrl : undefined;
    // A preview is shown only from the store itself, which is all the page's policy lets it frame.
    const preview = url && servedBy(ctx.config.SPROUT_FILES_PREVIEWS, url) ? url : undefined;
    if (url && !preview) ctx.log.warn('files.preview.elsewhere', { host: new URL(url).host });
    return { file: item, ...(preview ? { preview } : {}), pdf: `/api/v1/files/${encodeURIComponent(id)}/pdf` };
  });
}

/** A PDF copy of a file, as its store converts it. */
export async function filePdf(ctx: AppContext, p: Principal, id: string): Promise<Uint8Array> {
  requireFileId(id);
  return withStore(ctx, p, async (call) => {
    const got = await call('read', { path: `${DRIVE}/items/${id}/content`, query: { format: 'pdf' }, save: true });
    const data = (got as typeof got & { file?: { data?: string } }).file?.data;
    if (got.state !== 'succeeded' || !data) throw refused(got);
    return Uint8Array.from(Buffer.from(data, 'base64'));
  });
}

/** A name a new file can take in the store: no path, no marks the store refuses, and its kind's end. */
export function newName(name: string): { readonly name: string; readonly kind: OfficeKind } {
  const n = name.trim();
  const kind = officeKind(n);
  if (!kind) throw badRequest(`${n || 'that'} names no office file: end it with .docx, .xlsx, or .pptx`);
  if (n.length > 200 || /[\\/:*?"<>|#%]/.test(n) || n.startsWith('.')) throw badRequest(`${n} cannot be a file's name: leave out / \\ : * ? " < > | # %`);
  return { name: n, kind };
}

const NO_SHARE = "your file tools hold no share tool, so it has no link others can open yet: an admin adds share to the files template in Sprout's tools";

/**
 * Saves new bytes as a new file at the top of the person's store; a name
 * already there is refused, never written over. A file made to share (a
 * deck made into PowerPoint) comes back with a link anyone in the person's
 * organization opens, where the template can share; any other stays the
 * person's own.
 */
export async function makeFile(ctx: AppContext, p: Principal, name: string, bytes: Uint8Array, share = false): Promise<FileRow> {
  const n = newName(name);
  return withStore(ctx, p, async (call, has) => {
    const made = await makeAt(call, n.name, n.kind, bytes);
    await noteMade(ctx.db, p, { verb: 'created', address: made.address, title: made.name, link: fileLink(ctx, made.id), ...(made.version ? { version: made.version } : {}) });
    if (!share) return made;
    if (!has('share')) return { ...made, unshared: NO_SHARE };
    // The file is saved by now, so a share the store refuses leaves it made, and says so.
    return shareAt(call, made.id).then(
      (url) => ({ ...made, share: url }),
      (err: unknown) => ({ ...made, unshared: `it is saved, but the store did not share it (${err instanceof Error ? err.message : String(err)}); share it from its app` }),
    );
  });
}

/** A view link to a file for anyone in the person's organization, as the store makes one. */
export async function shareAt(call: Call, id: string): Promise<string> {
  const said = await json<{ link?: { webUrl?: string } }>(call, { method: 'POST', path: `${DRIVE}/items/${id}/createLink`, body: { type: 'view', scope: 'organization' } }, 'share');
  const url = said.link?.webUrl;
  if (!url || !/^https:\/\//.test(url)) throw new HttpError(502, 'the store shared the file but named no link');
  return url;
}

export async function makeAt(call: Call, name: string, kind: OfficeKind, bytes: Uint8Array): Promise<FileRow> {
  const said = await call('save', { method: 'PUT', path: `${DRIVE}/items/root:/${encodeURIComponent(name)}:/content`, file: { type: OFFICE_TYPES[kind].type, data: Buffer.from(bytes).toString('base64') } });
  if (said.state !== 'succeeded') {
    if (answerOf(said.text).status === 412) throw conflict(`a file named ${name} is already in your store: pick another name, or change that one`);
    throw refused(said);
  }
  const made = rowOf(JSON.parse(answerOf(said.text).body || '{}') as DriveItem);
  if (!made) throw new HttpError(502, `the store saved ${name} but did not say where`);
  return made;
}

/** Puts a version from before back as the newest, only while the file still holds the version the change saved. */
export async function restoreFile(ctx: AppContext, p: Principal, id: string, version: string, expected: string): Promise<FileRow> {
  requireFileId(id);
  if (!/^[A-Za-z0-9._-]{1,40}$/.test(version)) throw badRequest('version names one of the versions the file card lists');
  return withStore(ctx, p, async (call) => {
    const now = await cardAt(call, id);
    if (now.file.version !== expected) throw conflict(`${now.file.name} changed since; its version before is still in its history, in its app`);
    if (!now.versions.some((v) => v.id === version)) throw badRequest(`${now.file.name} keeps no version ${version}`);
    const said = await call('restore', { method: 'POST', path: `${DRIVE}/items/${id}/versions/${version}/restoreVersion` });
    if (said.state !== 'succeeded') throw refused(said);
    const file = (await cardAt(call, id)).file;
    await noteMade(ctx.db, p, { verb: 'saved', address: file.address, link: fileLink(ctx, file.id), ...(file.version ? { version: file.version } : {}) });
    return file;
  });
}
