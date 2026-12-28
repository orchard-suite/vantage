/**
 * One file on an item, read by its address (`SW-12#files/<id>`): a picture
 * answers as the picture itself, so the agent looks at what its person
 * showed it. Any other file answers what it is and where it is fetched.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { ATTACHMENT_IMAGE_TYPES, ATTACHMENT_MAX_BYTES } from '../sprout/attachment-kinds.ts';
import { findItem } from '../tracking/access.ts';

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

export async function itemFile(ctx: AppContext, p: Principal, key: string, id: string, room: boolean): Promise<{ readonly text: string; readonly image?: ReadImage }> {
  const f = await findItem(ctx, p, key);
  const [row] = await ctx.db.query<{ name: string; content_type: string; size: number; blob_key: string }>('select name, content_type, size, blob_key from item_files where id = $1 and item_id = $2', [id, f.item.id]);
  if (!row) throw new HttpError(404, `${f.item.key} has no file ${id}; vantage_read ${f.item.key}#files lists them`);
  const said = `${row.name}  ${row.content_type}  ${Number(row.size).toLocaleString('en-US')} bytes`;
  const at = `${ctx.config.PUBLIC_URL}/api/v1/items/${f.item.key}/files/${id}`;
  if (!ATTACHMENT_IMAGE_TYPES.includes(row.content_type)) return { text: `${said}\nThe hub shows pictures here (PNG, JPEG, GIF, WebP). Fetch this file at ${at}` };
  if (Number(row.size) > ATTACHMENT_MAX_BYTES.image) return { text: `${said}\nIt is larger than the ${ATTACHMENT_MAX_BYTES.image / 1024 / 1024} MB a read hands over. Fetch it at ${at}` };
  if (!room) return { text: `${said}\nNot shown: one read hands over ${PICTURES_PER_READ} pictures. Read it again by itself.` };
  const bytes = await ctx.blob.get(row.blob_key);
  if (!bytes) throw new HttpError(404, 'the file is gone from the store');
  return { text: `${said}, below`, image: { data: Buffer.from(bytes).toString('base64'), mimeType: row.content_type } };
}
