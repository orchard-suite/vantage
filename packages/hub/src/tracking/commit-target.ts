/**
 * How the hub keeps a commit an item names as proof (VAN-3026): the
 * repository, the hash, and when it landed, in the one link target. A
 * commit never changes, so its target never does either. The release that
 * first carried it is proof of its own (VAN-3057), one link per commit:
 * `release:<repository>@<tag>@<at>@<sha>`; a repository that releases by
 * landing names the branch as its tag. A branch that carries it, and a
 * deployment that carries it, are proof the same way, for a kind whose
 * states name them as evidence (VAN-3059): `branch:<repository>@<name>@<at>@<sha>`
 * and `deployed:<repository>@<environment>@<at>@<sha>`, and so is the first
 * version a pipeline's tests all passed on that carries it (VAN-3171):
 * `tested:<repository>@<pipeline>@<at>@<sha>`. A pipeline that
 * passed release-damnit verify for a commit named as a pipeline is proof
 * of its own (VAN-3070): `verified:<repository>@<pipeline>@<at>@<sha>`.
 */

export interface CommitProof {
  /** host/owner/name, as the git connector names it. */
  readonly repository: string;
  readonly sha: string;
  /** When it landed on the branch, as an ISO time. */
  readonly at: string;
  /** The release that first carried it, once one has. */
  readonly release?: { readonly tag: string; readonly at: string } | undefined;
  /** The branches that carry it, each from when it was seen there. */
  readonly branches?: readonly { readonly name: string; readonly at: string }[] | undefined;
  /** The first deployment to each environment that carried it. */
  readonly deployed?: readonly { readonly environment: string; readonly at: string }[] | undefined;
  /** Per pipeline a kind names, the first version that carried it whose tests there all passed (VAN-3171). */
  readonly tested?: readonly { readonly pipeline: string; readonly at: string }[] | undefined;
  /** It says the item is done: a closing word, or `KEY #done`. */
  readonly closes?: boolean | undefined;
  /** The places of the item's Done when lines it says it meets, from 1: its Meets line (VAN-3128). */
  readonly meets?: readonly number[] | undefined;
  /** What it leaves for the next builder of the item: its Handoff line (VAN-3211). */
  readonly handoff?: string | undefined;
  /** The pipeline that passed release-damnit verify for it, when it was named as a pipeline (VAN-3070). */
  readonly verified?: { readonly pipeline: string; readonly at: string } | undefined;
}

/** A branch, a deployment, or a pipeline's passed tests that carried one of an item's commits: where, which one, and since when. */
export interface CarriedProof {
  readonly repository: string;
  /** The branch's name, the environment's, or the pipeline's. */
  readonly name: string;
  readonly at: string;
  readonly sha: string;
}

export type CarrierKind = 'branch' | 'deployed' | 'tested';

/** The name between the repository and the time may hold an `@` (a tag such as `@acme/ui@1.2.0`); the repository and the time never do. */
const carrierPattern = (kind: CarrierKind): RegExp => new RegExp(`^${kind}:([^@]+)@(.+)@([^@]+)@([0-9a-f]{7,64})$`);

export const isCarrierTarget = (target: string): boolean => target.startsWith('branch:') || target.startsWith('deployed:') || target.startsWith('tested:');

export const carrierTarget = (kind: CarrierKind, c: CarriedProof): string => `${kind}:${c.repository}@${c.name}@${c.at}@${c.sha}`;

export function parseCarrierTarget(kind: CarrierKind, target: string): CarriedProof | undefined {
  const m = carrierPattern(kind).exec(target);
  return m ? { repository: m[1]!, name: m[2]!, at: m[3]!, sha: m[4]! } : undefined;
}

