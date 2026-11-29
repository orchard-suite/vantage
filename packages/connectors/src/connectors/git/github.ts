/**
 * The git connector's reads from GitHub or a GitHub Enterprise server. It
 * signs in with a token or as a GitHub App (`../github/app.ts`); an app's
 * token asks for contents, metadata, and pull requests, and for contents
 * and metadata alone where the installation has not granted pull requests.
 */
import { fetchJson, HttpError, type ConnectorContext } from '../../connector.ts';
import { githubSigner, type GithubApp, type GithubPermissions } from '../github/app.ts';
import { listed, type Forge } from './forge.ts';

interface CommitDetail {
  sha: string;
  commit: { message: string; committer?: { date?: string } | null };
  files?: { filename: string; patch?: string }[];
}

/** What reading commits and their diffs needs, and nothing more. */
export const GIT_PERMISSIONS: GithubPermissions = { contents: 'read', metadata: 'read' };

/** Reading the pull request that brought a commit in (VAN-3059): asked for, and done without where an installation has not granted it. */
export const GIT_PULL_PERMISSIONS = { permissions: { pull_requests: 'read' }, refused: 'git pull requests not granted' } as const;

/** The host a repository is named under: github.com for the public API, the server's own host for Enterprise. */
export function repositoryHost(apiUrl: string): string {
  const u = new URL(apiUrl);
  return u.hostname === 'api.github.com' ? 'github.com' : u.hostname;
}

export async function githubForge(ctx: ConnectorContext<{ token?: string | undefined; app?: GithubApp | undefined }>, base: string): Promise<Forge> {
  const signer = await githubSigner(ctx, base, GIT_PERMISSIONS, GIT_PULL_PERMISSIONS);
  return {
    host: repositoryHost(base),
    async repository(repo) {
      const headers = await signer(repo);
      const get = <T>(path: string, expected?: readonly number[]): Promise<T> => fetchJson<T>(ctx, `${base}/repos/${repo}${path}`, { headers, ...(expected ? { expected } : {}) });
      // Once the forge hides pull requests from this token, the run stops asking.
      let pullsHidden = false;
      const holds = async (ref: string, sha: string): Promise<boolean> => ['identical', 'behind'].includes((await get<{ status: string }>(`/compare/${encodeURIComponent(ref)}...${sha}?per_page=1`)).status);
      return {
        defaultBranch: async () => (await get<{ default_branch: string }>('')).default_branch,
        list: async (branch, depth) => (await listed(depth, (n, per) => get<{ sha: string }[]>(`/commits?sha=${encodeURIComponent(branch)}&per_page=${per}&page=${n}`))).map((r) => r.sha),
        // The compare of ref...sha is behind (or identical) when the ref's history holds the commit.
        contains: async (branch, sha) => holds(branch, sha),
        tags: async (max) => (await listed(max, (n, per) => get<{ name: string; commit: { sha: string } }[]>(`/tags?per_page=${per}&page=${n}`))).map((t) => ({ name: t.name, sha: t.commit.sha })),
        carries: async (tag, sha) => holds(tag, sha),
        // A deployment whose commit this repository does not have (the catalog tied it here by mistake) carries nothing.
        isAncestor: async (sha, of) => {
          try {
            return ['identical', 'behind'].includes((await get<{ status: string }>(`/compare/${of}...${sha}?per_page=1`, [404, 422])).status);
          } catch (err) {
            if (err instanceof HttpError && (err.status === 404 || err.status === 422)) return false;
            throw err;
          }
        },
        branches: async (max) => (await listed(max, (n, per) => get<{ name: string }[]>(`/branches?per_page=${per}&page=${n}`))).map((b) => b.name),
        async pulls(sha) {
          if (pullsHidden) return [];
          try {
            const rows = await get<{ title: string; body: string | null; head: { ref: string } }[]>(`/commits/${sha}/pulls?per_page=10`, [403, 404]);
            return rows.map((r) => ({ title: r.title, body: r.body ?? '', branch: r.head.ref }));
          } catch (err) {
            // An app token without pull request read, or a forge that hides them: the commit's own message still names its items.
            if (err instanceof HttpError && (err.status === 403 || err.status === 404)) {
              pullsHidden = true;
              return [];
            }
            throw err;
          }
        },
        async commit(sha) {
          const d = await get<CommitDetail>(`/commits/${sha}`);
          const at = d.commit.committer?.date;
          return { sha: d.sha, ...(at ? { at } : {}), message: d.commit.message, files: (d.files ?? []).map((f) => ({ path: f.filename, ...(f.patch !== undefined ? { patch: f.patch } : {}) })) };
        },
      };
    },
  };
}
