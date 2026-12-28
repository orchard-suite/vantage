/**
 * A Word, Excel, or PowerPoint file in a person's own store, as a thing at an address
 * (VAN-5028 points 1, 2, and 4): `files/<id>`, by the id the store gives
 * it. The five verbs read it as text and change it by that text; a
 * PowerPoint file is read alone, since its text says nothing of its look,
 * and it is changed in its deck here or in PowerPoint. The file
 * stays where it lives: the hub reaches it as the person who asks, through
 * the runtime's gate, with a live session opened for the one call and
 * ended after it, and keeps no copy past a few minutes in memory.
 *
 * The bytes cross between the store and the hub, never to the model: the
 * gate's `save` takes a read as a file, and `file` sends one. A save
 * carries the version stamp the file was read at, so the store refuses it
 * once the file changed, and the gate refuses one that would change its
 * label. A refusal is read by its status, as the gate says it.
 */
import { noteMade } from '../sprout/made.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest, conflict, forbidden } from '../http.ts';
import { answerOf, gateCall, signInLink, type GateSaid } from '../live/gate.ts';
import { endLive, openLive } from '../live/session.ts';
import type { ChangeResult } from '../text/change.ts';
import { wordText, writeWord } from '../../../office/src/docx.ts';
import { excelText, writeExcel } from '../../../office/src/xlsx.ts';
import { OfficeError } from '../../../office/src/ooxml.ts';
import { powerPointText, unzipPowerPoint } from '@vantage/import';
import { cellBody, cellChanges, cellPath } from './cells.ts';