/** A branch, a deployment, or passed tests in the words people use. */
export function carrierText(target: string): string {
  const b = parseCarrierTarget('branch', target);
  if (b) return `branch ${b.repository}@${b.name}, carrying ${b.sha.slice(0, 8)} since ${b.at.slice(0, 10)}`;
  const d = parseCarrierTarget('deployed', target);
  if (d) return `deployment of ${d.repository} to ${d.name}, carrying ${d.sha.slice(0, 8)}, on ${d.at.slice(0, 10)}`;
  const t = parseCarrierTarget('tested', target);
  return t ? `tests of ${t.repository} in ${t.name} that passed, carrying ${t.sha.slice(0, 8)}, on ${t.at.slice(0, 10)}` : 'a carrier';
}

/** A release that carried one of an item's commits. */
export interface ReleaseProof {
  readonly repository: string;
  readonly tag: string;
  /** When the release was cut, as an ISO time. */
  readonly at: string;
  /** The commit it carried. */
  readonly sha: string;
}

const RELEASE = 'release:';

export const isReleaseTarget = (target: string): boolean => target.startsWith(RELEASE);

export const releaseTarget = (r: ReleaseProof): string => `${RELEASE}${r.repository}@${r.tag}@${r.at}@${r.sha}`;

export function parseReleaseTarget(target: string): ReleaseProof | undefined {
  const m = /^release:([^@]+)@(.+)@([^@]+)@([0-9a-f]{7,64})$/.exec(target);
  return m ? { repository: m[1]!, tag: m[2]!, at: m[3]!, sha: m[4]! } : undefined;
}

/** A release as a card and a list name it: the repository's own name and the tag, as `shop v1.2.0`. */
export const releaseName = (r: Pick<ReleaseProof, 'repository' | 'tag'>): string => `${r.repository.split('/').at(-1)} ${r.tag}`;

/** A release in the words people use: repository@tag and the day it was cut. */
export function releaseText(target: string): string {
  const r = parseReleaseTarget(target);
  return r ? `release ${r.repository}@${r.tag}, cut ${r.at.slice(0, 10)}` : 'a release';
}

/** A pipeline that passed release-damnit verify for one of an item's commits (VAN-3070). */
export interface VerifiedProof {
  readonly repository: string;
  /** The forge's id of the pipeline. */
  readonly pipeline: string;
  /** When it finished, as an ISO time. */
  readonly at: string;
  readonly sha: string;
}

const VERIFIED = 'verified:';

export const isVerifiedTarget = (target: string): boolean => target.startsWith(VERIFIED);

export const verifiedTarget = (v: VerifiedProof): string => `${VERIFIED}${v.repository}@${v.pipeline}@${v.at}@${v.sha}`;

export function parseVerifiedTarget(target: string): VerifiedProof | undefined {
  const m = /^verified:([^@]+)@([^@]+)@([^@]+)@([0-9a-f]{7,64})$/.exec(target);
  return m ? { repository: m[1]!, pipeline: m[2]!, at: m[3]!, sha: m[4]! } : undefined;
}

/** A verified pipeline in the words people use. */
export function verifiedText(target: string): string {
  const v = parseVerifiedTarget(target);
  return v ? `pipeline ${v.pipeline} of ${v.repository}, which passed release-damnit verify for ${v.sha.slice(0, 8)} on ${v.at.slice(0, 10)}` : 'a verified pipeline';
}

const PREFIX = 'commit:';

export const isCommitTarget = (target: string): boolean => target.startsWith(PREFIX);

/** The part of a target that names one commit, whatever time it carries. */
export const commitPrefix = (repository: string, sha: string): string => `${PREFIX}${repository}@${sha}@`;

export const commitTarget = (c: CommitProof): string => `${commitPrefix(c.repository, c.sha)}${c.at}`;

export function parseCommitTarget(target: string): CommitProof | undefined {
  const m = /^commit:(.+)@([0-9a-f]{7,64})@(.+)$/.exec(target);
  return m ? { repository: m[1]!, sha: m[2]!, at: m[3]! } : undefined;
}

/** A commit in the words people use: repository@short-hash and the day it landed. */
export function commitText(target: string): string {
  const c = parseCommitTarget(target);
  return c ? `commit ${c.repository}@${c.sha.slice(0, 8)}, landed ${c.at.slice(0, 10)}` : 'a commit';
}
