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
 * Main moves while a landing waits. Each time it does, and once more when
 * its turn comes, the line looks whether the branch still merges. One that
 * does not leaves at once and says which files to settle, rather than wait
 * for a turn it would lose, and keeps its place for when it comes back.
 *
 *   bun scripts/turn.ts <command> [arguments]
 *
 * A run whose process is gone loses its place. On a CI runner the command
 * runs at once: nothing else is there.
 */
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
/** How long a landing that left the line to merge main keeps its place. */
const KEEPS_MS = 30 * 60_000;

if (import.meta.main) process.exit(await main(process.argv.slice(2)));

async function main(command: readonly string[]): Promise<number> {
  if (!command.length) throw new Error('usage: bun scripts/turn.ts <command> [arguments]');
  let child: Bun.Subprocess | undefined;
  const branch = landed(command);
  const since = (branch !== undefined && placeOf(branch)) || Date.now();
  let look = Promise.resolve();
  /** Leaves the line when the branch no longer merges with main. */
  const check = (): Promise<void> =>
    (look = look.then(async () => {
      const files = branch === undefined || !line ? [] : await conflicts(branch);
      if (!files.length) return;
      writeFileSync(keptAt(branch!), String(since));
      line?.close();
      console.error(`landing line: main now changes what ${branch} changes, in ${files.join(', ')}. It left the line. Merge origin/main into ${branch}, settle those files, and run make land again within ${KEEPS_MS / 60_000} minutes: it keeps its place.`);
      process.exit(1);
    }));
  const line = landingLine({ since, onAhead: () => void check() });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      child?.kill(signal);
      line?.close();
      process.exit(130);
    });
  }
  if (line) await itsTurn(line);
  await check();
  child = Bun.spawn([...command], { stdio: ['inherit', 'inherit', 'inherit'], env: { ...process.env, [IN_TURN]: '1' } });
  const code = await child.exited;
  line?.close();
  return code;
}

/** A place in the landing line, or none for what runs in a turn already and on a CI runner. */
export function landingLine(o: { readonly since?: number; readonly onAhead?: () => void } = {}): Slots | undefined {
  if (process.env.CI || process.env[IN_TURN]) return undefined;
  const onPlace = (ahead: number): void => {
    console.error(`landing line: ${ahead} ahead of this run; it starts by itself when they end. Leave it running: a new start goes to the back.`);
    o.onAhead?.();
  };
  return new Slots(LANDING.dir, LANDING.size, { pollMs: 250, onPlace, ...(o.since === undefined ? {} : { since: o.since }) });
}

/** Waits until the line comes to this run. */
export async function itsTurn(line: Slots): Promise<void> {
  const asked = performance.now();
  await line.take();
  console.error(`landing line: this run's turn, after ${Math.round((performance.now() - asked) / 1000)} s`);
}

/** The branch a command lands, when it names one. */
function landed(command: readonly string[]): string | undefined {
  return command[0] === 'release-damnit' && command[1] === 'land' ? command[2] : undefined;
}

/** The files that keep `branch` from merging with the newest main: none when it merges, and none when git cannot say, for the landing itself says it better. */
async function conflicts(branch: string): Promise<string[]> {
  const git = async (...args: string[]): Promise<{ code: number; out: string }> => {
    const p = Bun.spawn(['git', ...args], { stdout: 'pipe', stderr: 'ignore' });
    const [out, code] = await Promise.all([new Response(p.stdout).text(), p.exited]);
    return { code, out };
  };
  await git('fetch', '--quiet', 'origin', 'main');
  const merge = await git('merge-tree', '--write-tree', '--name-only', '--no-messages', 'origin/main', branch);
  return merge.code === 1 ? merge.out.split('\n').slice(1).filter(Boolean) : [];
}

/** Where the line keeps the place of a landing that left it to merge. */
function keptAt(branch: string): string {
  return join(LANDING.dir, `kept-${encodeURIComponent(branch)}`);
}

/** The place a landing of this branch left the line with, taken once: when it first began to wait. */
function placeOf(branch: string): number | undefined {
  const path = keptAt(branch);
  try {
    const fresh = Date.now() - statSync(path).mtimeMs <= KEEPS_MS;
    const since = Number(readFileSync(path, 'utf8'));
    rmSync(path, { force: true });
    return fresh && since > 0 ? since : undefined;
  } catch {
    return undefined;
  }
}
