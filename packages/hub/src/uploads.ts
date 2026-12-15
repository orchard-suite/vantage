/**
 * Upload addresses: how an agent with a shell and no bridge sends a file of
 * real size. A path sent where the hub wants a file's bytes is refused with
 * a one-time address: the agent's shell PUTs the file there, and the next
 * write names it as `upload:<id>` in place of the bytes. The address is
 * signed, holds one file of at most the file limit, reaches only its own
 * organization, and lasts an hour; the cleanup drops what outlived it.
 */
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { capped, TooLarge } from './blob/blob.ts';
import { hmac, hmacVerify, randomId } from './crypto.ts';
import { badRequest, HttpError } from './http.ts';
import { ASSET_LIMITS } from './documents/assets.ts';

/** How long an upload address takes a file, and how long the file waits for the write that names it. */
export const UPLOAD_SECONDS = 3600;

const ID = /^(\d{10})-[A-Za-z0-9_-]{16}$/;
/** What a write sends for a file that went by upload. */
export const UPLOAD_REF = /^upload:(\d{10}-[A-Za-z0-9_-]{16})$/;
/** One line that begins as a path on a disk does. */
export const DISK_PATH = /^(~|\/|[A-Za-z]:\\|file:)[^\n]*$/;

const keyOf = (orgId: string, id: string): string => `uploads/${orgId}/${id}`;
const signed = (orgId: string, id: string): string => `upload:${orgId}.${id}`;

/** A new address for one file. */
export async function newUpload(ctx: Pick<AppContext, 'config'>, orgId: string, now = Date.now()): Promise<{ id: string; url: string }> {
  const id = `${Math.floor(now / 1000) + UPLOAD_SECONDS}-${randomId(12)}`;
  const sig = await hmac(ctx.config.SESSION_SECRET, signed(orgId, id));
  return { id, url: `${ctx.config.PUBLIC_URL}/api/v1/uploads/${orgId}.${id}.${sig}` };
}

/** The refusal for a path sent in place of a file: a fresh address, and the one command that sends the file there. */
export async function pathRefusal(ctx: Pick<AppContext, 'config'>, p: Pick<Principal, 'orgId'>, name: string, path: string): Promise<HttpError> {
  const up = await newUpload(ctx, p.orgId);
  const quoted = `'${path.replace(/^file:\/\//, '').replace(/'/g, `'\\''`)}'`;
  return badRequest(
    `${name} was not stored: what was sent for it is a path (${path.slice(0, 80)}), and the hub cannot read your disk. Send the file from your shell, then send upload:${up.id} in place of the path:\n  curl -sSf -T ${quoted} '${up.url}'\nThe address takes one file of up to ${ASSET_LIMITS.fileBytes / 1_000_000} MB, for an hour (guide#files-on-a-direct-connection)`,
  );
}

/** The bytes a write names by `upload:<id>`, from the caller's own organization. */
export async function takeUpload(ctx: Pick<AppContext, 'blob'>, orgId: string, id: string): Promise<Uint8Array> {
  const bytes = await ctx.blob.get(keyOf(orgId, id));
  if (!bytes) throw badRequest(`upload:${id} holds no file: send the file to its address first, within the hour it lasts, or send the path again for a new address`);
  return bytes;
}

/** Stores the body PUT to an upload address. Refuses a bad or lapsed signature, a second file, and one over the limit. */
export async function receiveUpload(ctx: Pick<AppContext, 'config' | 'blob' | 'log'>, token: string, body: ReadableStream<Uint8Array> | null, length: number, now = Date.now()): Promise<{ id: string; bytes: number }> {
  const [orgId, id, sig] = token.split('.');
  const m = id ? ID.exec(id) : null;
  if (!orgId || !id || !sig || !m || !/^[\w-]{1,64}$/.test(orgId) || !(await hmacVerify(ctx.config.SESSION_SECRET, signed(orgId, id), sig))) throw new HttpError(404, 'no such upload address');
  if (Number(m[1]) * 1000 < now) throw new HttpError(410, 'this upload address lapsed; send the path in your write again for a new one');
  const key = keyOf(orgId, id);
  if ((await ctx.blob.size(key)) !== undefined) throw new HttpError(409, `this address already holds a file; send upload:${id} in your write, or send the path again for a new address`);
  const max = ASSET_LIMITS.fileBytes;
  if (length > max) throw new HttpError(413, `a file is at most ${max} bytes`);
  const bytes = await ctx.blob.putStream(key, capped(body ?? new Blob([]).stream(), max), 'application/octet-stream').catch((err: unknown) => {
    throw err instanceof TooLarge ? new HttpError(413, `a file is at most ${max} bytes`) : err;
  });
  ctx.log.info('upload.stored', { orgId, id, bytes });
  return { id, bytes };
}

/** Drops the uploads of an organization whose hour is past; answers how many. */
export async function dropLapsedUploads(ctx: Pick<AppContext, 'blob' | 'log'>, orgId: string, now = Date.now()): Promise<number> {
  let removed = 0;
  for (const key of await ctx.blob.list(`uploads/${orgId}/`)) {
    const m = ID.exec(key.slice(key.lastIndexOf('/') + 1));
    if (m && Number(m[1]) * 1000 >= now) continue;
    await ctx.blob.delete(key);
    removed++;
  }
  if (removed) ctx.log.info('gc.uploads.removed', { orgId, removed });
  return removed;
}
