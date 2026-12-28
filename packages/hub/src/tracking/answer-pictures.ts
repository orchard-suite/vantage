/**
 * The pictures in a person's answer (VAN-3065): what they pasted into the
 * card. Each is in the person's own store already, and lands on the item in
 * the write that lands the answer, so an answer never names a picture the
 * item does not hold, and no picture lands without its answer. An agent
 * reads one as a picture at the item's `#files/<id>`.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { PICTURES_PER_COMMENT, type CommentPicture } from '../page-comments/contract.ts';
import { pictureHeld, pictureKey } from '../page-comments/store.ts';
import { servedAs } from '../sprout/attachments.ts';
import type { EventData } from './state.ts';

/** The most pictures one answer carries: as many as a comment. */
export const PICTURES_PER_ANSWER = PICTURES_PER_COMMENT;

/** A picture copied to where the item keeps its files, not on the item until its row and its event land. */
export interface KeptPicture {
  readonly fileId: string;
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
  readonly blobKey: string;
}

/** Where an agent reads a file of an item, as a picture when it is one. */
export const fileAddress = (key: string, fileId: string): string => `${key}#files/${fileId}`;

/** Copies the person's pictures to the item, runs the write that lands them, and takes the copies back when it fails. The person's own copy goes once the item holds it, unless a comment of theirs shows it too. */
export async function withPictures<T>(ctx: AppContext, p: Principal, itemId: string, pictures: readonly CommentPicture[] | undefined, write: (kept: readonly KeptPicture[]) => Promise<T>): Promise<T> {
  if (!pictures?.length) return write([]);
  const kept: KeptPicture[] = [];
  try {
    for (const x of pictures) {
      const served = servedAs(x.id);
      const bytes = served?.kind === 'image' ? await ctx.blob.get(pictureKey(p.userId, x.id)) : undefined;
      if (!served || !bytes) throw new HttpError(409, `${x.name} is not in your store; add it again`);
      const fileId = randomId();
      const blobKey = `items/${p.orgId}/${itemId}/${fileId}`;
      await ctx.blob.put(blobKey, bytes, served.type);
      kept.push({ fileId, name: x.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'picture', size: bytes.length, contentType: served.type, blobKey });
    }
    const done = await write(kept);
    for (const x of pictures) if (!(await pictureHeld(ctx.db, p.userId, x.id))) await ctx.blob.delete(pictureKey(p.userId, x.id));
    return done;
  } catch (err) {
    for (const k of kept) await ctx.blob.delete(k.blobKey);
    throw err;
  }
}

/** Puts the copied pictures on the item, in the write that names them: the row of each, and the event that says it. */
export async function landPictures(tx: Db, itemId: string, kept: readonly KeptPicture[]): Promise<EventData[]> {
  const events: EventData[] = [];
  for (const k of kept) {
    await tx.query('insert into item_files (id, item_id, name, content_type, size, blob_key) values ($1, $2, $3, $4, $5, $6)', [k.fileId, itemId, k.name, k.contentType, k.size, k.blobKey]);
    events.push({ type: 'attached', fileId: k.fileId, name: k.name, size: k.size, contentType: k.contentType });
  }
  return events;
}

/** The pictures of a choice that is a move, as its note says them. */
export const pictureNote = (key: string, kept: readonly KeptPicture[]): string => (kept.length ? `${kept.length === 1 ? 'Picture' : 'Pictures'}: ${kept.map((k) => fileAddress(key, k.fileId)).join(', ')}` : '');
