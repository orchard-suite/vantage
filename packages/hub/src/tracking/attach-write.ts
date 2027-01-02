/**
 * A file on an item (VAN-3007): stored first, then named by the event. A
 * picture may say what it shows (VAN-3143): its screen, whether it is from
 * before or after the change, and the data it was taken on. Any file may
 * carry a caption (VANW-358): what it shows, in a few words.
 */
import { mediaType } from '@vantage/connectors';
import { CAPTION_MAX, tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { capped, TooLarge } from '../blob/blob.ts';
import { randomId } from '../crypto.ts';
import { maybe, type Db } from '../db/db.ts';
import { badRequest, notFound } from '../http.ts';
import { findReadable, requireAuthorOrAsker } from './access.ts';
import { askersWords } from './audience-rule.ts';
import { keptName } from './file-names.ts';
import { membersOf, namedBy } from './gate.ts';
import { shotOf, type ShotInput } from './showcase-shape.ts';
import { kindById } from './kinds.ts';
import type { MaskedEvent, WithheldEvent } from './masked.ts';
import type { EventData, ItemState } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** The largest file an item takes: a tracker's own ceiling (Jira's is 2 GB), so a copy of its attachments loses none (VAN-3078). */
export const FILE_MAX = 2 * 1024 ** 3;

/** Stores the file first, streamed so no file is held whole, then commits the event that names it (VAN-3007). */
export async function attach(ctx: AppContext, p: Principal, ref: string, file: { name: string; contentType: string; body: ReadableStream<Uint8Array> | Uint8Array; caption?: string | undefined; shot?: ShotInput | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  requireAuthorOrAsker(f);
  return attachTo(ctx, p, f.item.id, { ...file, ...(!p.importing && askersWords(f, p, isAgent(p)) ? { asked: true as const } : {}), ...(f.publicly ? { plain: true as const } : {}) }, key);
}

/** The same onto an item already found, by a caller that may: the door's sweep, whose app sent the file (VANW-1435). `masked` is what the sweep cut from it. `asked` says its asker sent it, so it is public, as their words are; any other file follows the note that names it (VAN-3155), and one an import carries is the team's, since its tracker may have kept it from them. `plain` answers a reader of the public view. */
export async function attachTo(ctx: AppContext, p: Principal, itemId: string, file: { name: string; contentType: string; body: ReadableStream<Uint8Array> | Uint8Array; caption?: string | undefined; shot?: ShotInput | undefined; masked?: Omit<MaskedEvent, 'type' | 'file'>; asked?: true; plain?: true; /** The note it came with, by its event's position. */ note?: number }, key: string | undefined): Promise<WriteAnswer> {
  const name = keptName(file.name);
  if (!name) throw badRequest('a file has a name');
  const fileId = randomId();
  const blobKey = `items/${p.orgId}/${itemId}/${fileId}`;
  const stream = file.body instanceof Uint8Array ? new Blob([new Uint8Array(file.body)]).stream() : file.body;
  const contentType = mediaType(file.contentType);
  const shot = file.shot ? shotOf(file.shot) : undefined;
  if (shot && !contentType.startsWith('image/')) throw badRequest(`shot says what a picture shows; ${name} is ${contentType}`);
  const caption = file.caption?.replace(/\s+/g, ' ').trim() || undefined;
  if (caption && caption.length > CAPTION_MAX) throw badRequest(tooLong('caption', caption.length, `a file's caption is at most ${CAPTION_MAX} characters; say more in a note that embeds the file`));
  const size = await ctx.blob.putStream(blobKey, capped(stream, FILE_MAX), contentType).catch((err: unknown) => {
    throw err instanceof TooLarge ? badRequest(`a file on an item is at most ${FILE_MAX / 1024 ** 3} GB`) : err;
  });
  const a = await onItem(ctx, p, itemId, key, async (tx, before) => {
    await tx.query('insert into item_files (id, item_id, name, content_type, size, blob_key, shot, caption) values ($1, $2, $3, $4, $5, $6, $7, $8)', [fileId, before.id, name, contentType, size, blobKey, shot ? JSON.stringify(shot) : null, caption ?? null]);
    return { line: `attached ${name} to ${before.key} (${size} bytes)`, events: [{ type: 'attached', fileId, name, size, contentType, ...(caption ? { caption } : {}), ...(shot ? { shot } : {}), ...(file.asked ? { audience: 'public' as const } : {}), ...(file.note !== undefined ? { note: file.note } : {}) }, ...(file.masked ? [{ type: 'masked' as const, ...file.masked, file: name }] : [])] };
  }, file.plain);
  return a.status === 'done' ? { ...a, file: fileId } : a;
}

/** Records on an item what the hub kept out of it. */
export const noteOn = (ctx: AppContext, p: Principal, itemId: string, data: MaskedEvent | WithheldEvent, key: string): Promise<WriteAnswer> => onItem(ctx, p, itemId, key, async (_tx, before) => ({ line: `kept a secret out of ${before.key}`, events: [data] }));

async function onItem(ctx: AppContext, p: Principal, itemId: string, key: string | undefined, act: (tx: Db, before: ItemState) => Promise<{ readonly line: string; readonly events: readonly EventData[] }>, plain?: true): Promise<WriteAnswer> {
  const row = await maybe<{ kind_id: string }>(ctx.db, 'select kind_id from item_rows where id = $1', [itemId]);
  const kind = row && (await kindById(ctx.db, row.kind_id));
  if (!kind) throw notFound('the item');
  const members = await membersOf(ctx.db, p.orgId, kind.definition);
  return commit({ ctx, p, key, ...(plain ? { plain } : {}) }, itemId, async (tx, before) => {
    const made = await act(tx, before!);
    return { events: made.events.map((data) => ({ id: before!.id, data })), line: made.line, key: before!.key, named: (x) => namedBy(kind.definition, x, members) };
  });
}
