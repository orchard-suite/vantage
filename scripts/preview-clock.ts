/** Puts the preview hub on the clock its database stands on (`packages/hub/src/db/test-clock.ts`), before anything reads the time. */
import { moveDate, trueNow, type Clock } from '../packages/film/src/clock.ts';
import type { Db } from '../packages/hub/src/db/db.ts';
import { ownClock, setClock } from '../packages/hub/src/db/test-clock.ts';

/** The bytes a new id asks for. */
const ULID_BYTES = 16;
const clock = ownClock();
const put = clock && moveDate(clock);
if (clock) sameChance();

/**
 * Gives this process the same chance on every run: an id, a token, and all
 * that sorts or is drawn by one, come out as they did last time. Each length
 * has a line of its own, so one more session id moves no token. The preview
 * alone does this, on this machine, where nothing it makes is a secret.
 */
function sameChance(): void {
  const drawn = new Map<number, number>();
  const fill = <T extends ArrayBufferView | null>(into: T): T => {
    if (!into) return into;
    const bytes = new Uint8Array(into.buffer, into.byteOffset, into.byteLength);
    const n = (drawn.get(bytes.length) ?? 0) + 1;
    drawn.set(bytes.length, n);
    let seed = (bytes.length * 2_654_435_761 + n) >>> 0;
    for (let i = 0; i < bytes.length; i++) {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let x = Math.imul(seed ^ (seed >>> 15), seed | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      bytes[i] = (x ^ (x >>> 14)) >>> 24;
    }
    // An id's chance (ulid.ts) starts with a count, so two made in one millisecond sort as they were made.
    if (bytes.length === ULID_BYTES) for (let i = 0; i < 4; i++) bytes[i] = (n >>> (15 - i * 5)) & 31;
    return into;
  };
  crypto.getRandomValues = fill;
  crypto.randomUUID = () => {
    const hex = Buffer.from(fill(new Uint8Array(17))).toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
}
/**
 * Stands the preview nearly still once it is seeded, no earlier than
 * `stand.at`: a picture taken first and one taken last then show the same
 * time, however long the seeding and the taking took. It still runs,
 * slowly, so what is written later is later.
 */
export async function standAt(db: Db, stand: Omit<Clock, 'from'>): Promise<void> {
  if (!put) throw new Error('only a clock of its own can be made to stand');
  const still = { at: Math.max(stand.at, Date.now()), from: trueNow(), slow: stand.slow };
  put(still);
  await setClock(db, still);
}
