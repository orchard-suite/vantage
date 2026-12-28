/**
 * Keeps this machine's tests and landings off its cores while the bench
 * works, and the bench off theirs. A run waits its turn in the landing line
 * like any landing, however long that is (scripts/turn.ts), then takes the
 * places every other test run shares as they come free, and only then
 * starts its database and its hub. So nothing is ever measured beside a
 * landing, and no test run waits behind a bench that waits itself.
 */
import { Slots, type SlotOptions } from '../test-slots.ts';
import { LANDING, QUICK } from '../turn.ts';

export interface Quiet {
  /** Gives the places back. */
  end(): void;
}

/** Answers once this run holds the landing line's place and every test run's. */
export async function quiet(log: (line: string) => void): Promise<Quiet> {
  const landing = await all(LANDING, { onPlace: (ahead) => log(`quiet: ${ahead} ahead of this run in the landing line; it starts by itself when they end`) });
  const tests = await all(QUICK, { onWait: () => log('quiet: this run\'s turn; it starts when the test runs at work end') });
  log('quiet: no landing and no test run beside this run');
  return {
    end: () => {
      tests.close();
      landing.close();
    },
  };
}

/** Takes every place of a lane. */
async function all({ dir, size }: typeof LANDING | typeof QUICK, options: SlotOptions): Promise<Slots> {
  const slots = new Slots(dir, size, options);
  await Promise.all(Array.from({ length: size }, () => slots.take()));
  return slots;
}
