/**
 * Reads the recent history of repositories on one branch, from GitHub,
 * GitLab, or Azure DevOps: each commit, when it landed, who wrote it, the files it changed with the start
 * of each diff, and the items it names in any common form, in its message,
 * its pull or merge request, and that request's branch (VAN-3059). It
 * reports no entities; the hub keeps the history per repository, reads
 * which boxes and page sections a commit may have made stale against the
 * evidence a document records, and links each commit to the items it
 * names as proof. A commit never changes, so each is read once and kept
 * between runs. For a commit that names an item, the run also finds the
 * first release that carries it (`./releases.ts`, VAN-3057): a tag that
 * matches the repository's `releases` glob (by default `RELEASE_TAGS`, a
 * plain `v1.2.0` or a component's `api-v1.2.0`), or, for a repository that
 * releases by landing, the commit itself, named after the branch. It also
 * finds the
 * branches and deployments the hub serves that carry it (`./evidence.ts`,
 * VAN-3059), and, where the forge keeps test runs, the first version of
 * each pipeline the hub names whose tests all passed and that carries it
 * (VAN-3171), and keeps each once found. For a commit named as a pipeline,
 * it reads whether the commit's pipeline passed release-damnit verify
 * (`./pipelines.ts`, VAN-3070). Each repository's history is bounded in size (`./bound.ts`),
 * in the batch and in what is kept. The changes say whether the branch is
 * the repository's default branch, where the hub counts each commit for
 * its author by day (VAN-3098); no number of lines changed is read.
 *
 * Each forge signs in its own way: GitHub with a token or as a GitHub App
 * (`./github.ts`), GitLab with a token (`./gitlab.ts`), Azure DevOps with a
 * personal access token (`./azure-devops.ts`).
 */
import { z } from 'zod';
import type { Batch, Changes, CheckedCommit, Ship } from '../../batch.ts';
import { DeliverySchema, PATCH_MAX } from '../../batch.ts';
import { HttpError, type Connector, type ConnectorContext } from '../../connector.ts';
import { githubSignIn, ONE_SIGN_IN, oneSignIn } from '../github/app.ts';
import type { Forge, ForgeCommit, ForgeTests, RepositoryReader } from './forge.ts';
import { githubForge, repositoryHost } from './github.ts';
import { gitlabForge, gitlabHost } from './gitlab.ts';
import { azureDevopsForge, azureDevopsHost } from './azure-devops.ts';
import { namedKeys } from './keys.ts';
import { boundHistory } from './bound.ts';
import { readShip, type ShipRead } from './ships.ts';
import { firstRelease, releasesOn, type Release } from './releases.ts';
import { evidenceBranches, evidenceOf, EVIDENCE_CALLS, type Budget } from './evidence.ts';
import { pipelineVerdict } from './pipelines.ts';

/** The most tags a run reads for releases. */
const TAGS_MAX = 1000;

/** How far back a run reads a forge's test runs; a commit's evidence, once found, is kept. */
const TESTS_DAYS = 30;

export { GIT_PERMISSIONS, repositoryHost } from './github.ts';
export { gitlabHost } from './gitlab.ts';
export { azureDevopsHost } from './azure-devops.ts';
export { namedKeys } from './keys.ts';
export type { Forge, ForgeFile, RepositoryReader } from './forge.ts';

export const FORGES = ['github', 'gitlab', 'azure-devops'] as const;
export type ForgeName = (typeof FORGES)[number];

/** The API a forge answers on when no url is given; Azure DevOps has none, since every organization has its own. */
export const FORGE_URLS: Readonly<Partial<Record<ForgeName, string>>> = { github: 'https://api.github.com', gitlab: 'https://gitlab.com/api/v4' };

/** The word in `releases` that makes each commit landing on the branch its own release (VAN-3057). */
export const LANDING = 'landing';

/**
 * The tags that are releases unless a rule says otherwise: a plain version
 * (`v3.148.0`), or a component's version in a repository that versions each
 * component on its own (`api-v3.16.0`, `worker-v0.1.31`).
 */
export const RELEASE_TAGS = '{v*,*-v[0-9]*}';

const RELEASES = z
  .union([z.string().min(1).max(200), z.literal(false)])
  .describe(`How the repository releases (VAN-3057): a glob of the tags that are releases; false for none; or ${LANDING}, where landing on the branch is the release, so each commit that names an item is its own release, named after the branch and cut when it landed. A release that carries every commit of an item reported done ships it`);

