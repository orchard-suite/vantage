/**
 * Why the hub moved a piece of work, in words for a person new to it
 * (VAN-0006): where its change went, and who said yes or was passed by on
 * the way. Its commits, parts, and releases are on the item as links, so
 * the line counts none of them.
 */
import type { Proof } from './worked.ts';

const list = (names: readonly string[]): string => new Intl.ListFormat('en', { type: 'conjunction' }).format([...new Set(names)]);

/** Where the change went: into a release, out to a place, or only into the code. */
function wentWhere(proof: Pick<Proof, 'releases' | 'deployments' | 'commits' | 'items'>, done: boolean): string | undefined {
  const tags = [...new Set(proof.releases.map((r) => r.tag))];
  const last = tags.at(-1)?.replace(/^.*?v?(?=\d)/, '').replace(/^(\d+\.\d+)\.0$/, '$1');
  if (last) return done ? `It went live in version ${last}.` : `It is in version ${last}.`;
  if (proof.deployments.length) return `It is live in ${list(proof.deployments.map((d) => d.name))}.`;
  if (proof.commits.length) return 'Its change is in the code.';
  if (proof.items.length) return 'The work it is made of moved.';
  return undefined;
}

/** The line a move by proof keeps. */
export function movedWords(proof: Pick<Proof, 'releases' | 'deployments' | 'commits' | 'items'>, done: boolean, approvedBy: readonly string[] = [], skipped: readonly string[] = []): string {
  return [done ? 'Finished.' : '', wentWhere(proof, done) ?? (done ? '' : 'Its work moved on.'), approvedBy.length ? `${list(approvedBy)} said yes to the release.` : '', skipped.length ? `It went live before these steps: ${list(skipped)}.` : ''].filter(Boolean).join(' ');
}
