/**
 * The readers of a delivery path's evidence (VAN-3059), one per kind of
 * evidence a lifecycle state may name. Each answers when its kind of proof
 * first carried one commit, or nothing while none does. A new kind of
 * evidence is one more name in the model's `EVIDENCE_KINDS`, its link
 * target, and one more reader here; the walk in `delivery.ts` never changes.
 */
import { evidenceOf, type EvidenceEntry, type EvidenceKind } from '@vantage/model';
import type { CarriedProof, CommitProof, ReleaseProof } from './commit-target.ts';
import type { GateReader } from './pipeline-approvals.ts';

/** The proof a delivery path reads, beside an item's commits. */
export interface CarrierProof {
  readonly releases: readonly ReleaseProof[];
  readonly branches: readonly CarriedProof[];
  readonly deployments: readonly CarriedProof[];
  /** The first version per pipeline whose tests all passed that carried each commit (VAN-3171). */
  readonly tests: readonly CarriedProof[];
  /** Each check's newest answer on the item (VAN-3063): a check is about the item, so it carries every commit at once. */
  readonly checks: readonly CheckResult[];
  /** Each feature switch's newest state per tier on the item (VAN-3171): a switch is about the item, so it carries every commit at once. */
  readonly switches: readonly SwitchState[];
}

/** A feature switch that names the item, as its newest change keeps it: on or off for a tier, and since when. */
export interface SwitchState {
  readonly name: string;
  readonly tier: string;
  readonly on: boolean;
  readonly at: string;
}

/** A check's answer as an event on the item keeps it: whether it passed, when, and what it read. */
export interface CheckResult {
  readonly name: string;
  readonly pass: boolean;
  readonly at: string;
  /** Why the call gave no answer, when it failed so. */
  readonly error?: string;
}

/** What the readers know beyond the item: which repositories the catalog shows a deployment for. */
export interface EvidenceContext {
  readonly deployed: ReadonlySet<string>;
  /** Who approved the pipeline runs that made the deployments, for a gate their role meets (VAN-3171 point 5). */
  readonly gate?: GateReader | undefined;
}

export interface EvidenceReader {
  readonly kind: EvidenceKind;
  /** When this kind of proof, of the one the entry names, first carried the commit. */
  readonly carried: (value: string, commit: Pick<CommitProof, 'repository' | 'sha'>, proof: CarrierProof) => string | undefined;
}

const same = (c: Pick<CommitProof, 'repository' | 'sha'>) => (x: { repository: string; sha: string }): boolean => x.repository === c.repository && x.sha === c.sha;

const earliest = (times: readonly string[]): string | undefined => [...times].sort()[0];

const glob = (pattern: string, name: string): boolean => new Bun.Glob(pattern).match(name);

export const EVIDENCE_READERS: Readonly<Record<EvidenceKind, EvidenceReader>> = {
  branch: { kind: 'branch', carried: (v, c, p) => earliest(p.branches.filter((b) => same(c)(b) && glob(v, b.name)).map((b) => b.at)) },
  release: { kind: 'release', carried: (v, c, p) => earliest(p.releases.filter((r) => same(c)(r) && glob(v, r.tag)).map((r) => r.at)) },
  deployment: { kind: 'deployment', carried: (v, c, p) => earliest(p.deployments.filter((d) => same(c)(d) && d.name === v.toLowerCase()).map((d) => d.at)) },
  check: { kind: 'check', carried: (v, _c, p) => passedAt(p.checks, v) },
  test: { kind: 'test', carried: (v, c, p) => earliest(p.tests.filter((t) => same(c)(t) && glob(v, t.name)).map((t) => t.at)) },
  switch: { kind: 'switch', carried: (v, _c, p) => earliest(p.switches.filter((s) => s.on && s.tier === v.toLowerCase()).map((s) => s.at)) },
};

/** When a check's newest answer passed, or nothing while it failed or never answered. */
export function passedAt(checks: readonly CheckResult[], name: string): string | undefined {
  const newest = checks.filter((r) => r.name === name).sort((a, b) => b.at.localeCompare(a.at))[0];
  return newest?.pass ? newest.at : undefined;
}

/** Whether an entry applies to a commit's repository: an `undeployed` entry only to one the catalog shows no deployment for. */
export function applies(entry: EvidenceEntry, repository: string, ctx: EvidenceContext): boolean {
  return !entry.undeployed || !ctx.deployed.has(repository);
}

/** When any entry that applies first carried the commit, or nothing while none does. */
export function carriedAt(entries: readonly EvidenceEntry[], commit: Pick<CommitProof, 'repository' | 'sha'>, proof: CarrierProof, ctx: EvidenceContext): string | undefined {
  const times = entries.flatMap((e) => {
    if (!applies(e, commit.repository, ctx)) return [];
    const { kind, value } = evidenceOf(e);
    const at = EVIDENCE_READERS[kind].carried(value, commit, proof);
    return at ? [at] : [];
  });
  return earliest(times);
}

/**
 * When a stage's evidence carried every commit: the newest of each commit's
 * first carrier. Nothing while one commit is not carried, or with no commits.
 */
export function stageReached(entries: readonly EvidenceEntry[], commits: readonly Pick<CommitProof, 'repository' | 'sha'>[], proof: CarrierProof, ctx: EvidenceContext): string | undefined {
  if (!commits.length) return undefined;
  let newest = '';
  for (const c of commits) {
    const at = carriedAt(entries, c, proof, ctx);
    if (!at) return undefined;
    if (at > newest) newest = at;
  }
  return newest;
}
