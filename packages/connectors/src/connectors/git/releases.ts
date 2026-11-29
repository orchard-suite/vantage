/**
 * Releases as proof (VAN-3057). A release is a tag that matches the
 * connector's pattern and whose commit is on the branch the run read. For
 * a commit, its first release is the oldest such tag that carries it: the
 * forge says whether a tag carries a commit, so a commit made before a
 * release but merged after it is never shipped early. The branch's order
 * gives the first tag to ask about, so a straight history costs one call a
 * commit; a commit's first release never changes, so the caller keeps it.
 */
import type { RepositoryReader } from './forge.ts';

/** A release on the branch: its tag, its commit, and when that commit landed. */
export interface Release {
  readonly tag: string;
  readonly sha: string;
  readonly at: string;
}

/** The release a commit first shipped in. */
export interface Shipped {
  readonly tag: string;
  readonly at: string;
}

/**
 * The releases on the branch, oldest first: the tags that match the pattern
 * whose commit is in the history read (oldest first, with each commit's
 * landing time). A tag whose commit is not in that history is not on the
 * branch as far as this run read it, and is left out.
 */
export function releasesOn(tags: readonly { name: string; sha: string }[], pattern: string, history: readonly { sha: string; at?: string | undefined }[]): Release[] {
  const glob = new Bun.Glob(pattern);
  const position = new Map(history.map((c, i) => [c.sha, i]));
  return tags
    .filter((t) => glob.match(t.name) && position.has(t.sha))
    .map((t) => ({ tag: t.name, sha: t.sha, at: history[position.get(t.sha)!]!.at, i: position.get(t.sha)! }))
    .filter((t): t is { tag: string; sha: string; at: string; i: number } => t.at !== undefined)
    .sort((a, b) => a.i - b.i || a.tag.localeCompare(b.tag))
    .map(({ tag, sha, at }) => ({ tag, sha, at }));
}

/**
 * The first release that carries a commit, or undefined while none does.
 * `from` is the index of the first release worth asking about (the first at
 * or after the commit on the branch). The newest release is asked first, so
 * an unreleased commit costs one call; on a straight history a released one
 * costs three, and any other history a short search.
 */
export async function firstRelease(reader: Pick<RepositoryReader, 'carries'>, releases: readonly Release[], sha: string, from = 0): Promise<Shipped | undefined> {
  const newest = releases[releases.length - 1];
  if (!newest || !(await reader.carries(newest.tag, sha))) return undefined;
  // Releases are cut from the branch in order, so the ones that carry the commit are a run that ends at the newest:
  // find where it starts. `hi` always carries it; everything below `lo` does not.
  let lo = 0;
  let hi = releases.length - 1;
  const guess = Math.max(0, Math.min(from, hi));
  if (guess < hi) {
    if (await reader.carries(releases[guess]!.tag, sha)) hi = guess;
    else lo = guess + 1;
  }
  // On a straight history the guess is the answer: the release before it does not carry the commit.
  if (hi === guess && guess > lo) {
    if (await reader.carries(releases[guess - 1]!.tag, sha)) hi = guess - 1;
    else lo = guess;
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (await reader.carries(releases[mid]!.tag, sha)) hi = mid;
    else lo = mid + 1;
  }
  const r = releases[lo]!;
  return { tag: r.tag, at: r.at };
}
