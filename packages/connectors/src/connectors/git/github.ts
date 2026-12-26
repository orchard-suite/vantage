/**
 * The git connector's reads from GitHub or a GitHub Enterprise server. It
 * signs in with a token or as a GitHub App (`../github/app.ts`); an app's
 * token asks for contents and metadata, and for pull requests and Actions
 * where the installation has granted them (VAN-3059, VAN-3070).
 */
import { fetchJson, fetchOk, HttpError, type ConnectorContext } from '../../connector.ts';
import { githubSigner, type GithubApp, type GithubPermissions } from '../github/app.ts';
import { authorOf, fromBase64, listed, type Forge, type ForgePipeline, type RunState } from './forge.ts';

interface CommitDetail {
  sha: string;
  commit: { message: string; author?: { name?: string; email?: string } | null; committer?: { date?: string } | null };
  files?: { filename: string; patch?: string }[];
}

/** What reading commits and their diffs needs, and nothing more. */
export const GIT_PERMISSIONS: GithubPermissions = { contents: 'read', metadata: 'read' };

/** Reading the pull request that brought a commit in (VAN-3059): asked for, and done without where an installation has not granted it. */
export const GIT_PULL_PERMISSIONS = { permissions: { pull_requests: 'read' }, refused: 'git pull requests not granted' } as const;

/** Reading a commit's workflow runs and their logs (VAN-3070): asked for, and done without where an installation has not granted it. */
export const GIT_ACTIONS_PERMISSIONS = { permissions: { actions: 'read' }, refused: 'git actions not granted' } as const;

/** A workflow run or a job as GitHub states it. */
function runState(status: string, conclusion: string | null): RunState {
  if (status !== 'completed') return 'running';
  if (conclusion === 'success') return 'passed';
  return conclusion === 'failure' || conclusion === 'timed_out' || conclusion === 'startup_failure' ? 'failed' : 'other';
}

/** What an ended run that neither passed nor failed is: stopped, with nothing to do, or waiting for a person. */
const HOW: Readonly<Record<string, ForgePipeline['how']>> = { cancelled: 'cancelled', stale: 'cancelled', skipped: 'skipped', neutral: 'skipped', action_required: 'waits' };

/** The host a repository is named under: github.com for the public API, the server's own host for Enterprise. */
export function repositoryHost(apiUrl: string): string {
  const u = new URL(apiUrl);
  return u.hostname === 'api.github.com' ? 'github.com' : u.hostname;
}

export async function githubForge(ctx: ConnectorContext<{ token?: string | undefined; app?: GithubApp | undefined }>, base: string): Promise<Forge> {
  const signer = await githubSigner(ctx, base, GIT_PERMISSIONS, [GIT_PULL_PERMISSIONS, GIT_ACTIONS_PERMISSIONS]);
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
            const rows = await get<{ title: string; body: string | null; head: { ref: string }; state?: string; merged_at?: string | null; merge_commit_sha?: string | null }[]>(`/commits/${sha}/pulls?per_page=10`, [403, 404]);
            return rows.map((r) => ({ title: r.title, body: r.body ?? '', branch: r.head.ref, ...(r.merged_at && r.merge_commit_sha ? { landed: r.merge_commit_sha } : {}), ...(r.state === 'closed' && !r.merged_at ? { closed: true } : {}) }));
          } catch (err) {
            // An app token without pull request read, or a forge that hides them: the commit's own message still names its items.
            if (err instanceof HttpError && (err.status === 403 || err.status === 404)) {
              pullsHidden = true;
              return [];
            }
            throw err;
          }
        },
        pipelines: async (sha, max) =>
          (await get<{ workflow_runs: { id: number; name?: string | null; html_url?: string; status: string; conclusion: string | null; updated_at?: string }[] }>(`/actions/runs?head_sha=${sha}&per_page=${Math.min(max, 100)}`)).workflow_runs.map((r) => {
            const state = runState(r.status, r.conclusion);
            const how = state === 'other' ? HOW[r.conclusion ?? ''] : undefined;
            return { id: String(r.id), state, ...(state !== 'running' && r.updated_at ? { at: r.updated_at } : {}), ...(r.name ? { name: r.name } : {}), ...(r.html_url ? { url: r.html_url } : {}), ...(how ? { how } : {}) };
          }),
        jobs: async (pipeline) => (await get<{ jobs: { id: number; name: string; status: string; conclusion: string | null }[] }>(`/actions/runs/${pipeline}/jobs?per_page=100`)).jobs.map((j) => ({ id: String(j.id), name: j.name, state: runState(j.status, j.conclusion) })),
        // GitHub answers a job's log with a redirect to a signed address, read without the token.
        async log(job) {
          const res = await fetchOk(ctx, `${base}/repos/${repo}/actions/jobs/${job}/logs`, { headers, redirect: 'manual' });
          const to = res.headers.get('location');
          if (!to) return res.text();
          return (await fetchOk(ctx, to)).text();
        },
        async landed(sha, max) {
          const d = await get<{ sha: string; parents: { sha: string }[] }>(`/commits/${sha}`);
          const first = d.parents[0]?.sha;
          if (!first || d.parents.length < 2) return [d.sha];
          const range = await listed(max, (n, per) => get<{ commits: { sha: string }[] }>(`/compare/${first}...${d.sha}?per_page=${per}&page=${n}`).then((r) => r.commits));
          return [...new Set([d.sha, ...range.map((c) => c.sha)])].slice(0, max);
        },
        async tree(ref) {
          const t = await get<{ tree: { path: string; type: string; sha: string }[]; truncated?: boolean }>(`/git/trees/${encodeURIComponent(ref)}?recursive=1`);
          if (t.truncated) ctx.log.warn('git tree cut short', { repository: repo, ref });
          return t.tree.filter((f) => f.type === 'blob').map((f) => ({ path: f.path, sha: f.sha }));
        },
        file: async (ref, path) => fromBase64((await get<{ content: string }>(`/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`)).content),
        async commit(sha) {
          const d = await get<CommitDetail>(`/commits/${sha}`);
          const at = d.commit.committer?.date;
          const author = authorOf(d.commit.author?.name, d.commit.author?.email);
          return { sha: d.sha, ...(at ? { at } : {}), message: d.commit.message, ...(author ? { author } : {}), files: (d.files ?? []).map((f) => ({ path: f.filename, ...(f.patch !== undefined ? { patch: f.patch } : {}) })) };
        },
      };
    },
  };
}
