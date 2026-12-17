/**
 * A commit's delivery evidence (VAN-3059): the branches that carry it,
 * per environment a kind names, the first deployment that does, and per
 * pipeline glob it names, the first version that carries it whose tests in
 * that pipeline all passed (VAN-3171). The hub serves the branch globs,
 * the environments, the deployments the catalog recorded, and the
 * pipeline globs; the forge says which carry the commit, and keeps the
 * test runs itself. What is found never changes, so the caller keeps it
 * and asks again only for what is still missing.
 */
import type { BranchCarry, Delivery, DeployCarry, TestCarry } from '../../batch.ts';
import type { ForgeTests, RepositoryReader } from './forge.ts';
import { firstCarrier } from './releases.ts';

/** The most branches a run checks a commit against, beside its own: twenty in all, as a batch allows. */
export const BRANCHES_MAX = 19;

/** The most forge calls one repository's evidence may cost in a run; what is left waits for the next. */
export const EVIDENCE_CALLS = 400;

export interface Carried {
  readonly branches?: BranchCarry[] | undefined;
  readonly deployed?: DeployCarry[] | undefined;
  readonly tested?: TestCarry[] | undefined;
}

/** The branches worth asking about: those a served glob matches, other than the run's own, at most BRANCHES_MAX. */
export function evidenceBranches(all: readonly string[], globs: readonly string[], own: string): string[] {
  const matchers = globs.map((g) => new Bun.Glob(g));
  return all.filter((b) => b !== own && matchers.some((m) => m.match(b))).slice(0, BRANCHES_MAX);
}

/** A budget of forge calls, shared by every commit of one repository in a run. */
export interface Budget {
  left: number;
}

/**
 * The evidence of one commit, from what was kept: the run's own branch at
 * the commit's landing time, each other branch that holds it, and each
 * environment's first deployment that carries it. Answers undefined fields
 * as absent.
 */
export async function evidenceOf(
  reader: Pick<RepositoryReader, 'contains' | 'isAncestor'>,
  commit: { readonly sha: string; readonly at?: string | undefined } & Carried,
  run: { readonly repository: string; readonly branch: string; readonly others: readonly string[]; readonly delivery: Delivery | undefined; readonly observed: string; readonly budget: Budget; readonly tests?: (() => Promise<readonly ForgeTests[]>) | undefined },
): Promise<Carried> {
  const branches: BranchCarry[] = [...(commit.branches ?? [])];
  if (!branches.some((b) => b.name === run.branch)) branches.unshift({ name: run.branch, at: commit.at ?? run.observed });
  for (const name of run.others) {
    if (branches.some((b) => b.name === name) || run.budget.left <= 0) continue;
    run.budget.left--;
    if (await reader.contains(name, commit.sha)) branches.push({ name, at: run.observed });
  }
  const deployed: DeployCarry[] = [...(commit.deployed ?? [])];
  for (const environment of run.delivery?.environments ?? []) {
    if (deployed.some((d) => d.environment === environment) || run.budget.left <= 0) continue;
    // A deployment that finished before the commit landed cannot carry it.
    const since = commit.at ?? '';
    const refs = (run.delivery?.deployments ?? []).filter((d) => d.repository === run.repository && d.environment === environment && d.at >= since).sort((a, b) => a.at.localeCompare(b.at));
    if (!refs.length) continue;
    const found = await firstCarrier(refs, async (d) => {
      run.budget.left--;
      return reader.isAncestor(commit.sha, d.sha);
    });
    if (found) deployed.push({ environment, at: found.at, revision: found.sha });
  }
  const tested: TestCarry[] = [...(commit.tested ?? [])];
  for (const glob of run.delivery?.tests ?? []) {
    const match = new Bun.Glob(glob);
    if (!run.tests || tested.some((t) => match.match(t.pipeline)) || run.budget.left <= 0) continue;
    // Tests that finished before the commit landed cannot have tested it.
    const since = commit.at ?? '';
    const refs = (await run.tests()).filter((t) => t.passed && t.at >= since && match.match(t.pipeline));
    if (!refs.length) continue;
    const found = await firstCarrier(refs, async (t) => {
      run.budget.left--;
      return reader.isAncestor(commit.sha, t.sha);
    });
    if (found) tested.push({ pipeline: found.pipeline, at: found.at, revision: found.sha });
  }
  return { branches: branches.slice(0, BRANCHES_MAX + 1), ...(deployed.length ? { deployed: deployed.slice(0, 20) } : {}), ...(tested.length ? { tested: tested.slice(0, 20) } : {}) };
}
