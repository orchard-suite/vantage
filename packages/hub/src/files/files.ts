/**
 * A Word, Excel, or PowerPoint file in a person's own store, as a thing at an address
 * (VAN-5028 points 1, 2, and 4): `files/<id>`, by the id the store gives
 * it. The five verbs read it as text and change it by that text; a
 * PowerPoint file is read alone, since its text says nothing of its look,
 * and it is changed in its deck here or in PowerPoint. The file
 * stays where it lives: the hub reaches it as the person who asks, through
 * the runtime's gate, and keeps no copy past a few minutes in memory.
 *
 * The bytes cross between the store and the hub, never to the model. Of a
 * large file only the parts with words cross, never its pictures, and a
 * change to one sends the rest back as the store holds it. A save carries
 * the version stamp the file was read at, so the store refuses it once the
 * file changed, and the gate refuses one that would change its label. A
 * refusal is read by its status, as the gate says it.
 */
import { unzipSync } from 'fflate';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest, conflict } from '../http.ts';
import { answerOf } from '../live/gate.ts';
import type { ChangeResult } from '../text/change.ts';
import type { TextKind } from '../render/office-task.ts';
import { blockOf, EXCEL_LIST, sheetPaths } from '../../../office/src/xlsx.ts';
import { OfficeError } from '../../../office/src/ooxml.ts';
import { fileAddress, isLinkId, itemPath, partsOfId, requireFileId } from './address.ts';
import { cellBody, cellChanges, cellPath, changedLines } from './cells.ts';
import { noteChange } from './changes.ts';
import { fileOf, keepFiles, ownDrive, SELECT, sitesFor, type DriveItem } from './facts.ts';
import { OFFICE_TYPES, type FileRow } from './file-model.ts';
import { withRoom } from './room.ts';
import { asked, bytesOf, refused, tooLarge, withStore, type Store } from './session.ts';
import { changedZip, entriesOf, slimZip, streamOf, type Entry, type ReadPart } from './zip.ts';

/** A file as it was read: its facts, the stamp it was read at, and the bytes that hold its words. */
interface Read {
  readonly file: FileRow;
  readonly kind: TextKind;
  readonly stamp: string;
  readonly bytes: Uint8Array;
  /** The one sheet, or the block of one, that was read. */
  readonly only?: string;
  /** Every part the file lists, when `bytes` holds only the ones with words. */
  readonly entries?: readonly Entry[];
}

/** What each person read last, for a few minutes, so a patch saves over the version its words came from. */
const held = new Map<string, Read & { readonly at: number }>();
const HELD_MS = 10 * 60_000;
const HELD_BYTES = 64 << 20;

function keep(key: string, r: Read): void {
  held.delete(key);
  if (r.bytes.length > HELD_BYTES / 4) return;
  held.set(key, { ...r, at: Date.now() });
  let bytes = [...held.values()].reduce((n, v) => n + v.bytes.length, 0);
  for (const [k, v] of held) {
    if (bytes <= HELD_BYTES && Date.now() - v.at <= HELD_MS) break;
    held.delete(k);
    bytes -= v.bytes.length;
  }
}

function kept(key: string): Read | undefined {
  const r = held.get(key);
  return r && Date.now() - r.at <= HELD_MS ? r : undefined;
}

/** A file up to this size crosses whole; past it, only its parts with words do. */
const WHOLE = 8 << 20;
/** The most words read at once, unpacked: a workbook of many cells takes far more memory than its size says. */
const WORDS: Readonly<Record<TextKind, number>> = { word: 48 << 20, excel: 24 << 20, powerpoint: 64 << 20 };
/** The largest sheet a block of it is read from. */
const SHEET = 120 << 20;
/** Parts that hold no words. */
const PICTURES = /\/(media|embeddings|fonts|printerSettings)\/|^docProps\/thumbnail/;
const LISTS_SHEETS = /^xl\/worksheets\/[^/]+$/;

/** A person's file as its store says it now. */
export async function fileFacts(ctx: AppContext, p: Principal, store: Pick<Store, 'call'>, id: string): Promise<FileRow> {
  const [own, d] = await Promise.all([ownDrive(ctx.db, p.userId), asked<DriveItem>(store, { path: itemPath(id), query: { $select: SELECT } })]);
  const mine = !isLinkId(id) && partsOfId(id).drive === undefined;
  const file = fileOf(d, own, mine ? undefined : await sitesFor(ctx, p, store, [d]), mine);
  if (!file) throw badRequest(`${fileAddress(id)} is a folder, not a file`);
  return file;
}

const said = (name: string, err: unknown): unknown => (err instanceof OfficeError ? badRequest(`${name} could not be read: ${err.message}`) : err);

async function readAt(ctx: AppContext, p: Principal, store: Store, id: string, part?: string): Promise<Read> {
  const file = await fileFacts(ctx, p, store, id);
  const kind = file.kind;
  if (!kind) throw badRequest(`${file.name} is not a Word, Excel, or PowerPoint file; the hub reads those as text`);
  if (!file.version) throw new HttpError(502, `the store named no version of ${file.name}, so it cannot be saved safely`);
  if ((file.size ?? 0) > store.maxFile) throw tooLarge(store.maxFile);
  return withRoom(WHOLE, () => wordsAt(store, { ...file, kind }, part));
}

