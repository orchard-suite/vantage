/**
 * Keeps this machine's test runs off its cores while the bench measures.
 * Every `bun run test`, from any checkout, shares one lane of places, and
 * every landing's check waits in another (scripts/turn.ts). The bench takes
 * the places of both as they come free and holds them for the minute or two
 * it times the hub, so a test run waits a moment in place of slowing what
 * is timed.
 */
import { Slots } from '../test-slots.ts';
import { LANDING, QUICK } from '../turn.ts';

/** The longest a run waits for tests and a landing to end; past it, it starts beside those left, and its room line says what other programs used. */
const WAIT_MS = 60_000;

export interface Quiet {
  /** Resolves once this run holds every place, or has waited long enough. */
  readonly ready: Promise<void>;
  /** Gives the places back. */
  end(): void;
}

/** Starts taking the places, so the wait passes while the run's hub starts. */
export function quiet(log: (line: string) => void): Quiet {
  let ended = false;
  const lanes = [take(QUICK, 'test runs are'), take(LANDING, 'a landing is')];
  const ready = Promise.race([Promise.all(lanes.map((l) => l.all)), Bun.sleep(WAIT_MS)]).then(() => {
    const [tests, landing] = lanes.map((l) => l.left());
    log(!tests && !landing ? 'quiet: no test runs beside this run' : `quiet: ${tests} test processes and ${landing} landings still run beside this run`);
  });
  return {
    ready,
    end: () => {
      ended = true;
      for (const lane of lanes) lane.slots.close();
    },
  };

  function take({ dir, size }: typeof QUICK | typeof LANDING, who: string): { slots: Slots; all: Promise<unknown>; left: () => number } {
    const slots = new Slots(dir, size, { onWait: () => log(`quiet: ${who} at work on this machine; the bench waits its turn, up to ${WAIT_MS / 1000} s`) });
    let held = 0;
    // A place that comes once the run has ended goes straight back.
    const one = async (): Promise<void> => {
      const slot = await slots.take();
      if (ended) slots.give(slot);
      else held++;
    };
    return { slots, all: Promise.all(Array.from({ length: size }, one)), left: () => size - held };
  }
}
