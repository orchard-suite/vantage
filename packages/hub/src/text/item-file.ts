/**
 * One file on an item, read by its address (`SW-12#files/<id>`): a picture
 * answers as the picture itself, so the agent looks at what its person
 * showed it. A page, Markdown, or plain text answers its text, up to the
 * read's own size. Any other file answers what it is and where it is
 * fetched.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { ATTACHMENT_IMAGE_TYPES, ATTACHMENT_MAX_BYTES } from '../sprout/attachment-kinds.ts';
import { findReadable } from '../tracking/access.ts';
import { previewOf } from '../tracking/file-preview.ts';
import { storedFile } from '../tracking/item-pages.ts';

/** A picture a read hands over, as the tool answers it. */
export interface ReadImage {
  readonly data: string;
  readonly mimeType: string;
}

/** The most pictures one read hands over: each costs its reader as much as pages of text. */
export const PICTURES_PER_READ = 8;

const FILE = /^files\/([\w-]+)$/;
/** The file an item's part names, by its id. */
export const fileIn = (part: string | undefined): string | undefined => (part ? FILE.exec(part)?.[1] : undefined);

export async function itemFile(ctx: AppContext, p: Principal, key: string, id: string, room: boolean, letters: number): Promise<{ readonly text: string; readonly image?: ReadImage }> {
  const f = await findReadable(ctx, p, key);
  const row = await storedFile(ctx, f, id);
  if (!row) throw new HttpError(404, `${f.item.key} has no file ${id}; vantage_read ${f.item.key}#files lists them`);
  const said = `${row.name}  ${row.content_type}  ${Number(row.size).toLocaleString('en-US')} bytes`;
  const at = `${ctx.config.PUBLIC_URL}/api/v1/items/${f.item.key}/files/${id}`;
  if (!ATTACHMENT_IMAGE_TYPES.includes(row.content_type)) {
    // A page, Markdown, or plain text answers its words: a mockup is read as it was written.
    const kind = previewOf({ name: row.name, contentType: row.content_type, size: Number(row.size) });
    if (kind !== 'page' && kind !== 'markdown' && kind !== 'text') return { text: `${said}\nA read opens pictures (PNG, JPEG, GIF, WebP) and written files. Fetch this file at ${at}` };
    if (Number(row.size) > ATTACHMENT_MAX_BYTES.text) return { text: `${said}\nIt is larger than the ${ATTACHMENT_MAX_BYTES.text / 1024 / 1024} MB of text a read opens. Fetch it at ${at}` };
    const kept = await ctx.blob.get(row.blob_key);
    if (!kept) throw new HttpError(404, 'the file is gone from the store');
    const words = new TextDecoder().decode(kept);
    const most = Math.max(0, letters - said.length - 200);
    return { text: words.length <= most ? `${said}\n${words}` : `${said}\n${words.slice(0, most)}\n--- stopped at the size limit, ${(words.length - most).toLocaleString('en-US')} characters left. The whole file is at ${at} ---` };
  }
  if (Number(row.size) > ATTACHMENT_MAX_BYTES.image) return { text: `${said}\nIt is larger than the ${ATTACHMENT_MAX_BYTES.image / 1024 / 1024} MB a read hands over. Fetch it at ${at}` };
  if (!room) return { text: `${said}\nNot shown: one read hands over ${PICTURES_PER_READ} pictures. Read it again by itself.` };
  const bytes = await ctx.blob.get(row.blob_key);
  if (!bytes) throw new HttpError(404, 'the file is gone from the store');
  return { text: `${said}, below`, image: { data: Buffer.from(bytes).toString('base64'), mimeType: row.content_type } };
}