/** The root of a file's address. */
export const FILES = 'files';
/** An id as a store gives one: letters, digits, and the marks a drive item's id holds. */
const ID = /^[A-Za-z0-9!._-]{1,200}$/;
const TYPES = {
  word: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;
type Kind = keyof typeof TYPES | 'powerpoint';

/** A file's kind from its name; a file the hub has no text form for has none. */
export const kindOf = (name: string): Kind | undefined => (/\.docx$/i.test(name) ? 'word' : /\.xlsx$/i.test(name) ? 'excel' : /\.pptx$/i.test(name) ? 'powerpoint' : undefined);

export const fileAddress = (id: string): string => `${FILES}/${id}`;

/** A file's id from an address, refused when it is not one a store gives. */
export function requireFileId(id: string): string {
  if (!ID.test(id)) throw badRequest(`${FILES}/${id} names no file: a file's address is ${FILES}/<id>, with the id its store gives it`);
  return id;
}

/** A file as it was read: its name, its kind, the stamp it was read at, and its bytes. */
interface Read {
  readonly name: string;
  readonly kind: Kind;
  readonly stamp: string;
  readonly bytes: Uint8Array;
}

/** What each person read last, for a few minutes, so a patch saves over the version its words came from. */
const held = new Map<string, Read & { readonly at: number }>();
const HELD_MS = 10 * 60_000;
const HELD_MAX = 16;

function keep(key: string, r: Read): void {
  held.delete(key);
  held.set(key, { ...r, at: Date.now() });
  for (const [k, v] of held) if (held.size > HELD_MAX || Date.now() - v.at > HELD_MS) held.delete(k);
}

function kept(key: string): Read | undefined {
  const r = held.get(key);
  return r && Date.now() - r.at <= HELD_MS ? r : undefined;
}

/** One call to a tool of the person's file template: read, save, set cells, restore a version, ask for a preview, or share. */
export type Call = (tool: 'read' | 'save' | 'cells' | 'restore' | 'preview' | 'share', inputs: Record<string, unknown>) => Promise<GateSaid>;

/** Runs `use` with the person's file store, through a live session opened for it and ended after. */
export async function withStore<T>(ctx: AppContext, p: Principal, use: (call: Call, has: (tool: Parameters<Call>[0]) => boolean) => Promise<T>): Promise<T> {
  const template = ctx.config.SPROUT_FILES_TEMPLATE;
  const opened = await openLive(ctx, { orgId: p.orgId, userId: p.userId });
  if (!opened) throw conflict(`no file store reaches your files: an admin switches on the ${template} template in Sprout's tools`);
  if ('failed' in opened) throw new HttpError(503, `your file store could not be reached: ${opened.failed}`);
  const live = opened.open;
  try {
    if (!live.tools.some((t) => t.id === `${template}.read`)) throw conflict(`your tools hold no ${template} template: an admin switches it on in Sprout's tools`);
    return await use(async (tool, inputs) => {
      const a = await gateCall(ctx, live, `${template}.${tool}`, inputs);
      if ('ended' in a) throw new HttpError(503, 'the file store stopped answering; try again');
      if ('unreachable' in a) throw new HttpError(503, a.unreachable);
      if (a.said.consent) {
        const link = signInLink(ctx, live.person);
        throw forbidden(`sign in for your files once first${link ? `: ${link}` : ''}`);
      }
      return a.said;
    }, (tool) => live.tools.some((t) => t.id === `${template}.${tool}`) || live.hubTools.includes(`${template}.${tool}`));
  } finally {
    await endLive(ctx, p.orgId, live.id);
  }
}

/** The store's refusal as the reader gets it: a stale or open file is a conflict, anything else what the store said. */
export function refused(said: GateSaid): HttpError {
  const { status, body } = answerOf(said.text);
  const why = said.text.split('\n')[0] ?? 'the store refused it';
  if (status === 404) return new HttpError(404, 'no such file in your store');
  // A file open in its app is changed there: in Word or PowerPoint through Sprout's pane.
  if (status === 423) return conflict(`${/[.!?]$/.test(why) ? why : `${why}.`} Open Sprout's pane in Word or PowerPoint to change it there.`);
  if (said.state === 'refused' || status === 412) return conflict(why);
  return new HttpError(502, `the store answered ${why}${body ? `: ${body.slice(0, 200)}` : ''}`);
}

async function readAt(call: Call, id: string): Promise<Read> {
  const meta = await call('read', { path: `/v1.0/me/drive/items/${id}`, query: { $select: 'name,eTag' } });
  if (meta.state !== 'succeeded') throw refused(meta);
  const m = JSON.parse(answerOf(meta.text).body) as { name?: string; eTag?: string };
  const name = m.name ?? id;
  const kind = kindOf(name);
  if (!kind) throw badRequest(`${name} is not a Word, Excel, or PowerPoint file; the hub reads those as text`);
  if (!m.eTag) throw new HttpError(502, `the store named no version of ${name}, so it cannot be saved safely`);
  const got = await call('read', { path: `/v1.0/me/drive/items/${id}/content`, save: true });
  const file = (got as GateSaid & { file?: { data?: string } }).file;
  if (got.state !== 'succeeded' || !file?.data) throw refused(got);
  return { name, kind, stamp: m.eTag, bytes: Uint8Array.from(Buffer.from(file.data, 'base64')) };
}

function textOf(r: Read): string {
  try {
    if (r.kind === 'powerpoint') {
      const parts = unzipPowerPoint(r.bytes, true);
      if (!parts) throw new OfficeError('it is not a PowerPoint file inside');
      return powerPointText(parts);
    }
    return r.kind === 'word' ? wordText(r.bytes).text : excelText(r.bytes).text;
  } catch (err) {
    if (err instanceof OfficeError) throw badRequest(`${r.name} could not be read: ${err.message}`);
    throw err;
  }
}

/** A file's text at the version its store holds now. */
export async function fileThing(ctx: AppContext, p: Principal, id: string): Promise<{ address: string; version: string; text: string }> {
  if (id.startsWith(NEW)) throw new HttpError(404, `${fileAddress(id)} is no file yet: write its text there to make it`);
  requireFileId(id);
  const r = await withStore(ctx, p, (call) => readAt(call, id));
  keep(`${p.userId}:${id}`, r);
  return { address: fileAddress(id), version: r.stamp, text: textOf(r) };
}

/** Where a new file is written: `files/new/<name>`. */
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

/** Sets each changed cell through the workbook, so the change lands while the workbook is open too; none when the text changes more than cells. */
async function setCells(call: Call, id: string, base: Read, text: string): Promise<number | undefined> {
  const changes = cellChanges(textOf(base), text);
  if (!changes?.length) return undefined;
  // The cells are set over the version the text was read at, or not at all.
  const meta = await call('read', { path: `/v1.0/me/drive/items/${id}`, query: { $select: 'eTag' } });
  if (meta.state !== 'succeeded') throw refused(meta);
  if ((JSON.parse(answerOf(meta.text).body) as { eTag?: string }).eTag !== base.stamp) throw conflict(`${base.name} changed since it was read: read it again, and change the version you read`);
  for (const c of changes) {
    const said = await call('cells', { method: 'PATCH', path: cellPath(id, c), body: cellBody(c) });
    if (said.state !== 'succeeded') throw refused(said);
  }
  return changes.length;
}

/** Writes a file's text back over the version the person read last, or the one its store holds now. */
export async function writeFileThing(ctx: AppContext, p: Principal, id: string, text: string): Promise<ChangeResult> {
  requireFileId(id);
  const key = `${p.userId}:${id}`;
  const r = await withStore(ctx, p, async (call, has): Promise<ChangeResult> => {
    const base = kept(key) ?? (await readAt(call, id));
    if (base.kind === 'powerpoint') throw badRequest(`${base.name} is read as text and not changed by it. Change it in PowerPoint, from Sprout's pane, or change the Vantage deck it was made of and make the file again`);
    let bytes: Uint8Array;
    try {
      bytes = base.kind === 'word' ? writeWord(base.bytes, text) : writeExcel(base.bytes, text);
    } catch (err) {
      if (err instanceof OfficeError) throw badRequest(err.message);
      throw err;
    }
    const link = fileLink(ctx, id);
    if (Buffer.from(bytes).equals(Buffer.from(base.bytes))) return { address: fileAddress(id), status: 'unchanged', version: base.stamp, message: `${base.name} already says that` };
    const cells = base.kind === 'excel' && has('cells') ? await setCells(call, id, base, text).catch((err: unknown) => (held.delete(key), Promise.reject(err))) : undefined;
    if (cells !== undefined) {
      const now = await readAt(call, id);
      keep(key, now);
      return { address: fileAddress(id), status: 'saved', version: now.stamp, link, message: `saved ${fileAddress(id)} version ${now.stamp} with ${cells} cell${cells === 1 ? '' : 's'} set in place in ${base.name}; its version before stays in the store's history` };
    }
    const said = await call('save', { method: 'PUT', path: `/v1.0/me/drive/items/${id}/content`, file: { type: TYPES[base.kind], data: Buffer.from(bytes).toString('base64') }, stamp: base.stamp });
    if (said.state !== 'succeeded') {
      held.delete(key);
      throw refused(said);
    }
    const a = answerOf(said.text);
    const stamp = (JSON.parse(a.body || '{}') as { eTag?: string }).eTag ?? a.stamp ?? '';
    if (stamp) keep(key, { ...base, stamp, bytes });
    else held.delete(key);
    return { address: fileAddress(id), status: 'saved', version: stamp, link, message: `saved ${fileAddress(id)} version ${stamp} as a new version of ${base.name}; its version before stays in the store's history` };
  });
  if (r.status === 'saved' && r.link) await noteMade(ctx.db, p, { verb: 'saved', address: r.address, link: r.link, ...(r.version ? { version: r.version } : {}) });
  return r;
}
