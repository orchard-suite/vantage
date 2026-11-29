/**
 * Keeps one repository's history under a size, so a run's batch and what
 * the connector keeps grow with the number of repositories, never with the
 * size of their commits. Staleness and proof read a commit's files, time,
 * title, and items, so those come first: the oldest commits drop off when
 * even those do not fit, the way a shorter depth reads them, and the head
 * always stays. The diffs only show a reader what changed, so the newest
 * keep theirs in the room left and older ones go without.
 */
import type { Changes } from '../../batch.ts';

/** The most bytes one repository's history carries in a batch. */
export const HISTORY_MAX_BYTES = 500_000;

type Commit = Changes['commits'][number];

const bytesOf = (v: unknown): number => Buffer.byteLength(JSON.stringify(v)) + 1;

/** A commit without its diffs. */
export const plain = (c: Commit): Commit => ({ ...c, files: c.files.map((f) => ({ path: f.path })) });

export interface Bounded {
  /** Oldest first, the head last. */
  readonly commits: Commit[];
  /** How many of the oldest commits were left out. */
  readonly dropped: number;
  /** How many diffs were left out of the commits that stayed. */
  readonly cut: number;
}

/**
 * The history, oldest first, cut to at most `max` bytes from the newest
 * back. The commits come first, without their diffs, as many as fit; then
 * the diffs, newest commit first and file by file, in the room left.
 */
export function boundHistory(commits: readonly Commit[], max: number = HISTORY_MAX_BYTES): Bounded {
  let size = 0;
  let from = commits.length;
  while (from > 0) {
    const s = bytesOf(plain(commits[from - 1]!));
    if (from < commits.length && size + s > max) break;
    size += s;
    from--;
  }
  let cut = 0;
  const kept: Commit[] = [];
  for (let i = commits.length - 1; i >= from; i--) {
    const c = commits[i]!;
    const files = c.files.map((f) => {
      if (f.patch === undefined) return f;
      const more = bytesOf(f.patch) + 10;
      if (cut === 0 && size + more <= max) {
        size += more;
        return f;
      }
      cut++;
      return { path: f.path };
    });
    kept.push({ ...c, files });
  }
  return { commits: kept.reverse(), dropped: from, cut };
}
