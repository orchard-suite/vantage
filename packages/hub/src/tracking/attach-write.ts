/**
 * A file on an item (VAN-3007): stored first, then named by the event. A
 * picture may say what it shows (VAN-3143): its screen, whether it is from
 * before or after the change, and the data it was taken on.
 */
import { mediaType } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { capped, TooLarge } from '../blob/blob.ts';
import { randomId } from '../crypto.ts';
import { badRequest } from '../http.ts';
import { findReadable, requireAuthorOrAsker } from './access.ts';
import { askersWords } from './audience-rule.ts';
import { membersOf, namedBy } from './gate.ts';
import { shotOf, type ShotInput } from './showcase-shape.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** The largest file an item takes: a tracker's own ceiling (Jira's is 2 GB), so a copy of its attachments loses none (VAN-3078). */
export const FILE_MAX = 2 * 1024 ** 3;

/** Stores the file first, streamed so no file is held whole, then commits the event that names it (VAN-3007). */
export async function attach(ctx: AppContext, p: Principal, ref: string, file: { name: string; contentType: string; body: ReadableStream<Uint8Array> | Uint8Array; shot?: ShotInput | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findReadable(ctx, p, ref);
  requireAuthorOrAsker(f);
  const name = file.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
  if (!name) throw badRequest('a file has a name');
  const fileId = randomId();
  const blobKey = `items/${p.orgId}/${f.item.id}/${fileId}`;
  const stream = file.body instanceof Uint8Array ? new Blob([new Uint8Array(file.body)]).stream() : file.body;
  const contentType = mediaType(file.contentType);
  const shot = file.shot ? shotOf(file.shot) : undefined;
  if (shot && !contentType.startsWith('image/')) throw badRequest(`shot says what a picture shows; ${name} is ${contentType}`);
  const size = await ctx.blob.putStream(blobKey, capped(stream, FILE_MAX), contentType).catch((err: unknown) => {
    throw err instanceof TooLarge ? badRequest(`a file on an item is at most ${FILE_MAX / 1024 ** 3} GB`) : err;
  });
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  // A file its asker adds is public, as their words are; any other follows the note that names it (VAN-3155).
  const theirs = askersWords(f, p, isAgent(p));
  const a = await commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    await tx.query('insert into item_files (id, item_id, name, content_type, size, blob_key, shot) values ($1, $2, $3, $4, $5, $6, $7)', [fileId, before!.id, name, contentType, size, blobKey, shot ? JSON.stringify(shot) : null]);
    return { events: [{ id: before!.id, data: { type: 'attached', fileId, name, size: size, contentType, ...(shot ? { shot } : {}), ...(theirs ? { audience: 'public' as const } : {}) } }], line: `attached ${name} to ${before!.key} (${size} bytes)`, key: before!.key, named: (x) => namedBy(f.kind.definition, x, members) };
  });
  return a.status === 'done' ? { ...a, file: fileId } : a;
}
