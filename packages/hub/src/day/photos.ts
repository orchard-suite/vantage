/**
 * Colleagues' photos for the day's mail (VAN-3157), read as the person
 * through their own reads at the gate, one session for every photo asked
 * for, and kept with the hub's copy of their day (VAN-3192): the worker
 * reads the faces a day names, so the page answers from the copy.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { endLive, openLive } from '../live/session.ts';
import { productReads, SignIn } from './read.ts';
import { GRAPH } from './sources/microsoft.ts';
import { keepFaces, keptFaces } from './copy.ts';

/** The most photos one read asks for. */
export const PHOTOS_AT_ONCE = 40;
/** A directory id, as Graph writes one. */
const ID = /^[0-9a-f-]{36}$/i;

/** The ids a page asks about, checked; a bad one is refused before any call. */
export function photoIds(asked: string | undefined): string[] {
  const ids = [...new Set((asked ?? '').split(',').map((s) => s.trim()).filter(Boolean))];
  if (!ids.length) throw badRequest('ids names the people, by the photo ids the day hands out');
  if (ids.length > PHOTOS_AT_ONCE) throw badRequest(`at most ${PHOTOS_AT_ONCE} photos at once`);
  const bad = ids.find((id) => !ID.test(id));
  if (bad) throw badRequest(`${bad} is not a photo id the day hands out`);
  return ids;
}

/** Each person's photo as a data URL, or null when they have none or it cannot be read. */
export async function readPhotos(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<Record<string, string | null>> {
  const opened = await openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId: p.conversation });
  if (!opened) throw new HttpError(409, 'no tools of yours read the directory');
  if ('failed' in opened) throw new HttpError(503, `your tools could not be reached: ${opened.failed}`);
  try {
    const call = productReads(ctx, p, opened.open, 'photos')(GRAPH);
    if (!call) throw new HttpError(409, 'no tools of yours read the directory');
    const got = await Promise.all(
      ids.map(async (id) => {
        const a = await call(`/v1.0/users/${id}/photos/48x48/$value`, undefined, 'file').catch((err: unknown) => {
          if (err instanceof SignIn) throw err;
          return undefined;
        });
        const image = a && a.status < 300 && a.file?.type.startsWith('image/') ? `data:${a.file.type};base64,${a.file.data}` : null;
        return [id, image] as const;
      }),
    );
    ctx.log.child({ task: 'day.photos', userId: p.userId }).info('day.photos.read', { asked: ids.length, found: got.filter(([, i]) => i).length });
    return Object.fromEntries(got);
  } catch (err) {
    if (err instanceof SignIn) throw new HttpError(403, 'sign in for your tools once first');
    throw err;
  } finally {
    await endLive(ctx, p.orgId, opened.open.id);
  }
}

/** Each person's photo from the copy, any it lacks read now and kept; a view keeps nothing. */
export async function photosOf(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<Record<string, string | null>> {
  const kept = await keptFaces(ctx.db, p, ids);
  const missing = ids.filter((id) => !kept.has(id));
  const read = missing.length ? await readPhotos(ctx, p, missing) : {};
  await keepFaces(ctx.db, p, read);
  return Object.fromEntries(ids.map((id) => [id, kept.has(id) ? kept.get(id)! : (read[id] ?? null)]));
}
