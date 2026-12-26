/**
 * The git connector's reads from Azure DevOps (VAN-3098): Azure DevOps
 * Services at `https://dev.azure.com/<organization>`, or a server's
 * collection URL, through the REST API at version 7.1. It signs in with a
 * personal access token held as the connector's secret (VAN-2002), sent as
 * basic auth with an empty user: Code (Read) reads commits, Build (Read)
 * reads pipelines and their logs (VAN-3070), and Test Management (Read)
 * reads the test runs a pipeline ran (VAN-3171). Without one it reads
 * public projects only. A repository is named project/repository, under
 * the organization's host and path (`dev.azure.com/<organization>`).
 *
 * Azure DevOps answers no diff text, so a commit's files carry no patch.
 * It finds no build by commit either: a commit's pipelines are the
 * repository's newest builds whose source is that commit. Test runs are
 * kept per project, by when they last changed, each naming its build: a
 * build of the repository has passed its tests when every run of it
 * completed with every test passed or not applicable.
 */
import { fetchJson, fetchOk, HttpError, type ConnectorContext } from '../../connector.ts';
import { authorOf, listed, PAGE, type Forge, type ForgePull, type ForgeTests, type RunState } from './forge.ts';

const API = 'api-version=7.1';

/** The most files one commit keeps, as the batch allows. */
const FILES_MAX = 300;

/** The newest builds of a repository read to find a commit's pipelines. */
const BUILDS_READ = 100;

interface Person {
  name?: string | null;
  email?: string | null;
  date?: string | null;
}

interface AzureCommit {
  commitId: string;
  comment: string;
  commentTruncated?: boolean;
  author?: Person | null;
  committer?: Person | null;
}

interface Ref {
  name: string;
  objectId: string;
  peeledObjectId?: string | null;
}

interface Build {
  id: number;
  status: string;
  result?: string | null;
  sourceVersion?: string | null;
  finishTime?: string | null;
  definition?: { name: string } | null;
  _links?: { web?: { href: string } } | null;
  repository?: { id: string } | null;
}

interface TestRun {
  state: string;
  completedDate?: string | null;
  totalTests?: number | null;
  passedTests?: number | null;
  notApplicableTests?: number | null;
  buildConfiguration?: { id: number } | null;
}

/** The longest span one test run query may cover. */
const TEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** The most builds one call reads by id. */
const BUILDS_PER_READ = 100;

/** Whether a test run completed with every test passed or not applicable. */
const runPassed = (r: TestRun): boolean => r.state === 'Completed' && (r.totalTests ?? 0) > 0 && (r.passedTests ?? 0) + (r.notApplicableTests ?? 0) === r.totalTests;

/**
 * Each build's tests from its test runs: when the last finished, and
 * whether every one passed. A build with a run still going is left out.
 */
export function buildTests(runs: readonly TestRun[]): Map<number, { at: string; passed: boolean }> {
  const out = new Map<number, { at: string; passed: boolean }>();
  const going = new Set<number>();
  for (const r of runs) {
    const id = r.buildConfiguration?.id;
    if (id === undefined) continue;
    if (r.state !== 'Completed' && r.state !== 'Aborted' && r.state !== 'NeedsInvestigation') going.add(id);
    const at = r.completedDate ? new Date(r.completedDate).toISOString() : '';
    const was = out.get(id);
    out.set(id, { at: was && was.at > at ? was.at : at, passed: (was?.passed ?? true) && runPassed(r) });
  }
  for (const id of going) out.delete(id);
  for (const [id, t] of out) if (!t.at) out.delete(id);
  return out;
}

interface TimelineRecord {
  type: string;
  name: string;
  state?: string | null;
  result?: string | null;
  log?: { id: number } | null;
}

interface PullRequest {
  pullRequestId: number;
  title: string;
  description?: string | null;
  sourceRefName: string;
  status?: string;
  lastMergeCommit?: { commitId: string } | null;
}

/** A build or a job as Azure Pipelines states it. */
function runState(status: string | null | undefined, result: string | null | undefined): RunState {
  if (status !== 'completed') return 'running';
  return result === 'succeeded' ? 'passed' : result === 'failed' ? 'failed' : 'other';
}

/** The host and path repositories are named under: `dev.azure.com/<organization>`, or a server's collection. */
export function azureDevopsHost(apiUrl: string): string {
  const u = new URL(apiUrl);
  return `${u.host}${u.pathname.replace(/\/+$/, '')}`;
}

const strip = (ref: string, prefix: string): string => (ref.startsWith(prefix) ? ref.slice(prefix.length) : ref);

