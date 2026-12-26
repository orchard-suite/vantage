/**
 * The git connector's reads from GitLab, on gitlab.com or a self-hosted
 * server, through API v4. It signs in with a token held as the connector's
 * secret (VAN-2002), sent as `PRIVATE-TOKEN`: a personal, group, or project
 * access token with `read_api` or `read_repository`; pipelines and job logs
 * need `read_api` (VAN-3070). Without one it reads public projects only. A project is named by its full path, groups and
 * subgroups included.
 */
import { fetchJson, fetchOk, HttpError, type ConnectorContext } from '../../connector.ts';
import { authorOf, fromBase64, listed, PAGE, type Forge, type ForgePipeline, type RunState } from './forge.ts';

interface ListedCommit {
  id: string;
  message: string;
  committed_date?: string;
  author_name?: string | null;
  author_email?: string | null;
}

interface FileDiff {
  new_path: string;
  diff?: string;
}

/** The most files one commit keeps, as the batch allows. */
const FILES_MAX = 300;
/** The most files one tree read lists. */
const TREE_MAX = 10_000;

const RUNNING = new Set(['created', 'waiting_for_resource', 'preparing', 'pending', 'running', 'scheduled', 'waiting_for_callback']);

/** A pipeline or a job as GitLab states it. */
function runState(status: string): RunState {
  if (RUNNING.has(status)) return 'running';
  return status === 'success' ? 'passed' : status === 'failed' ? 'failed' : 'other';
}

/** What an ended pipeline that neither passed nor failed is: stopped, with nothing to do, or waiting for a person to press its manual job. */
const HOW: Readonly<Record<string, ForgePipeline['how']>> = { canceled: 'cancelled', canceling: 'cancelled', skipped: 'skipped', manual: 'waits' };

/** The host a project is named under: the API's own host, gitlab.com for the cloud. */
export function gitlabHost(apiUrl: string): string {
  return new URL(apiUrl).host;
}

