/**
 * Keeps this machine's test runs off its cores while the bench measures.
 * Every `bun run test`, from any checkout, shares one pool of processes
 * (scripts/test-slots.ts); the bench takes the pool's places as they come
 * free and holds them for the minute or two it times the hub, so a test
 * run waits a moment in place of slowing what is timed.
 */
import { availableParallelism, homedir } from 'node:os';
import { join } from 'node:path';
import { Slots } from '../test-slots.ts';

/** The longest a run waits for test processes to end; past it, it starts beside those left, and its room line says what other programs used. */
const WAIT_MS = 60_000;

export interface Quiet {
  /** Resolves once this run holds every place, or has waited long enough. */
  readonly ready: Promise<void>;
  /** Gives the places back. */
  end(): void;
}

/** Starts taking the places, so the wait passes while the run's hub starts. */
export function quiet(log: (line: string) => void): Quiet {
  const size = availableParallelism();
  const slots = new Slots(join(homedir(), '.cache', 'vantage', 'test-slots'), size, { whole: true, onWait: () => log('quiet: test runs are at work on this machine; their places are taken as they end') });
  let held = 0;
  const all = Promise.all(Array.from({ length: size }, () => slots.take().then(() => held++)));
  const ready = Promise.race([all, Bun.sleep(WAIT_MS)]).then(() => log(held === size ? 'quiet: no test runs beside this run' : `quiet: ${size - held} of ${size} test processes still run beside this run`));
  return { ready, end: () => slots.close() };
}
