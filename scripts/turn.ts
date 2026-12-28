/**
 * The landing line: runs a command when this machine's turn for it comes,
 * one at a time, first come, first served, from every checkout. `make land`
 * runs through it whole, from its merge with main to its push: a landing
 * that merged first and then waited would check a main that has moved, and
 * would check again. `make check` by itself waits in it too, and inside a
 * landing's turn it runs at once. So a landing has the build, the
 * typecheck, and the tests to itself, ends in the time its own work takes,
 * and the next one starts. A test run that names no file is as big as a
 * landing's, so `test.ts` waits in the line for it too.
 *
 *   bun scripts/turn.ts <command> [arguments]
 *
 * A run whose process is gone loses its place. On a CI runner the command
 * runs at once: nothing else is there.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Slots } from './test-slots.ts';

/** Where the machine's lanes keep who holds them and who waits. */
export const LANES = join(homedir(), '.cache', 'vantage', 'lanes');
/** The landing line's one place. */
export const LANDING = { dir: join(LANES, 'landing'), size: 1 } as const;
/** The places every run of named test files on the machine shares, one for each. */
export const QUICK = { dir: join(LANES, 'quick'), size: 4 } as const;
/** Set for what runs in a landing's turn, whose test processes need no place of their own. */
export const IN_TURN = 'VANTAGE_LANDING_TURN';

if (import.meta.main) process.exit(await main(process.argv.slice(2)));

async function main(command: readonly string[]): Promise<number> {
  if (!command.length) throw new Error('usage: bun scripts/turn.ts <command> [arguments]');
  let child: Bun.Subprocess | undefined;
  const line = landingLine();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      child?.kill(signal);
      line?.close();
      process.exit(130);
    });
  }
  if (line) await itsTurn(line);
  child = Bun.spawn([...command], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, [IN_TURN]: '1' } });
  const code = await child.exited;
  line?.close();
  return code;
}

/** A place in the landing line, or none for what runs in a turn already and on a CI runner. */
export function landingLine(): Slots | undefined {
  return process.env.CI || process.env[IN_TURN] ? undefined : new Slots(LANDING.dir, LANDING.size, { pollMs: 250, onPlace });
}

/** Waits until the line comes to this run. */
export async function itsTurn(line: Slots): Promise<void> {
  const asked = performance.now();
  await line.take();
  console.error(`landing line: this run's turn, after ${Math.round((performance.now() - asked) / 1000)} s`);
}

function onPlace(ahead: number): void {
  console.error(`landing line: ${ahead} ahead of this run; it starts by itself when they end. Leave it running: a new start goes to the back.`);
}
