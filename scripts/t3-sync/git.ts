/**
 * The upstream repository through git: a mirror kept in the user's cache,
 * fetched on every run, read at the branch's head.
 */
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Commit, Upstream } from './compare.ts';

function git(dir: string | undefined, args: readonly string[], allowFail = false): string {
  const cmd = dir ? ['git', '-C', dir, ...args] : ['git', ...args];
  const r = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe' });
  if (r.exitCode !== 0) {
    if (allowFail) return '';
    throw new Error(`${cmd.join(' ')} failed: ${r.stderr.toString().trim()}`);
  }
  return r.stdout.toString();
}

/** Clone the mirror when it is missing, then fetch the branch. */
export function refreshMirror(dir: string, repo: string, branch: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dirname(dir), { recursive: true });
    git(undefined, ['clone', '--quiet', '--no-checkout', repo, dir]);
  }
  git(dir, ['fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`]);
}

const SEP = '\x1f';

function commits(out: string): Commit[] {
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [sha = '', date = '', subject = ''] = line.split(SEP);
      return { sha, date, subject };
    });
}

export class GitUpstream implements Upstream {
  readonly head: string;
  readonly headDate: string;
  readonly files: ReadonlySet<string>;
  private readonly renames = new Map<string, Map<string, string>>();
  private readonly logs = new Map<string, readonly Commit[]>();
  private readonly changes = new Map<string, readonly Commit[]>();

  constructor(private readonly dir: string, branch: string) {
    this.head = git(dir, ['rev-parse', `refs/remotes/origin/${branch}`]).trim();
    this.headDate = git(dir, ['show', '-s', '--format=%cs', this.head]).trim();
    this.files = new Set(git(dir, ['ls-tree', '-r', '--name-only', this.head]).split('\n').filter(Boolean));
  }

  commitsSince(sha: string, path: string): readonly Commit[] {
    const key = `${sha}:${path}`;
    let found = this.logs.get(key);
    if (!found) {
      found = commits(git(this.dir, ['log', `--format=%H${SEP}%cs${SEP}%s`, `${sha}..${this.head}`, '--', path]));
      this.logs.set(key, found);
    }
    return found;
  }

  renamedTo(sha: string, path: string): string | undefined {
    let map = this.renames.get(sha);
    if (!map) {
      map = new Map();
      for (const line of git(this.dir, ['diff', '--name-status', '-M', sha, this.head]).split('\n')) {
        const [status, from, to] = line.split('\t');
        if (status?.startsWith('R') && from && to) map.set(from, to);
      }
      this.renames.set(sha, map);
    }
    return map.get(path);
  }

  read(path: string): string {
    return git(this.dir, ['show', `${this.head}:${path}`]);
  }

  readAt(sha: string, path: string): string | undefined {
    const r = Bun.spawnSync(['git', '-C', this.dir, 'show', `${sha}:${path}`], { stdout: 'pipe', stderr: 'ignore' });
    return r.exitCode === 0 ? r.stdout.toString() : undefined;
  }

  diff(sha: string, path: string): string {
    return git(this.dir, ['diff', sha, this.head, '--', path]);
  }

  /** Commits since `from` with the files each touched, newest first; none when `from` is unknown here. */
  changesSince(from: string): readonly Commit[] {
    let found = this.changes.get(from);
    if (!found) {
      found = this.readChanges(from);
      this.changes.set(from, found);
    }
    return found;
  }

  private readChanges(from: string): Commit[] {
    if (!git(this.dir, ['cat-file', '-t', from], true)) return [];
    const out = git(this.dir, ['log', `--format=@@${SEP}%H${SEP}%cs${SEP}%s`, '--name-only', `${from}..${this.head}`]);
    const found: Commit[] = [];
    let files: string[] = [];
    let at: Omit<Commit, 'files'> | undefined;
    const flush = () => {
      if (at) found.push({ ...at, files });
    };
    for (const line of out.split('\n')) {
      if (line.startsWith(`@@${SEP}`)) {
        flush();
        const [, sha = '', date = '', subject = ''] = line.split(SEP);
        at = { sha, date, subject };
        files = [];
      } else if (line) files.push(line);
    }
    flush();
    return found;
  }
}