/** The bytes that hold a file's words, once there is room for them. */
async function wordsAt(store: Store, file: FileRow & { readonly kind: TextKind }, part: string | undefined): Promise<Read> {
  const { kind } = file;
  const size = file.size ?? 0;
  const at = `${itemPath(file.id)}/content`;
  const whole = size <= WHOLE ? await bytesOf((await store.take(at)).body, store.maxFile) : undefined;
  let stamp: string | undefined;
  const read: ReadPart = async (from, to) => {
    if (whole) return whole.subarray(from, to);
    const came = await store.take(at, { from, to });
    // Each piece is of one version of the file, or the file changed under the read.
    if (came.stamp && (stamp ??= came.stamp) !== came.stamp) throw conflict(`${file.name} changed while it was read: read it again`);
    const bytes = await bytesOf(came.body, to - from);
    if (bytes.length !== to - from) throw new HttpError(502, `${file.name} did not cross whole: try again`);
    return bytes;
  };
  try {
    const entries = await entriesOf(whole?.length ?? size, read);
    const { wanted, only } = await wordsOf(kind, file, entries, read, part);
    if (whole && only === undefined) return { file, kind, stamp: file.version, bytes: whole };
    return { file, kind, stamp: file.version, bytes: await slimZip(entries, read, wanted), entries, ...(only !== undefined ? { only } : {}) };
  } catch (err) {
    throw said(file.name, err);
  }
}

/** Which parts of a file its text is read from: all with words, or one sheet's when the whole holds too much. */
async function wordsOf(kind: TextKind, file: FileRow, entries: readonly Entry[], read: ReadPart, part: string | undefined): Promise<{ readonly wanted: (e: Entry) => boolean; readonly only?: string }> {
  const words = (e: Entry): boolean => !PICTURES.test(e.path);
  const unpacked = (of: (e: Entry) => boolean): number => entries.reduce((n, e) => (of(e) ? n + e.unpacked : n), 0);
  // A block that was asked for is all that is read, however small its workbook.
  if (unpacked(words) <= WORDS[kind]) return { wanted: words, ...(kind === 'excel' && part !== undefined && blockOf(part) ? { only: part } : {}) };
  const address = fileAddress(file.id);
  if (kind !== 'excel') throw badRequest(`${file.name} holds more words than are read here at once: open it in its app`);
  const sheets = sheetPaths(unzipSync(await slimZip(entries, read, (e) => EXCEL_LIST.has(e.path))));
  const block = part === undefined ? undefined : blockOf(part);
  const named = sheets.find((s) => s.name === (block?.sheet ?? part));
  const names = sheets.map((s) => s.name).join(', ');
  if (!named) throw badRequest(`${file.name} holds more cells than are read at once. Read one sheet, ${address}#<sheet>, or a block of one, ${address}#<sheet>!A1:H500. Its sheets: ${names}`);
  const wanted = (e: Entry): boolean => words(e) && (!LISTS_SHEETS.test(e.path) || e.path === named.path);
  if (unpacked(wanted) > (block ? SHEET : WORDS.excel)) throw badRequest(block ? `the sheet ${named.name} is too large to read here: open ${file.name} in Excel` : `the sheet ${named.name} holds more cells than are read at once. Read a block of it: ${address}#${named.name}!A1:H500`);
  return { wanted, only: part! };
}

async function textOf(ctx: AppContext, r: Read): Promise<string> {
  const out = await ctx.render.run('officeText', { kind: r.kind, bytes: r.bytes, ...(r.only && blockOf(r.only) ? { block: r.only } : {}) });
  if ('refused' in out) throw badRequest(`${r.file.name} could not be read: ${out.refused}`);
  return out.text;
}

/** A file's text at the version its store holds now; of one sheet, when the whole holds more than is read at once and `part` names it. */
export async function fileThing(ctx: AppContext, p: Principal, id: string, part?: string): Promise<{ address: string; version: string; text: string }> {
  if (id.startsWith(NEW)) throw new HttpError(404, `${fileAddress(id)} is no file yet: write its text there to make it`);
  requireFileId(id);
  const r = await withStore(ctx, p, (store) => readAt(ctx, p, store, id, part));
  keep(`${p.userId}:${id}`, r);
  await keepFiles(ctx.db, p, [r.file]);
  return { address: r.file.address, version: r.stamp, text: await textOf(ctx, r) };
}

/** Where a new file is written: `files/new/<name>`, or `files/new/<folder>/<name>`. */
export const NEW = 'new/';

/** A file's page in the app, beside the chat. */
export const fileLink = (ctx: Pick<AppContext, 'config'>, id: string): string => `${ctx.config.PUBLIC_URL}/files/${encodeURIComponent(id)}`;

