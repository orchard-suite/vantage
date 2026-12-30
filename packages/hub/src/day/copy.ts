/**
 * The hub's copy of each person's day from their own tools (VAN-3192):
 * each live source's activity and gap, as the worker last read it as the
 * person, kept in Postgres so Today answers from it at once and a rollout
 * keeps it. A view as the person reads it and writes nothing (VAN-2036).
 * The worker's pass that reads it again is `refresh.ts`.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import type { Principal } from '../auth/principal.ts';
import type { Activity, SourceGap } from './activity.ts';
import type { Line } from './phone.ts';

/** A day someone asked for in the last half hour is read again once its copy is a minute old. */
export const FRESH_MS = 60_000;
export const LOOKING_MS = 30 * 60_000;
/** Today, for everyone who opened Today in the last thirty days, is read again every ten minutes, so their first look of the day answers from the copy, after a weekend or a holiday too. */
export const WARM_MS = 10 * 60_000;
export const WARM_DAYS = 30;
/** The days a copy keeps. */
export const KEEP_DAYS = 14;
/** A face is read again after a week. */
export const FACE_MS = 7 * 24 * 3_600_000;

/** What one live source said for the day. */
export interface LiveRead {
  readonly source: string;
  readonly activity: readonly Activity[];
  readonly gap?: SourceGap;
  readonly signIn?: string;
  readonly lines?: readonly Line[];
}

export interface DayCopy {
  readonly reads: readonly LiveRead[];
  /** When the worker, or the person's own first read, last read it. */
  readonly at: Date;
}

/** The person's copy of a day, if one was read. */
export async function copyOf(db: Db, p: Principal, day: string): Promise<DayCopy | undefined> {
  const r = await maybe<{ reads: LiveRead[]; read_at: Date }>(db, 'select reads, read_at from day_copies where user_id = $1 and org_id = $2 and day = $3', [p.userId, p.orgId, day]);
  return r && r.reads.length ? { reads: r.reads, at: r.read_at } : undefined;
}

/** The person asked for the day: the worker keeps it fresh while they look. A view is not the person, and marks nothing. */
export async function wantCopy(db: Db, p: Principal, day: string): Promise<void> {
  if (p.viewAs) return;
  const marked = await db.query(`update day_copies set wanted_at = now() where user_id = $1 and day = $2 and (wanted_at is null or wanted_at < now() - interval '30 seconds') returning 1`, [p.userId, day]);
  // The worker's pass rests until a day is wanted or its time comes.
  if (marked.length) db.tell(WORK_CHANNEL, 'copy');
}

/** Keeps what the live sources said for the day, as the person; a view keeps nothing. A source that failed keeps what it last read, so a product that did not answer never empties a day. */
export async function keepCopy(db: Db, p: Principal, day: string, read: readonly LiveRead[], wanted: boolean): Promise<void> {
  if (p.viewAs) return;
  const was = read.some((r) => r.gap === 'failed') ? await copyOf(db, p, day) : undefined;
  const reads = read.map((r) => (r.gap === 'failed' && was?.reads.find((w) => w.source === r.source && !w.gap)) || r);
  await db.query(
    `insert into day_copies (org_id, user_id, day, reads, read_at, wanted_at) values ($1, $2, $3, $4, now(), case when $5 then now() end)
       on conflict (user_id, day) do update set reads = excluded.reads, read_at = now(), taken_until = null, wanted_at = coalesce(excluded.wanted_at, day_copies.wanted_at)`,
    [p.orgId, p.userId, day, JSON.stringify(reads), wanted],
  );
  if (wanted) db.tell(WORK_CHANNEL, 'copy');
}

/** The faces the person's reads found, each a data URL or null; an id not read in the last week is left out. */
export async function keptFaces(db: Db, p: Principal, ids: readonly string[]): Promise<Map<string, string | null>> {
  const rows = await db.query<{ photo_id: string; image: string | null }>(
    `select photo_id, image from day_photos where user_id = $1 and org_id = $2 and photo_id = any($3) and read_at > now() - make_interval(secs => $4)`,
    [p.userId, p.orgId, ids, FACE_MS / 1000],
  );
  return new Map(rows.map((r) => [r.photo_id, r.image]));
}

/** Keeps faces read as the person; a view keeps nothing. */
export async function keepFaces(db: Db, p: Principal, faces: Readonly<Record<string, string | null>>): Promise<void> {
  const ids = Object.keys(faces);
  if (p.viewAs || !ids.length) return;
  await db.query(
    `insert into day_photos (org_id, user_id, photo_id, image) select $1, $2, id, image from unnest($3::text[], $4::text[]) as f(id, image)
       on conflict (user_id, photo_id) do update set image = excluded.image, read_at = now()`,
    [p.orgId, p.userId, ids, ids.map((id) => faces[id] ?? null)],
  );
}

/** Forgets every copy and face an organization holds: a switch of a person's tools went off, so what they read may no longer be the hub's to keep. */
export async function dropCopies(db: Db, orgId: string): Promise<void> {
  await db.query('delete from day_copies where org_id = $1', [orgId]);
  await db.query('delete from day_photos where org_id = $1', [orgId]);
}
