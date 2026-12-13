/**
 * A person's photo from their identity provider, drawn in every face a page
 * shows them by. Entra keeps it on Graph; each sign-in reads it again with
 * the person's own token (User.Read), so a photo they change or take away
 * follows them at their next sign-in. The bytes sit in the blob store under
 * their hash, and the person's row names that hash, so a photo's address
 * never changes and a browser keeps it for good. A person with no photo, or
 * one whose provider keeps none, is drawn by their initials.
 */
import { createHash } from 'node:crypto';
import type { BlobStore } from '../blob/blob.ts';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';

/** A photo's bytes and their type. */
export interface Photo {
  readonly type: PhotoType;
  readonly bytes: Uint8Array;
}

/** The picture types a photo is kept in, by the name's extension. */
const TYPES = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' } as const;
type PhotoExt = keyof typeof TYPES;
export type PhotoType = (typeof TYPES)[PhotoExt];

/** The largest photo the hub keeps; Graph's largest is well under it. */
export const PHOTO_MAX_BYTES = 1_000_000;
/** How long a sign-in waits on Graph for a photo before it goes on without one. */
const PHOTO_WAIT_MS = 4_000;
const GRAPH = 'https://graph.microsoft.com/v1.0/me';
/** The size Graph keeps that fills the largest face at twice its pixels, then the photo as it was given. */
const SIZES = ['/photos/120x120/$value', '/photo/$value'] as const;

/** Whether an issuer is Entra's, whose sign-in can read the person's photo on Graph. */
export const isEntra = (issuer: string): boolean => new URL(issuer).host === 'login.microsoftonline.com';

/** The scope a sign-in adds to read the person's own photo: Graph's User.Read. */
export const PHOTO_SCOPE = 'User.Read';

const typeOf = (header: string | null): PhotoType | undefined => {
  const t = header?.split(';')[0]?.trim().toLowerCase();
  return Object.values(TYPES).find((v) => v === t);
};
const extOf = (type: PhotoType): PhotoExt => (Object.keys(TYPES) as PhotoExt[]).find((k) => TYPES[k] === type)!;

/**
 * The person's photo on Graph, read with their own access token: the photo,
 * null when they keep none, or undefined when Graph could not be read, so a
 * photo kept already stays.
 */
