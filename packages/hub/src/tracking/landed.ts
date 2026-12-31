/**
 * Work that landed ahead of its item: its commits are in, while the item
 * was never started. Its approval says so, and its start is a check: the
 * builder proves each open line of its Done when against what landed, and
 * builds only what is missing (VAN-3138). An item that was under way once,
 * and went back to be shaped, is not one: what landed was the try its new
 * design is about. Its builder still reads what landed, and checks it first.
 */
import { isCommitTarget, parseCommitTarget, parseReleaseTarget, releaseName } from './commit-target.ts';
import type { ItemState } from './state.ts';

export interface Landed {
  readonly commits: number;
  /** How many of them a release carries. */
  readonly released: number;
  /** The newest release that carries one, else the newest commit, as a line names it. */
  readonly newest: string;
}

/** What landed for an item nobody started; undefined when nothing did, or once its work began. */
export function landedAhead(s: Pick<ItemState, 'class' | 'began' | 'links'>): Landed | undefined {
  return s.class !== 'not-started' || s.began ? undefined : landedOn(s);
}

/** What landed for an item, started or not; undefined when nothing did. */
export function landedOn(s: Pick<ItemState, 'links'>): Landed | undefined {
  const proof = s.links.filter((l) => l.rel === 'proof').map((l) => l.target);
  const newest = <T extends { readonly at: string }>(xs: readonly (T | undefined)[]): T | undefined => xs.filter((x) => x !== undefined).sort((a, b) => b.at.localeCompare(a.at))[0];
  const commits = proof.filter(isCommitTarget).map(parseCommitTarget);
  const last = newest(commits);
  if (!last) return undefined;
  const releases = proof.map(parseReleaseTarget);
  const release = newest(releases);
  return {
    commits: new Set(commits.map((c) => c?.sha)).size,
    released: new Set(releases.flatMap((r) => (r ? [r.sha] : []))).size,
    newest: release ? releaseName(release) : `${last.repository.split('/').at(-1)} ${last.sha.slice(0, 8)}`,
  };
}

/** "3 commits for it have landed, and 2 are released", as a sentence starts. */
export function landedSays(l: Landed): string {
  const landed = l.commits === 1 ? '1 commit for it has landed' : `${l.commits} commits for it have landed`;
  if (!l.released) return landed;
  return `${landed}, and ${l.released >= l.commits ? (l.commits === 1 ? 'it is' : 'all are') : l.released === 1 ? '1 is' : `${l.released} are`} released`;
}

/** The same for a person who may start it, in fewer words once a release carries every commit: "2 commits are released". */
export const landedShort = (l: Landed): string => (l.released < l.commits ? landedSays(l) : l.commits === 1 ? '1 commit is released' : `${l.commits} commits are released`);
