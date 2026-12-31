/**
 * The one guard for a secret short enough to guess: a guest link's
 * passcode, and the code a device shows. Every try is counted in the
 * database before it is judged, so a thousand tries sent at once are
 * counted as a thousand, by every pod together. After a few wrong ones each
 * next try waits, twice as long every time. A new short secret takes a door
 * here; it never judges a try by itself.
 */
import { maybe, type Db } from '../db/db.ts';

export type GuessDoor = 'passcode' | 'device_code';

/** Wrong tries in a row before the first wait. */
export const FREE_TRIES = 5;
/** The longest wait between two tries. */
const LONGEST_MINUTES = 60;

export interface Guess {
  readonly verdict: 'right' | 'wrong' | 'wait';
  /** Seconds until the next try is judged; 0 when it may be made now. */
  readonly wait: number;
  /** Wrong tries in all, this one among them. */
  readonly total: number;
}

/** Judges one try at a door, unless its subject must still wait. The subject is what is being guessed (a link), or who guesses where the secret is anyone's (a person). */
export async function guess(db: Db, door: GuessDoor, subject: string, judge: () => Promise<boolean>): Promise<Guess> {
  const counted = await maybe<{ total: number; wait: number }>(
    db,
    `insert into guess_counts as g (door, subject, run, total) values ($1, $2, 1, 1)
     on conflict (door, subject) do update set run = g.run + 1, total = g.total + 1, last_at = now(),
       wait_until = case when g.run + 1 >= $3 then now() + make_interval(mins => least($4, power(2, least(g.run + 1 - $3, 10)))::int) end
      where g.wait_until is null or g.wait_until <= now()
     returning total, coalesce(ceil(extract(epoch from wait_until - now())), 0)::int as wait`,
    [door, subject, FREE_TRIES, LONGEST_MINUTES],
  );
  if (!counted) {
    const row = await maybe<{ total: number; wait: number }>(db, 'select total, greatest(ceil(extract(epoch from wait_until - now())), 1)::int as wait from guess_counts where door = $1 and subject = $2', [door, subject]);
    return { verdict: 'wait', wait: row?.wait ?? 1, total: row?.total ?? 0 };
  }
  if (!(await judge())) return { verdict: 'wrong', wait: counted.wait, total: counted.total };
  await db.query('update guess_counts set run = 0, total = total - 1, wait_until = null where door = $1 and subject = $2', [door, subject]);
  return { verdict: 'right', wait: 0, total: counted.total - 1 };
}

/** A wait in the words a person reads. */
export const waitWords = (seconds: number): string => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes === 1 ? 'a minute' : `${minutes} minutes`;
};

/** Forgets what nobody tried in a month, except a link's count, which goes with its link. */
export async function pruneGuesses(db: Db): Promise<number> {
  const rows = await db.query(
    `delete from guess_counts g where last_at < now() - interval '30 days'
       and not (g.door = 'passcode' and exists (select 1 from guest_links l where l.id = g.subject and l.revoked_at is null and l.expires_at > now())) returning subject`,
  );
  return rows.length;
}
