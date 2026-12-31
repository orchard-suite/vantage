/** Puts the preview hub on the clock its database stands on (`packages/hub/src/db/test-clock.ts`), before anything reads the time. */
import { moveDate, trueNow, type Clock } from '../packages/film/src/clock.ts';
import type { Db } from '../packages/hub/src/db/db.ts';
import { ownClock, setClock } from '../packages/hub/src/db/test-clock.ts';

const clock = ownClock();
const put = clock && moveDate(clock);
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