const REPOSITORY = z.string().regex(/^[^/\s]+(\/[^/\s]+)+$/, 'owner/name, group/subgroup/name on GitLab, or project/name on Azure DevOps');

/** A repository as the config names it: its path alone, or its path with its own releases rule. */
const RepositoryEntry = z.union([REPOSITORY, z.object({ repository: REPOSITORY, releases: RELEASES.optional() }).strict()]);
type RepositoryEntry = z.output<typeof RepositoryEntry>;

/** The repository an entry names, as owner/name or a GitLab project's full path. */
export const repositoryOf = (entry: RepositoryEntry): string => (typeof entry === 'string' ? entry : entry.repository);

export const GitConfigSchema = z
  .object({
    forge: z.enum(FORGES).default('github').describe('Where the repositories live: github (github.com or GitHub Enterprise), gitlab (gitlab.com or self-hosted, API v4), or azure-devops (Azure DevOps Services or Server)'),
    url: z.string().url().optional().describe('API base URL; default https://api.github.com for github and https://gitlab.com/api/v4 for gitlab. A GitHub Enterprise server is https://host/api/v3, a self-hosted GitLab https://host/api/v4. Azure DevOps needs it: https://dev.azure.com/<organization>, or a server\'s collection URL'),
    ...githubSignIn,
    repositories: z
      .array(RepositoryEntry)
      .min(1)
      .describe(`Repositories as owner/name, a GitLab project by its full path, an Azure DevOps repository as project/name; or {repository, releases} to give one its own releases rule, such as {"repository": "acme/deploy", "releases": "${LANDING}"}`),
    branch: z.string().min(1).optional().describe("The branch merges land on; default each repository's own default branch"),
    depth: z.number().int().min(1).max(1000).default(200).describe('How many commits back to read; a tie checked at an older commit is reported as unknown'),
    paths: z.array(z.string().min(1)).optional().describe('Keep only files these paths watch: globs (packages/**, *.md), folders (src/), or exact files, the way vantage.yaml watch names them'),
    releases: RELEASES.default(RELEASE_TAGS).describe(`How every repository releases unless its entry says otherwise (VAN-3057): a glob of the tags that are releases (by default ${RELEASE_TAGS}: a plain v1.2.0, or a component's api-v1.2.0 in a repository that versions each component on its own); false for none; or ${LANDING}, where each commit that names an item is its own release on the day it landed. A release that carries every commit of an item reported done ships it`),
    check: z
      .array(z.string().regex(/^[^@\s]+@[0-9a-f]{7,64}$/, 'host/owner/name@sha'))
      .max(200)
      .optional()
      .describe('Commits people named as proof, as host/owner/name@sha; the hub adds them (VAN-3037), and the run reports each as checked'),
    verify: z
      .array(z.string().regex(/^[^@\s]+@[0-9a-f]{7,64}$/, 'host/owner/name@sha'))
      .max(200)
      .optional()
      .describe('Of the commits in check, those named as a pipeline (VAN-3070): the run also reads whether the commit\'s pipeline passed release-damnit verify'),
    ships: z
      .array(z.string().regex(/^[^@\s]+@[0-9a-f]{7,64}$/, 'host/owner/name@sha'))
      .max(200)
      .optional()
      .describe('Commits whose release or pipeline an item waits on, as host/owner/name@sha; the hub adds them, and the run reports where each stands'),
    delivery: DeliverySchema.optional().describe('What delivery evidence is read against (VAN-3059); the hub serves it from the kinds and the catalog\'s deployments'),
  })
  .strict()
  .refine(oneSignIn, ONE_SIGN_IN)
  .refine((c) => c.forge === 'github' || c.app === undefined, { message: 'app signs in to GitHub only; GitLab and Azure DevOps sign in with token' })
  .refine((c) => c.forge !== 'azure-devops' || c.url !== undefined, { message: 'an Azure DevOps connector names its organization: url https://dev.azure.com/<organization>' })
  .refine((c) => c.forge === 'gitlab' || c.repositories.every((r) => repositoryOf(r).split('/').length === 2), { message: 'a GitHub repository is owner/name, an Azure DevOps one project/name' });

export type GitConfig = z.output<typeof GitConfigSchema>;

/** How kept commits are read: a commit kept by an older reader is read again once. 3 reads the author (VAN-3098). */
const READ = 3;

/** A commit as the connector keeps it: `work` is always set, and `read` says which reader read it. */
type KeptCommit = Changes['commits'][number] & { work: string[]; read: number };

