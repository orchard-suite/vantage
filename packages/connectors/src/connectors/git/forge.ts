/**
 * What the git connector needs from a forge, and nothing more: a
 * repository's default branch, the commits on a branch newest first, one
 * commit's message, time, and files, whether a commit is on a branch, its
 * tags, whether a tag carries a commit, the pull or merge requests that
 * brought a commit in, the branches, and whether one commit's history holds
 * another (VAN-3059), a commit's pipelines, their jobs, and a job's log
 * (VAN-3070), the commits a landing brought to its branch, and, where the
 * forge keeps test runs, how a pipeline's tests ended on each version
 * (VAN-3171). Each forge signs in its own way
 * and answers in its own shape; the connector reads them all the same.
 */

/** One commit as a forge answers it, before the connector cuts and keeps it. */
export interface ForgeCommit {
  readonly sha: string;
  /** When it landed on the branch, as the forge reports it. */
  readonly at?: string;
  readonly message: string;
  /** Who wrote it, as git records it (VAN-3098): the hub counts the commit for the person this names. */
  readonly author?: CommitAuthor;
  readonly files: readonly { readonly path: string; readonly patch?: string }[];
}

/** A commit's author as git records it: a name and an email, either of which a forge may leave out. */
export interface CommitAuthor {
  readonly name?: string;
  readonly email?: string;
}

/** The author fields a forge answered, without the empty ones. */
export function authorOf(name: string | null | undefined, email: string | null | undefined): CommitAuthor | undefined {
  const n = name?.trim().slice(0, 200);
  const e = email?.trim().slice(0, 320);
  return n || e ? { ...(n ? { name: n } : {}), ...(e ? { email: e } : {}) } : undefined;
}

/** Reads one repository, signed in for it. */
export interface RepositoryReader {
  defaultBranch(): Promise<string>;
  /** The newest commits on the branch, newest first, at most `depth`. */
  list(branch: string, depth: number): Promise<string[]>;
  /** Throws the forge's 404 (or GitLab's 422 for a hash it cannot read) when it has no such commit. */
  commit(sha: string): Promise<ForgeCommit>;
  /** Whether the commit is on the branch: the branch's history holds it. */
  contains(branch: string, sha: string): Promise<boolean>;
  /** The repository's tags, each with the commit it names, at most `max`. */
  tags(max: number): Promise<{ name: string; sha: string }[]>;
  /** Whether the tag carries the commit: the tag's history holds it. */
  carries(tag: string, sha: string): Promise<boolean>;
  /** The pull or merge requests that brought the commit in; none when the forge refuses to say. */
  pulls(sha: string): Promise<ForgePull[]>;
  /** The repository's branch names, at most `max`. */
  branches(max: number): Promise<string[]>;
  /** Whether commit `of` carries commit `sha`: its history holds it, or it is that commit. */
  isAncestor(sha: string, of: string): Promise<boolean>;
  /** The pipelines that ran for the commit, newest first, at most `max`; throws the forge's 403 or 404 when it will not show them. */
  pipelines(sha: string, max: number): Promise<ForgePipeline[]>;
  /** A pipeline's jobs. */
  jobs(pipeline: string): Promise<ForgeJob[]>;
  /** A job's log as text. */
  log(job: string): Promise<string>;
  /**
   * The commits a landing at this commit brought to its branch: the commit
   * itself, and every commit its history holds that its first parent's
   * does not (`git log <sha>^1..<sha>`), at most `max`. A commit with one
   * parent landed alone.
   */
  landed(sha: string, max: number): Promise<string[]>;
  /** Every file at a ref, each with its blob's hash, so a reader fetches only what changed. Throws the forge's 404 for a ref it lacks. */
  tree(ref: string): Promise<ForgeFile[]>;
  /** One file's text at a ref. */
  file(ref: string, path: string): Promise<string>;
  /**
   * How the repository's pipelines' tests ended on each version, for the
   * pipeline runs whose test runs finished since the time given (VAN-3171).
   * Only a forge that keeps test runs has it.
   */
  tests?(since: string): Promise<ForgeTests[]>;
}

/** One pipeline run's tests on one version: the pipeline, the commit it built, when its last test run finished, and whether every one passed. */
export interface ForgeTests {
  readonly pipeline: string;
  readonly sha: string;
  readonly at: string;
  readonly passed: boolean;
}

/** A file in a tree: its path from the root, and the hash of its contents. */
export interface ForgeFile {
  readonly path: string;
  readonly sha: string;
}

/** Decodes a file the forge answered as base64. */
export const fromBase64 = (content: string): string => Buffer.from(content.replace(/\n/g, ''), 'base64').toString('utf8');

/** How a pipeline or a job stands: running until it finishes, then passed, failed, or other (cancelled, skipped, manual). */
export type RunState = 'running' | 'passed' | 'failed' | 'other';

/** A pipeline the forge ran for a commit: a GitHub Actions workflow run, a GitLab pipeline, or an Azure Pipelines build. */
export interface ForgePipeline {
  readonly id: string;
  readonly state: RunState;
  /** When it finished, once it has. */
  readonly at?: string | undefined;
  /** Which pipeline it is, where a commit may run several: the workflow or the definition, or the ref it ran on. */
  readonly name?: string | undefined;
  /** Its page at the forge. */
  readonly url?: string | undefined;
  /** For one that ended `other`: whether somebody stopped it, it had nothing to do, or it waits for somebody to press on. */
  readonly how?: 'cancelled' | 'skipped' | 'waits' | undefined;
}

/** One job of a pipeline. */
export interface ForgeJob {
  readonly id: string;
  readonly name: string;
  readonly state: RunState;
}

/** A pull or merge request, as far as the keys it names. */
export interface ForgePull {
  readonly title: string;
  readonly body: string;
  /** The branch it came from. */
  readonly branch: string;
  /** The commit it was merged as, once it was: a squash or a rebase lands another commit than the one asked about. */
  readonly landed?: string | undefined;
  /** It was closed and never merged. */
  readonly closed?: boolean | undefined;
}

/** A forge for one run: the host its repositories are named under, and a reader per repository. */
export interface Forge {
  readonly host: string;
  repository(repo: string): Promise<RepositoryReader>;
}

/** The most commits one list call asks for; GitHub and GitLab cap a page at 100. */
export const PAGE = 100;

/** Pages through a newest-first list until it has `depth` rows or the forge runs out. */
export async function listed<T>(depth: number, page: (n: number, per: number) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let n = 1; out.length < depth; n++) {
    const per = Math.min(PAGE, depth - out.length);
    const rows = await page(n, per);
    out.push(...rows);
    if (rows.length < per) break;
  }
  return out;
}