export async function azureDevopsForge(ctx: ConnectorContext<{ token?: string | undefined }>, base: string): Promise<Forge> {
  const { config, log } = ctx;
  const headers: Record<string, string> = config.token !== undefined ? { authorization: `Basic ${Buffer.from(`:${await ctx.secrets(config.token)}`).toString('base64')}` } : {};
  log.debug('azure devops sign-in', { as: config.token !== undefined ? 'token' : 'none' });
  // A project's test runs are read once a run, for every repository in it.
  const testRuns = new Map<string, Promise<TestRun[]>>();
  const runsOf = (project: string, since: string): Promise<TestRun[]> => {
    const key = `${project} ${since}`;
    let found = testRuns.get(key);
    if (!found) {
      found = readTestRuns(project, since);
      testRuns.set(key, found);
    }
    return found;
  };
  const readTestRuns = async (project: string, since: string): Promise<TestRun[]> => {
    const out: TestRun[] = [];
    const end = ctx.now().getTime();
    for (let from = new Date(since).getTime(); from < end; from += TEST_WINDOW_MS) {
      const to = new Date(Math.min(end, from + TEST_WINDOW_MS)).toISOString();
      let token: string | null = null;
      do {
        const url = `${project}/_apis/test/runs?minLastUpdatedDate=${new Date(from).toISOString()}&maxLastUpdatedDate=${to}&includeRunDetails=true${token ? `&continuationToken=${encodeURIComponent(token)}` : ''}&${API}`;
        const res = await fetchOk(ctx, url, { headers });
        out.push(...((await res.json()) as { value: TestRun[] }).value);
        token = res.headers.get('x-ms-continuationtoken');
      } while (token);
    }
    return out;
  };
  return {
    host: azureDevopsHost(base),
    async repository(path) {
      const at = path.indexOf('/');
      const project = `${base}/${encodeURIComponent(path.slice(0, at))}`;
      const repo = `${project}/_apis/git/repositories/${encodeURIComponent(path.slice(at + 1))}`;
      const q = (url: string): string => `${url}${url.includes('?') ? '&' : '?'}${API}`;
      const get = <T>(url: string, expected?: readonly number[]): Promise<T> => fetchJson<T>(ctx, q(url), { headers, ...(expected ? { expected } : {}) });
      // The list answers each commit's author, time, and message, cut when long; a commit not kept costs one call for its files.
      const seen = new Map<string, AzureCommit>();
      let id: Promise<string> | undefined;
      const repositoryId = (): Promise<string> => (id ??= get<{ id: string }>(repo).then((r) => r.id));
      // Whether `target` holds commit `sha`: their common commit is `sha` itself.
      const holds = async (sha: string, target: string, type: 'branch' | 'tag' | 'commit'): Promise<boolean> => {
        if (type === 'commit' && target === sha) return true;
        try {
          const d = await get<{ commonCommit?: string | null }>(`${repo}/diffs/commits?baseVersion=${sha}&baseVersionType=commit&targetVersion=${encodeURIComponent(target)}&targetVersionType=${type}&$top=1`, [400, 404]);
          return d.commonCommit === sha;
        } catch (err) {
          if (err instanceof HttpError && (err.status === 400 || err.status === 404)) return false;
          throw err;
        }
      };
      return {
        defaultBranch: async () => strip((await get<{ defaultBranch?: string | null }>(repo)).defaultBranch ?? 'refs/heads/main', 'refs/heads/'),
        async list(branch, depth) {
          const rows = await listed(depth, (n, per) => get<{ value: AzureCommit[] }>(`${repo}/commits?searchCriteria.itemVersion.version=${encodeURIComponent(branch)}&searchCriteria.itemVersion.versionType=branch&searchCriteria.$top=${per}&searchCriteria.$skip=${(n - 1) * PAGE}`).then((r) => r.value));
          for (const r of rows) seen.set(r.commitId, r);
          return rows.map((r) => r.commitId);
        },
        contains: (branch, sha) => holds(sha, branch, 'branch'),
        tags: async (max) => (await get<{ value: Ref[] }>(`${repo}/refs?filter=tags/&peelTags=true&$top=${max}`)).value.map((r) => ({ name: strip(r.name, 'refs/tags/'), sha: r.peeledObjectId || r.objectId })),
        carries: (tag, sha) => holds(sha, tag, 'tag'),
        isAncestor: (sha, of) => holds(sha, of, 'commit'),
        branches: async (max) => (await get<{ value: Ref[] }>(`${repo}/refs?filter=heads/&$top=${max}`)).value.map((r) => strip(r.name, 'refs/heads/')),
        async pulls(sha) {
          // A pull request completed into this commit, or one that carried it.
          try {
            const res = await fetchJson<{ results: Record<string, PullRequest[]>[] }>(ctx, q(`${repo}/pullrequestquery`), {
              method: 'POST',
              headers: { ...headers, 'content-type': 'application/json' },
              body: JSON.stringify({ queries: [{ type: 'lastMergeCommit', items: [sha] }, { type: 'commit', items: [sha] }] }),
              expected: [403, 404],
            });
            const found = new Map<number, ForgePull>();
            for (const pr of res.results.flatMap((r) => r[sha] ?? [])) found.set(pr.pullRequestId, { title: pr.title, body: pr.description ?? '', branch: strip(pr.sourceRefName, 'refs/heads/'), ...(pr.status === 'completed' && pr.lastMergeCommit ? { landed: pr.lastMergeCommit.commitId } : {}), ...(pr.status === 'abandoned' ? { closed: true } : {}) });
            return [...found.values()];
          } catch (err) {
            if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return [];
            throw err;
          }
        },
        async pipelines(sha, max) {
          const builds = await get<{ value: Build[] }>(`${project}/_apis/build/builds?repositoryId=${await repositoryId()}&repositoryType=TfsGit&queryOrder=queueTimeDescending&$top=${BUILDS_READ}`);
          return builds.value
            .filter((b) => b.sourceVersion === sha)
            .slice(0, max)
            .map((b) => {
              const state = runState(b.status, b.result);
              return { id: String(b.id), state, ...(state !== 'running' && b.finishTime ? { at: b.finishTime } : {}), ...(b.definition ? { name: b.definition.name } : {}), ...(b._links?.web ? { url: b._links.web.href } : {}), ...(b.result === 'canceled' ? { how: 'cancelled' as const } : {}) };
            });
        },
        // A job is named by its build and its log, so its log is read without the timeline again.
        jobs: async (pipeline) =>
          (await get<{ records: TimelineRecord[] }>(`${project}/_apis/build/builds/${pipeline}/timeline`)).records
            .filter((r) => r.type === 'Job' && r.log)
            .map((r) => ({ id: `${pipeline}/${r.log!.id}`, name: r.name, state: runState(r.state, r.result) })),
        log: async (job) => {
          const [build, logId] = job.split('/');
          return (await fetchOk(ctx, q(`${project}/_apis/build/builds/${build}/logs/${logId}`), { headers: { ...headers, accept: 'text/plain' } })).text();
        },
        async landed(sha, max) {
          const d = await get<{ commitId: string; parents?: string[] }>(`${repo}/commits/${sha}`);
          const parents = d.parents ?? [];
          if (parents.length < 2) return [d.commitId];
          // The history of the commit, down to where its first parent's begins.
          const range = await get<{ value: { commitId: string }[] }>(`${repo}/commits?searchCriteria.itemVersion.version=${d.commitId}&searchCriteria.itemVersion.versionType=commit&searchCriteria.compareVersion.version=${parents[0]}&searchCriteria.compareVersion.versionType=commit&searchCriteria.$top=${max}`);
          // Only what the first parent's history does not hold landed here.
          const out = [d.commitId];
          for (const c of range.value) if (!out.includes(c.commitId) && !(await holds(c.commitId, parents[0]!, 'commit'))) out.push(c.commitId);
          return out.slice(0, max);
        },
        async tree(ref) {
          const items = await get<{ value: { path: string; gitObjectType?: string; isFolder?: boolean; objectId: string }[] }>(`${repo}/items?scopePath=/&recursionLevel=Full&versionDescriptor.version=${encodeURIComponent(ref)}`);
          return items.value.filter((x) => !x.isFolder && x.gitObjectType !== 'tree').map((x) => ({ path: x.path.replace(/^\//, ''), sha: x.objectId }));
        },
        file: async (ref, path) => (await get<{ content: string }>(`${repo}/items?path=${encodeURIComponent(`/${path}`)}&versionDescriptor.version=${encodeURIComponent(ref)}&includeContent=true`)).content,
        async tests(since) {
          const byBuild = buildTests(await runsOf(project, since));
          if (!byBuild.size) return [];
          const id = await repositoryId();
          const ids = [...byBuild.keys()];
          const out: ForgeTests[] = [];
          for (let i = 0; i < ids.length; i += BUILDS_PER_READ) {
            const builds = await get<{ value: Build[] }>(`${project}/_apis/build/builds?buildIds=${ids.slice(i, i + BUILDS_PER_READ).join(',')}`);
            for (const b of builds.value) {
              const t = byBuild.get(b.id);
              if (!t || b.repository?.id !== id || !b.sourceVersion || !b.definition?.name) continue;
              out.push({ pipeline: b.definition.name, sha: b.sourceVersion, at: t.at, passed: t.passed });
            }
          }
          return out.sort((a, b) => a.at.localeCompare(b.at));
        },
        async commit(sha) {
          const listed = seen.get(sha);
          const c = listed && !listed.commentTruncated ? listed : await get<AzureCommit>(`${repo}/commits/${sha}`);
          const changes = await get<{ changes: { item: { path: string; gitObjectType?: string; isFolder?: boolean } }[] }>(`${repo}/commits/${c.commitId}/changes?top=${FILES_MAX}`);
          const files = changes.changes.filter((x) => !x.item.isFolder && x.item.gitObjectType !== 'tree').map((x) => ({ path: x.item.path.replace(/^\//, '') }));
          const author = authorOf(c.author?.name, c.author?.email);
          const when = c.committer?.date ?? c.author?.date;
          return { sha: c.commitId, ...(when ? { at: when } : {}), message: c.comment, ...(author ? { author } : {}), files };
        },
      };
    },
  };
}
