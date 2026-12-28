/**
 * How many bytes of people's files this process holds at once (VAN-5028).
 * A file held whole waits for room, so many large files at once wait their
 * turn and never take the process past its memory.
 */
const ROOM = 192 << 20;

let taken = 0;
const waiting: { readonly n: number; readonly go: () => void }[] = [];

function next(): void {
  while (waiting[0] && taken + waiting[0].n <= ROOM) {
    const w = waiting.shift()!;
    taken += w.n;
    w.go();
  }
}

/** Runs `work` once there is room for `bytes`, first come first served. */
export async function withRoom<T>(bytes: number, work: () => Promise<T>): Promise<T> {
  const n = Math.min(bytes, ROOM);
  await new Promise<void>((go) => {
    waiting.push({ n, go });
    next();
  });
  try {
    return await work();
  } finally {
    taken -= n;
    next();
  }
}