/** A file whose version before came back, as the change it is. */
export const restoredResult = (ctx: Pick<AppContext, 'config'>, f: { readonly id: string; readonly name: string; readonly version: string }): ChangeResult => ({
  address: fileAddress(f.id),
  status: 'saved',
  version: f.version,
  link: fileLink(ctx, f.id),
  message: `saved ${fileAddress(f.id)} version ${f.version} as ${f.name} was before; the version it held stays in the store's history`,
});

/** The newest version a file's store keeps, which Undo of the next change puts back; none when the store does not say. */
export async function newestVersion(store: Pick<Store, 'call'>, id: string): Promise<string | undefined> {
  const v = await asked<{ value?: { id?: string }[] }>(store, { path: `${itemPath(id)}/versions`, query: { $top: '1' } }).catch(() => undefined);
  return v?.value?.[0]?.id;
}

/** Sets each changed cell through the workbook, so the change lands while the workbook is open too; none when the text changes more than cells. */
async function setCells(store: Store, base: Read, was: string, text: string): Promise<number | undefined> {
  const changes = cellChanges(was, text);
  if (!changes?.length) return undefined;
  // The cells are set over the version the text was read at, or not at all.
  const now = await asked<{ eTag?: string }>(store, { path: itemPath(base.file.id), query: { $select: 'eTag' } });
  if (now.eTag !== base.stamp) throw conflict(`${base.file.name} changed since it was read: read it again, and change the version you read`);
  const block = base.only === undefined ? undefined : blockOf(base.only);
  for (const c of changes) {
    const answer = await store.call('cells', { method: 'PATCH', path: cellPath(base.file.id, block ? { ...c, sheet: block.sheet } : c), body: cellBody(c) });
    if (answer.state !== 'succeeded') throw refused(answer);
  }
  return changes.length;
}

const counted = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Writes a file's text back over the version the person read last, or the one its store holds now. */
export async function writeFileThing(ctx: AppContext, p: Principal, id: string, text: string): Promise<ChangeResult> {
  requireFileId(id);
  const key = `${p.userId}:${id}`;
  return withStore(ctx, p, async (store) => {
    const base = kept(key) ?? (await readAt(ctx, p, store, id));
    return withRoom(2 * WHOLE, async (): Promise<ChangeResult> => {
      const { name, address } = base.file;
      if (base.kind === 'powerpoint') throw badRequest(`${name} is read as text and not changed by it. Change it in PowerPoint, from Sprout's pane, or change the Vantage deck it was made of and make the file again`);
      const link = fileLink(ctx, base.file.id);
      const was = await textOf(ctx, base);
      const block = base.only !== undefined && blockOf(base.only) !== undefined;
      const [made, before] = await Promise.all([block ? undefined : ctx.render.run('officeWrite', { kind: base.kind, bytes: base.bytes, text, ...(base.entries ? { parts: true } : {}) }), newestVersion(store, base.file.id)]);
      if (made && 'refused' in made) throw badRequest(made.refused);
      if (made ? 'same' in made : was === text) return { address, status: 'unchanged', version: base.stamp, message: `${name} already says that` };
      held.delete(key);
      const saved = async (file: FileRow, what: string, how: string): Promise<ChangeResult> => {
        await noteChange(ctx, p, { file, verb: 'changed', what, ...(before ? { before } : {}) });
        return { address, status: 'saved', version: file.version, link, message: `saved ${address} version ${file.version} ${how}; its version before stays in the store's history` };
      };
      const cells = base.kind === 'excel' && store.has('cells') ? await setCells(store, base, was, text) : undefined;
      if (cells !== undefined) return saved(await fileFacts(ctx, p, store, base.file.id), `${counted(cells, 'cell')} set`, `with ${counted(cells, 'cell')} set in place in ${name}`);
      if (!made) throw badRequest(`this changes more than cells, and only a block of ${name} was read: change it in Excel`);
      const path = `${itemPath(base.file.id)}/content`;
      const type = OFFICE_TYPES[base.kind].type;
      const body = 'bytes' in made ? made.bytes : 'parts' in made ? streamOf(changedZip(base.entries!, async (from, to) => (await store.take(path, { from, to })).body, made.parts)) : new Uint8Array();
      const answer = await store.send(path, type, body, base.stamp);
      if (answer.state !== 'succeeded') throw refused(answer);
      const a = answerOf(answer.text);
      const d = JSON.parse(a.body || '{}') as DriveItem;
      const file: FileRow = { ...base.file, version: d.eTag ?? a.stamp ?? '', ...(d.size !== undefined ? { size: d.size } : {}), modified: d.lastModifiedDateTime ?? new Date().toISOString() };
      if (file.version && 'bytes' in made) keep(key, { file, kind: base.kind, stamp: file.version, bytes: made.bytes });
      const n = changedLines(was, text);
      return saved(file, base.kind === 'excel' ? `${counted(n, 'cell')} set` : `${counted(n, 'line')} changed`, `as a new version of ${name}`);
    });
  });
}