export async function readGraphPhoto(token: string, log: Logger, fetcher: typeof fetch = fetch): Promise<Photo | null | undefined> {
  try {
    for (const size of SIZES) {
      const got = await fetcher(`${GRAPH}${size}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(PHOTO_WAIT_MS) });
      if (got.status === 404) continue;
      if (!got.ok) {
        log.warn('photo.read', { outcome: 'refused', status: got.status });
        return undefined;
      }
      const type = typeOf(got.headers.get('content-type'));
      const bytes = new Uint8Array(await got.arrayBuffer());
      if (!type || !bytes.length || bytes.length > PHOTO_MAX_BYTES) {
        log.warn('photo.read', { outcome: 'unusable', type: got.headers.get('content-type'), bytes: bytes.length });
        return undefined;
      }
      log.info('photo.read', { outcome: 'found', size, bytes: bytes.length });
      return { type, bytes };
    }
    log.info('photo.read', { outcome: 'none' });
    return null;
  } catch (err) {
    log.warn('photo.read', { outcome: 'unreachable', error: err as Error });
    return undefined;
  }
}

const keyOf = (orgId: string, name: string): string => `photos/${orgId}/${name}`;

/** A photo's name: its hash and its extension, the address it is served at. */
export const photoName = (p: Photo): string => `${createHash('sha256').update(p.bytes).digest('hex').slice(0, 32)}.${extOf(p.type)}`;

/** Keeps a person's photo, or takes it away when they keep none; a photo no one names any more leaves the store. */
export async function savePhoto(db: Db, blob: BlobStore, log: Logger, at: { readonly orgId: string; readonly userId: string }, photo: Photo | null): Promise<void> {
  const name = photo ? photoName(photo) : null;
  const before = (await db.query<{ photo: string | null }>('select photo from users where id = $1', [at.userId]))[0]?.photo ?? null;
  if (before === name) return;
  if (photo && name && (await blob.size(keyOf(at.orgId, name))) === undefined) await blob.put(keyOf(at.orgId, name), photo.bytes, photo.type);
  await db.query('update users set photo = $2 where id = $1', [at.userId, name]);
  log.info('photo.saved', { userId: at.userId, kept: name !== null });
  if (before && !(await db.query('select 1 from users where org_id = $1 and photo = $2 limit 1', [at.orgId, before])).length) await blob.delete(keyOf(at.orgId, before));
}

/** A photo's name as the hub and the front door both give it. */
const NAME = /^[0-9a-f]{32}\.([a-z]+)$/;
/** How long a photo the front door named but could not give waits before the hub asks again. */
const DOOR_RETRY_MS = 10 * 60_000;

/**
 * The photo the front door names for a person signed in through it, from
 * where it serves them: the photo, null when the name is empty (they keep
 * none), or undefined when it could not be read or is not what its name,
 * a hash of its bytes, says it is.
 */
export async function readDoorPhoto(base: string, name: string, log: Logger, fetcher: typeof fetch = fetch): Promise<Photo | null | undefined> {
  if (!name) return null;
  const ext = NAME.exec(name)?.[1];
  if (!ext || !(ext in TYPES)) {
    log.warn('photo.read', { source: 'door', outcome: 'unusable', reason: 'name' });
    return undefined;
  }
  try {
    const got = await fetcher(`${base.replace(/\/$/, '')}/${name}`, { signal: AbortSignal.timeout(PHOTO_WAIT_MS) });
    if (!got.ok) {
      log.warn('photo.read', { source: 'door', outcome: 'refused', status: got.status });
      return undefined;
    }
    const photo: Photo = { type: TYPES[ext as PhotoExt], bytes: new Uint8Array(await got.arrayBuffer()) };
    if (!photo.bytes.length || photo.bytes.length > PHOTO_MAX_BYTES || photoName(photo) !== name) {
      log.warn('photo.read', { source: 'door', outcome: 'unusable', bytes: photo.bytes.length });
      return undefined;
    }
    log.info('photo.read', { source: 'door', outcome: 'found', bytes: photo.bytes.length });
    return photo;
  } catch (err) {
    log.warn('photo.read', { source: 'door', outcome: 'unreachable', error: err as Error });
    return undefined;
  }
}

/** Each person's door photo being read now, and when one the door could not give was last asked for, by person and name. */
const reading = new Set<string>();
const missed = new Map<string, number>();

/** Keeps the photo the front door names for a person, off the request's path: once at a time, and a photo it could not give not again for a while. */
export function followDoorPhoto(db: Db, blob: BlobStore, log: Logger, base: string, at: { readonly orgId: string; readonly userId: string }, name: string, fetcher: typeof fetch = fetch): Promise<void> {
  const key = `${at.userId}/${name}`;
  if (reading.has(key) || Date.now() - (missed.get(key) ?? 0) < DOOR_RETRY_MS) return Promise.resolve();
  reading.add(key);
  return readDoorPhoto(base, name, log, fetcher)
    .then(async (photo) => {
      if (photo === undefined) missed.set(key, Date.now());
      else await savePhoto(db, blob, log, at, photo);
    })
    .catch((err: unknown) => log.warn('photo.save.failed', { error: err as Error }))
    .finally(() => reading.delete(key));
}

/** A photo someone in the organization keeps, by its name; undefined for one no one keeps. */
export async function readPhoto(db: Db, blob: BlobStore, orgId: string, name: string): Promise<Photo | undefined> {
  const ext = NAME.exec(name)?.[1];
  if (!ext || !(ext in TYPES)) return undefined;
  if (!(await db.query('select 1 from users where org_id = $1 and photo = $2 limit 1', [orgId, name])).length) return undefined;
  const bytes = await blob.get(keyOf(orgId, name));
  return bytes ? { type: TYPES[ext as PhotoExt], bytes } : undefined;
}

/** Where a page fetches a photo by its name. */
export const photoPath = (name: string): string => `/people/photos/${name}`;
