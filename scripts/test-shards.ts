/**
 * How `scripts/test.ts` splits the test files across processes: files that
 * must share a process stay together, and the rest go, longest first, to
 * whichever shard has the least work so far.
 */

/** A set of files one process runs, with the seconds they are expected to take. */
export interface Unit {
  readonly files: readonly string[];
  readonly seconds: number;
}

/**
 * Seconds each file is expected to take: its time from the last run, or,
 * for a file the last run did not see, the median of the files it did. With
 * no times at all, a file's size stands in, since only the order matters.
 */
export function estimates(files: readonly { path: string; bytes: number }[], times: Readonly<Record<string, number>>): Map<string, number> {
  const known = files.map((f) => times[f.path]).filter((t): t is number => t !== undefined).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)]! : undefined;
  return new Map(files.map((f) => [f.path, times[f.path] ?? median ?? f.bytes / 1000]));
}

/** Files that must share one process (they share a database), as one unit; every other file as a unit of its own. */
export function units(estimate: ReadonlyMap<string, number>, together: ReadonlySet<string>): Unit[] {
  const out: Unit[] = [];
  const grouped: string[] = [];
  for (const [file, seconds] of estimate) {
    if (together.has(file)) grouped.push(file);
    else out.push({ files: [file], seconds });
  }
  if (grouped.length) out.push({ files: grouped, seconds: grouped.reduce((s, f) => s + estimate.get(f)!, 0) });
  return out;
}

/** Splits the units into at most `count` shards, each as close to an even share of the seconds as the units allow. */
export function shards(all: readonly Unit[], count: number): string[][] {
  const bins = Array.from({ length: Math.max(1, Math.min(count, all.length)) }, () => ({ files: [] as string[], seconds: 0 }));
  for (const unit of [...all].sort((a, b) => b.seconds - a.seconds)) {
    const bin = bins.reduce((least, b) => (b.seconds < least.seconds ? b : least));
    bin.files.push(...unit.files);
    bin.seconds += unit.seconds;
  }
  return bins.map((b) => b.files).filter((f) => f.length);
}

/** The counts at the foot of one `bun test` run's output. */
export interface Tally {
  readonly pass: number;
  readonly fail: number;
  readonly skip: number;
  readonly todo: number;
  readonly tests: number;
  readonly files: number;
}

/** Each failed test's line, as bun prints it, so the run can name them again at its end. */
export function failures(output: string): string[] {
  return output.split('\n').filter((l) => l.startsWith('(fail) '));
}

let sinks: { out: Bun.FileSink; err: Bun.FileSink } | undefined;

/**
 * Writes a shard's output and waits until it is out. A write to a pipe that
 * is not awaited is lost past the pipe's buffer when the process exits; a
 * sink appends, so a file keeps every write too.
 */
export async function print(out: string, err: string): Promise<void> {
  sinks ??= { out: Bun.stdout.writer(), err: Bun.stderr.writer() };
  sinks.out.write(out);
  await sinks.out.flush();
  sinks.err.write(err);
  await sinks.err.flush();
}

export function tally(output: string): Tally | undefined {
  const count = (word: string) => Number(output.match(new RegExp(`^\\s*(\\d+) ${word}$`, 'm'))?.[1] ?? 0);
  const ran = output.match(/^Ran (\d+) tests? across (\d+) files?\./m);
  if (!ran) return undefined;
  return { pass: count('pass'), fail: count('fail'), skip: count('skip'), todo: count('todo'), tests: Number(ran[1]), files: Number(ran[2]) };
}

/** One part of `count`, as `--part 2/6` names it: every `count`th unit, from the `index`th, costliest first, so the parts weigh about the same. */
export function part(all: readonly Unit[], index: number, count: number): Unit[] {
  return [...all].sort((a, b) => b.seconds - a.seconds || a.files[0]!.localeCompare(b.files[0]!)).filter((_, i) => i % count === index - 1);
}