export async function gitlabForge(ctx: ConnectorContext<{ token?: string | undefined }>, base: string): Promise<Forge> {
  const { config, log } = ctx;
  const headers: Record<string, string> = config.token !== undefined ? { 'private-token': await ctx.secrets(config.token) } : {};
  log.debug('gitlab sign-in', { as: config.token !== undefined ? 'token' : 'none' });
  return {
    host: gitlabHost(base),
    async repository(repo) {
      const project = `${base}/projects/${encodeURIComponent(repo)}`;
      const get = <T>(path: string, expected?: readonly number[]): Promise<T> => fetchJson<T>(ctx, `${project}${path}`, { headers, ...(expected ? { expected } : {}) });
      // The list answers each commit's message and time, so a commit not kept costs one more call, for its diff.
      const seen = new Map<string, ListedCommit>();
      // The tags that hold a commit, read once a commit: GitLab answers them all, where GitHub answers one tag at a time.
      const tagsOf = new Map<string, Promise<Set<string>>>();
      const holding = (sha: string): Promise<Set<string>> => {
        let hit = tagsOf.get(sha);
        if (!hit) tagsOf.set(sha, (hit = listed(10_000, (n) => get<{ type: string; name: string }[]>(`/repository/commits/${sha}/refs?type=tag&per_page=${PAGE}&page=${n}`)).then((refs) => new Set(refs.map((r) => r.name)))));
        return hit;
      };
      return {
        defaultBranch: async () => (await get<{ default_branch: string }>('')).default_branch,
        async list(branch, depth) {
          const rows = await listed(depth, (n, per) => get<ListedCommit[]>(`/repository/commits?ref_name=${encodeURIComponent(branch)}&per_page=${per}&page=${n}`));
          for (const r of rows) seen.set(r.id, r);
          return rows.map((r) => r.id);
        },
        async contains(branch, sha) {
          // The branches that hold a commit, a page at a time, until the branch is among them.
          for (let n = 1; ; n++) {
            const refs = await get<{ type: string; name: string }[]>(`/repository/commits/${sha}/refs?type=branch&per_page=${PAGE}&page=${n}`);
            if (refs.some((r) => r.name === branch)) return true;
            if (refs.length < PAGE) return false;
          }
        },
        tags: async (max) => (await listed(max, (n, per) => get<{ name: string; commit: { id: string } }[]>(`/repository/tags?per_page=${per}&page=${n}`))).map((t) => ({ name: t.name, sha: t.commit.id })),
        carries: async (tag, sha) => (await holding(sha)).has(tag),
        // The merge base of a commit and a later one is the earlier commit exactly when the later one's history holds it.
        // A deployment whose commit this project does not have carries nothing.
        isAncestor: async (sha, of) => {
          if (sha === of) return true;
          try {
            return (await get<{ id: string }>(`/repository/merge_base?refs[]=${sha}&refs[]=${of}`, [400, 404])).id === sha;
          } catch (err) {
            if (err instanceof HttpError && (err.status === 400 || err.status === 404)) return false;
            throw err;
          }
        },
        branches: async (max) => (await listed(max, (n, per) => get<{ name: string }[]>(`/repository/branches?per_page=${per}&page=${n}`))).map((b) => b.name),
        async pulls(sha) {
          try {
            const rows = await get<{ title: string; description: string | null; source_branch: string; state?: string; merge_commit_sha?: string | null; squash_commit_sha?: string | null; sha?: string | null }[]>(`/repository/commits/${sha}/merge_requests`);
            return rows.map((r) => {
              // A fast-forward merge makes no commit of its own: it lands the request's last one.
              const landed = r.state === 'merged' ? (r.merge_commit_sha ?? r.squash_commit_sha ?? r.sha) : undefined;
              return { title: r.title, body: r.description ?? '', branch: r.source_branch, ...(landed ? { landed } : {}), ...(r.state === 'closed' ? { closed: true } : {}) };
            });
          } catch (err) {
            if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return [];
            throw err;
          }
        },
        pipelines: async (sha, max) =>
          (await get<{ id: number; status: string; updated_at?: string; ref?: string; web_url?: string }[]>(`/pipelines?sha=${sha}&per_page=${Math.min(max, PAGE)}&order_by=id&sort=desc`)).map((p) => {
            const state = runState(p.status);
            const how = state === 'other' ? HOW[p.status] : undefined;
            return { id: String(p.id), state, ...(state !== 'running' && p.updated_at ? { at: p.updated_at } : {}), ...(p.ref ? { name: p.ref } : {}), ...(p.web_url ? { url: p.web_url } : {}), ...(how ? { how } : {}) };
          }),
        jobs: async (pipeline) => (await get<{ id: number; name: string; status: string }[]>(`/pipelines/${pipeline}/jobs?per_page=${PAGE}`)).map((j) => ({ id: String(j.id), name: j.name, state: runState(j.status) })),
        log: async (job) => (await fetchOk(ctx, `${project}/jobs/${job}/trace`, { headers })).text(),
        async landed(sha, max) {
          const d = await get<{ id: string; parent_ids?: string[] }>(`/repository/commits/${sha}`);
          const parents = d.parent_ids ?? [];
          if (parents.length < 2) return [d.id];
          const range = await get<{ commits: { id: string }[] }>(`/repository/compare?from=${parents[0]}&to=${d.id}&straight=false`);
          return [...new Set([d.id, ...range.commits.map((c) => c.id)])].slice(0, max);
        },
        tree: async (ref) => (await listed(TREE_MAX, (n, per) => get<{ path: string; type: string; id: string }[]>(`/repository/tree?ref=${encodeURIComponent(ref)}&recursive=true&per_page=${per}&page=${n}`))).filter((f) => f.type === 'blob').map((f) => ({ path: f.path, sha: f.id })),
        file: async (ref, path) => fromBase64((await get<{ content: string }>(`/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`)).content),
        async commit(sha) {
          const c = seen.get(sha) ?? (await get<ListedCommit>(`/repository/commits/${sha}`));
          const files = await listed(FILES_MAX, (n) => get<FileDiff[]>(`/repository/commits/${sha}/diff?per_page=${PAGE}&page=${n}`));
          const author = authorOf(c.author_name, c.author_email);
          return { sha: c.id, ...(c.committed_date ? { at: c.committed_date } : {}), message: c.message, ...(author ? { author } : {}), files: files.map((f) => ({ path: f.new_path, ...(f.diff ? { patch: f.diff } : {}) })) };
        },
      };
    },
  };
}
