/**
 * Where a session stands in git, for its run's beat (VAN-3080): the
 * repository by its origin, the branch, the commit, and how many files are
 * not committed. A folder that is not a repository, or a git that does not
 * answer in time, gives none; a beat never waits long on git.
 */
import { execFile } from 'node:child_process';

export interface GitFacts {
  readonly repository?: string;
  readonly branch?: string;
  readonly commit?: string;
  readonly uncommitted?: number;
}

/** How long one git call may take before the beat goes without its facts. */
const GIT_TIMEOUT_MS = 2_000;

const git = (cwd: string, args: readonly string[]): Promise<string | undefined> =>
  new Promise((resolve) => {
    execFile('git', [...args], { cwd, timeout: GIT_TIMEOUT_MS, maxBuffer: 1 << 20 }, (err, stdout) => resolve(err ? undefined : stdout));
  });

/** An origin as a host and path: `git@github.com:a/b.git` and `https://github.com/a/b` both read `github.com/a/b`. */
export function repositoryOf(origin: string): string | undefined {
  const url = origin.trim();
  if (!url) return undefined;
  const scp = /^[\w.-]+@([^:]+):(.+)$/.exec(url);
  const path = scp ? `${scp[1]}/${scp[2]}` : url.replace(/^[a-z+]+:\/\/(?:[^@/]+@)?/i, '');
  return path.replace(/\.git$/, '').replace(/\/+$/, '');
}

/** Reads `git status --porcelain=v2 --branch`: the commit, the branch, and the count of changed and untracked paths. */
export function statusFacts(status: string): Omit<GitFacts, 'repository'> {
  let commit: string | undefined;
  let branch: string | undefined;
  let uncommitted = 0;
  for (const line of status.split('\n')) {
    if (line.startsWith('# branch.oid ')) commit = line.slice(13).trim();
    else if (line.startsWith('# branch.head ')) branch = line.slice(14).trim();
    else if (line && !line.startsWith('#')) uncommitted++;
  }
  return { ...(commit && commit !== '(initial)' ? { commit } : {}), ...(branch && branch !== '(detached)' ? { branch } : {}), uncommitted };
}

/** Where the folder stands in git, or none when it is not a repository. */
export async function gitFacts(cwd: string = process.cwd()): Promise<GitFacts | undefined> {
  const status = await git(cwd, ['status', '--porcelain=v2', '--branch']);
  if (status === undefined) return undefined;
  const origin = await git(cwd, ['remote', 'get-url', 'origin']);
  const repository = origin ? repositoryOf(origin) : undefined;
  return { ...(repository ? { repository } : {}), ...statusFacts(status) };
}
