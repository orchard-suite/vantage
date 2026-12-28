/**
 * The landing line: runs a command when this machine's turn for a check
 * comes, one at a time, first come, first served, from every checkout.
 * `make check` runs through it, so a landing has the build, the typecheck,
 * and the tests to itself, ends in the time its own work takes, and the
 * next one starts. A few landings at once would share the cores and the
 * memory, and all of them would end late.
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
/** The places every other test run on the machine shares, one for each test process. */
export const QUICK = { dir: join(LANES, 'quick'), size: 4 } as const;
/** Set for what runs in a landing's turn, whose test processes need no place of their own. */
export const IN_TURN = 'VANTAGE_LANDING_TURN';

if (import.meta.main) process.exit(await main(process.argv.slice(2)));

async function main(command: readonly string[]): Promise<number> {
  if (!command.length) throw new Error('usage: bun scripts/turn.ts <command> [arguments]');
  let child: Bun.Subprocess | undefined;
  const line = process.env.CI || process.env[IN_TURN] ? undefined : new Slots(LANDING.dir, LANDING.size, { pollMs: 250, onPlace });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      child?.kill(signal);
      line?.close();
      process.exit(130);
    });
  }
  const asked = performance.now();
  await line?.take();
  if (line) console.error(`landing line: this check's turn, after ${Math.round((performance.now() - asked) / 1000)} s`);
  child = Bun.spawn([...command], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, [IN_TURN]: '1' } });
  const code = await child.exited;
  line?.close();
  return code;
}

function onPlace(ahead: number): void {
  console.error(`landing line: ${ahead} ahead of this check; it starts by itself when they end. Leave it running: a new start goes to the back.`);
}
