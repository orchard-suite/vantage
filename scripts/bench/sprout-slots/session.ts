#!/usr/bin/env bun
/**
 * One stand-in for a Claude Code session, as a process of its own. It
 * holds the memory it is given for as long as it lives, as a session at
 * rest does, and works one core for each turn it is told to run: a line
 * on its input is a turn's length in milliseconds. It says `word` when
 * the turn first has something to say and `done` when the turn ends.
 *
 *   bun scripts/bench/sprout-slots/session.ts <megabytes>
 */
export {};

const megabytes = Number(process.argv[2] ?? 250);
const held: Uint8Array[] = [];
for (let i = 0; i < megabytes; i++) held.push(new Uint8Array(1 << 20).fill(1));
process.stdout.write('ready\n');

for await (const line of console) {
  const end = performance.now() + Number(line);
  let said = false;
  let work = held.length;
  while (performance.now() < end) {
    const slice = performance.now() + 50;
    while (performance.now() < slice) work += Math.sqrt(work + 1);
    if (!said) process.stdout.write('word\n');
    said = true;
    // Lets the line it just wrote leave before the next slice of work.
    await Bun.sleep(0);
  }
  process.stdout.write('done\n');
}