/** The keys of the hub's kinds among those a commit names; every key when the hub named no kinds. Kept commits keep every key, so a kind made later still counts. */
function ofKinds(keys: readonly string[], kinds: readonly string[] | undefined): string[] {
  return kinds ? keys.filter((k) => kinds.includes(k.slice(0, k.lastIndexOf('-')))) : [...keys];
}

function cut(patch: string | undefined): string | undefined {
  if (patch === undefined) return undefined;
  return patch.length > PATCH_MAX ? `${patch.slice(0, PATCH_MAX)}\n... cut at ${PATCH_MAX} characters` : patch;
}

function keptCommit(v: unknown): KeptCommit | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const c = v as Partial<KeptCommit>;
  return typeof c.sha === 'string' && Array.isArray(c.files) && Array.isArray(c.work) && c.read === READ ? (c as KeptCommit) : undefined;
}

const GLOB = /[*?[{]/;

/**
 * Whether a repository path is one the paths watch: a glob (`packages/**`,
 * `*.md`, matched from the root), a folder (`src/` or `src`, and all under
 * it), or an exact file (`Makefile`). No paths watches everything.
 */
export function watches(paths: readonly string[] | undefined, file: string): boolean {
  if (!paths?.length) return true;
  return paths.some((p) => (GLOB.test(p) ? new Bun.Glob(p).match(file) : file === p || file.startsWith(p.endsWith('/') ? p : `${p}/`)));
}

const baseOf = (config: Pick<GitConfig, 'url' | 'forge'>): string => (config.url ?? FORGE_URLS[config.forge] ?? '').replace(/\/$/, '');

/** What opens a forge: where it is, and how to sign in to it. */
export type ForgeAccess = Pick<GitConfig, 'forge' | 'url' | 'token' | 'app'>;

/** How another part of the hub names a forge to read from, signed in the way the git connector signs in. */
export const ForgeAccessSchema = z
  .object({
    forge: z.enum(FORGES).default('github').describe('github, gitlab, or azure-devops'),
    url: z.string().url().optional().describe('API base URL; default https://api.github.com for github and https://gitlab.com/api/v4 for gitlab; Azure DevOps needs https://dev.azure.com/<organization>'),
    ...githubSignIn,
  })
  .refine(oneSignIn, ONE_SIGN_IN)
  .refine((c) => c.forge === 'github' || c.app === undefined, { message: 'app signs in to GitHub only; GitLab and Azure DevOps sign in with token' });

/** A forge for one run, signed in. */
export function openForge(ctx: ConnectorContext<ForgeAccess>): Promise<Forge> {
  const base = baseOf(ctx.config);
  if (ctx.config.forge === 'gitlab') return gitlabForge(ctx, base);
  return ctx.config.forge === 'azure-devops' ? azureDevopsForge(ctx, base) : githubForge(ctx, base);
}

/** The host the config's repositories are named under, as a batch names them. */
export function gitHost(config: Pick<GitConfig, 'url' | 'forge'>): string {
  if (config.forge === 'gitlab') return gitlabHost(baseOf(config));
  return config.forge === 'azure-devops' ? azureDevopsHost(baseOf(config)) : repositoryHost(baseOf(config));
}

/** One commit a person named, checked: the forge has it, and the branch holds it (VAN-3037). */
async function checkCommit(reader: RepositoryReader, repository: string, branch: string, sha: string, now: Date, landing: boolean, releases: readonly Release[], fromOf: (sha: string) => number, evidence: Omit<Parameters<typeof evidenceOf>[2], 'repository' | 'branch'>, pipeline: boolean): Promise<CheckedCommit> {
  let d: ForgeCommit;
  try {
    d = await reader.commit(sha);
  } catch (err) {
    if (err instanceof HttpError && (err.status === 404 || err.status === 422)) return { sha, refused: `${repository} has no commit ${sha}` };
    throw err;
  }
  if (!(await reader.contains(branch, d.sha))) return { sha, refused: `commit ${sha.slice(0, 8)} is not on ${branch}, the branch ${repository} lands on` };
  const at = new Date(d.at ?? now).toISOString();
  const release = landing ? { tag: branch, at } : await firstRelease(reader, releases, d.sha, Math.max(0, fromOf(d.sha)));
  const carried = await evidenceOf(reader, { sha: d.sha, at }, { ...evidence, repository, branch });
  const verify = pipeline ? await pipelineVerdict(reader, d.sha, at, now) : undefined;
  return { sha, full: d.sha, at, ...(release ? { release } : {}), ...(verify ? { verify } : {}), ...carried };
}

export const gitConnector: Connector<GitConfig> = {
  id: 'git',
  configSchema: GitConfigSchema,
  readsRepository: (config, repository) => config.repositories.some((r) => `${gitHost(config)}/${repositoryOf(r)}` === repository),
  repositories: (config) => config.repositories.map((r) => `${gitHost(config)}/${repositoryOf(r)}`),
  readsBranch: (config) => config.branch,
  checkCommits: (config, commits, verify = []) => {
    const check = [...new Set([...(config.check ?? []), ...commits, ...verify])].slice(0, 200);
    const pipelines = [...new Set([...(config.verify ?? []), ...verify])].filter((c) => check.includes(c));
    return { ...config, check, ...(pipelines.length ? { verify: pipelines } : {}) };
  },
  followCommits: (config, commits) => ({ ...config, ships: [...new Set([...(config.ships ?? []), ...commits])].slice(0, 200) }),
  withDelivery: (config, delivery) => ({ ...config, delivery: { ...delivery, deployments: delivery.deployments.filter((d) => config.repositories.some((r) => `${gitHost(config)}/${repositoryOf(r)}` === d.repository)) } }),
  async *discover(ctx: ConnectorContext<GitConfig>): AsyncIterable<Batch> {
    const { config, log } = ctx;
    const forge = await openForge(ctx);
    for (const entry of config.repositories) {
      const repo = repositoryOf(entry);
      const rule = typeof entry === 'string' ? config.releases : (entry.releases ?? config.releases);
      const landing = rule === LANDING;
      const reader = await forge.repository(repo);
      const main = await reader.defaultBranch();
      const branch = config.branch ?? main;
      const listed = await reader.list(branch, config.depth);
      let read = 0;
      let named = 0;
      const seen: { key: string; commit: KeptCommit; fresh: boolean }[] = [];
      // The list is newest first; the history is oldest first.
      for (const sha of listed.reverse()) {
        const key = `${repo}@${sha}`;
        let c = keptCommit(ctx.kept?.get(key));
        const fresh = !c;
        if (!c) {
          const d = await reader.commit(sha);
          const named = namedKeys({ message: d.message, pulls: await reader.pulls(d.sha) });
          c = { sha: d.sha, ...(d.at ? { at: new Date(d.at).toISOString() } : {}), ...(d.author ? { author: d.author } : {}), title: d.message.split('\n')[0]!.slice(0, 500), files: d.files.slice(0, 300).map((f) => ({ path: f.path, ...(cut(f.patch) !== undefined ? { patch: cut(f.patch)! } : {}) })), work: named.work, ...(named.closes.length ? { closes: named.closes } : {}), ...(named.meets.length ? { meets: named.meets } : {}), ...(named.handoff ? { handoff: named.handoff } : {}), read: READ };
          read++;
        }
        if (ofKinds(c.work, config.delivery?.kinds).length) named++;
        seen.push({ key, commit: c, fresh });
      }
      // The releases on the branch, and for each commit that names an item, the first that carries it.
      // A repository that releases by landing reads no tags: each commit is its own release, below.
      const releases = rule === false || landing ? [] : releasesOn(await reader.tags(TAGS_MAX), rule, seen.map((s) => s.commit));
      const position = new Map(seen.map((s, i) => [s.commit.sha, i]));
      const fromOf = (sha: string): number => {
        const p = position.get(sha);
        return p === undefined ? 0 : releases.findIndex((r) => position.get(r.sha)! >= p);
      };
      const shipped = new Set<string>();
      for (const s of seen) {
        if (!ofKinds(s.commit.work, config.delivery?.kinds).length || s.commit.release || fromOf(s.commit.sha) < 0) continue;
        const release = await firstRelease(reader, releases, s.commit.sha, fromOf(s.commit.sha));
        if (!release) continue;
        s.commit = { ...s.commit, release };
        shipped.add(s.key);
      }
      // The branches and deployments that carry each commit that names an item (VAN-3059), each kept once found.
      const repository = `${forge.host}/${repo}`;
      const others = config.delivery?.branches.length ? evidenceBranches(await reader.branches(1000), config.delivery.branches, branch) : [];
      const budget: Budget = { left: EVIDENCE_CALLS };
      // A forge that keeps test runs is read for them once a repository, and only when a kind names a pipeline's tests.
      let tests: Promise<ForgeTests[]> | undefined;
      const testsSince = new Date(ctx.now().getTime() - TESTS_DAYS * 24 * 60 * 60 * 1000).toISOString();
      const readTests = reader.tests && config.delivery?.tests.length ? () => (tests ??= reader.tests!(testsSince)) : undefined;
      const evidence = { others, delivery: config.delivery, observed: ctx.now().toISOString(), budget, tests: readTests };
      let carriedNew = 0;
      for (const s of seen) {
        if (!ofKinds(s.commit.work, config.delivery?.kinds).length) continue;
        const carried = await evidenceOf(reader, s.commit, { ...evidence, repository, branch });
        const before = JSON.stringify([s.commit.branches ?? [], s.commit.deployed ?? [], s.commit.tested ?? []]);
        if (JSON.stringify([carried.branches ?? [], carried.deployed ?? [], carried.tested ?? []]) === before) continue;
        s.commit = { ...s.commit, ...carried };
        shipped.add(s.key);
        carriedNew++;
      }
      if (budget.left <= 0) log.warn('git delivery evidence cut short', { repository: repo, calls: EVIDENCE_CALLS });
      const bounded = boundHistory(
        seen.map(({ commit: { work: all, closes: allCloses, meets: allMeets, handoff: left, read: _read, ...rest } }) => {
          const work = ofKinds(all, config.delivery?.kinds);
          const closes = ofKinds(allCloses ?? [], config.delivery?.kinds);
          const meets = (allMeets ?? []).filter((m) => work.includes(m.slice(0, m.indexOf('#'))));
          // Landing is the release: one named after the branch, cut when the commit landed. It is never kept, so a changed rule reads anew.
          const release = landing ? (work.length && rest.at ? { tag: branch, at: rest.at } : undefined) : rest.release;
          const { release: _kept, ...plain } = rest;
          return { ...plain, ...(release ? { release } : {}), ...(work.length ? { work } : {}), ...(closes.length ? { closes } : {}), ...(meets.length ? { meets } : {}), ...(left && work.length ? { handoff: left } : {}), files: rest.files.filter((f) => watches(config.paths, f.path)) };
        }),
      );
      const commits = bounded.commits;
      // What is kept is bounded the same way: diffs only of watched files in the history's newest commits.
      const withDiff = new Set(commits.flatMap((c) => c.files.filter((f) => f.patch !== undefined).map((f) => `${c.sha}:${f.path}`)));
      for (const { key, commit, fresh } of seen) {
        const next: KeptCommit = { ...commit, files: commit.files.map((f) => (f.patch === undefined || withDiff.has(`${commit.sha}:${f.path}`) ? f : { path: f.path })) };
        if (fresh || shipped.has(key) || next.files.some((f, i) => f.patch !== commit.files[i]!.patch)) ctx.kept?.set(key, next);
      }
      const checked: CheckedCommit[] = [];
      for (const c of config.check ?? []) {
        const at = c.lastIndexOf('@');
        if (c.slice(0, at) === repository) checked.push(await checkCommit(reader, repository, branch, c.slice(at + 1), ctx.now(), landing, releases, fromOf, evidence, (config.verify ?? []).includes(c)));
      }
      // Where each commit an item waits on stands: landed, released, and how its pipeline goes.
      const waited = (config.ships ?? []).filter((c) => c.slice(0, c.lastIndexOf('@')) === repository);
      const ship: ShipRead = { repository, branch, order: seen.map((s) => s.commit.sha), releases: rule !== false, now: ctx.now(), release: async (l) => (landing ? { tag: branch, at: l.at } : firstRelease(reader, releases, l.sha, Math.max(0, fromOf(l.sha)))) };
      const ships: Ship[] = [];
      for (const c of waited) ships.push(await readShip(reader, c.slice(c.lastIndexOf('@') + 1), ship));
      const head = commits[commits.length - 1]?.sha;
      log.info('git history read', { forge: config.forge, repository: repo, branch, commits: commits.length, read, naming: named, checked: checked.length, verified: checked.filter((k) => k.verify?.state === 'verified').length, ships: ships.length, releases: releases.length, landing, shipped: shipped.size, carried: carriedNew, dropped: bounded.dropped, diffsCut: bounded.cut });
      if (head === undefined) continue;
      yield { source: 'git', observed: ctx.now().toISOString(), partial: true, entities: [], relations: [], changes: [{ repository, branch, ...(branch === main ? { counted: true } : {}), head, commits, ...(landing || releases.length ? { releases: true } : {}), ...(checked.length ? { checked } : {}), ...(ships.length ? { ships } : {}) }] };
    }
  },
};
