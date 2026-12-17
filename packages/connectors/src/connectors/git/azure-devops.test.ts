import { expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { azureDevopsHost, gitConnector, GitConfigSchema } from './git.ts';

const dir = `${import.meta.dir}/fixtures`;
const base = 'https://dev.azure.com/acme';
const repo = `${base}/platform/_apis/git/repositories/relay`;
const c3 = 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3';
const a1 = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';

function api(extra: Parameters<typeof fixtureFetch>[1] = []) {
  return fixtureFetch(dir, [
    ...extra,
    { match: `diffs/commits?baseVersion=${c3}&baseVersionType=commit&targetVersion=v1.0.0&targetVersionType=tag`, json: { commonCommit: c3, aheadCount: 0, behindCount: 0 } },
    { match: '/pullrequestquery', json: { queries: [], results: [{ [c3]: [{ pullRequestId: 7, title: 'Retry dropped hooks', description: 'Closes PLAN-3', sourceRefName: 'refs/heads/sw-12-retry' }] }, { [c3]: [{ pullRequestId: 7, title: 'Retry dropped hooks', description: 'Closes PLAN-3', sourceRefName: 'refs/heads/sw-12-retry' }] }] } },
    { match: `${repo}/refs?filter=tags/`, file: 'azure-devops-refs-tags.json' },
    { match: `${repo}/commits?searchCriteria.itemVersion.version=main`, file: 'azure-devops-commits.json' },
    { match: `${repo}/commits/${c3}/changes`, file: 'azure-devops-changes-c3.json' },
    { match: /commits\/[ab][12][0-9a-f]+\/changes/, json: { changes: [{ item: { gitObjectType: 'blob', path: '/README.md' }, changeType: 'edit' }] } },
    { match: `${repo}/commits/${c3}?`, file: 'azure-devops-commit-c3.json' },
    { match: new RegExp(`${repo.replace(/[.]/g, '\\.')}\\?api-version=7\\.1$`), file: 'azure-devops-repository.json' },
  ]);
}

test('Azure DevOps is read with its token, oldest first, counting only the default branch, and a named commit is checked on its branch', async () => {
  // reads a repository with its token as basic auth, oldest first, with authors, files, the counted default branch, and the full message of a cut one
  {
    const f = api();
    const config = GitConfigSchema.parse({ forge: 'azure-devops', url: base, token: 'ADO_TOKEN', repositories: ['platform/relay'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch, { ADO_TOKEN: 'pat-test' })));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    const changes = batch!.changes![0]!;
    expect([changes.repository, changes.branch, changes.counted, changes.head]).toEqual(['dev.azure.com/acme/platform/relay', 'main', true, c3]);
    expect(changes.commits.map((c) => [c.sha.slice(0, 4), c.at, c.author, c.title, c.files.map((x) => x.path), c.work])).toEqual([
      ['a1a1', '2026-11-01T10:00:00.000Z', { name: 'Ada Example', email: 'ada@example.com' }, 'feat(relay): start', ['README.md'], undefined],
      ['b2b2', '2026-11-02T10:00:00.000Z', { name: 'Bob Example', email: 'bob@example.com' }, 'docs(relay): readme', ['README.md'], undefined],
      ['c3c3', '2026-11-03T10:00:00.000Z', { name: 'Ada Example', email: 'ada@example.com' }, 'fix(relay): retry a dropped hook', ['src/hooks.ts', 'src/retry.ts'], ['SW-12', 'PLAN-3']],
    ]);
    expect(changes.commits[2]!.closes).toEqual(['PLAN-3']);
    expect(changes.commits[2]!.release).toEqual({ tag: 'v1.0.0', at: '2026-11-03T10:00:00.000Z' });
    expect(f.calls.every((c) => c.headers.authorization === `Basic ${Buffer.from(':pat-test').toString('base64')}` && c.url.includes('api-version=7.1'))).toBe(true);
    expect(f.calls.filter((c) => c.url.includes('/pullrequestquery')).map((c) => [c.method, JSON.parse(c.body!).queries.map((q: { type: string }) => q.type)])).toContainEqual(['POST', ['lastMergeCommit', 'commit']]);
    // The listed message of c3 is cut, so its own commit is read; the others come from the list.
    expect(f.calls.filter((c) => /commits\/[0-9a-f]{40}\?/.test(c.url)).map((c) => c.url.slice(repo.length))).toEqual([`/commits/${c3}?api-version=7.1`]);
  }
  // a named branch that is not the default is read but not counted
  {
    const config = GitConfigSchema.parse({ forge: 'azure-devops', url: base, repositories: ['platform/relay'], branch: 'release', releases: false });
    const f = fixtureFetch(dir, [
      { match: '/pullrequestquery', json: { results: [{}, {}] } },
      { match: `${repo}/commits?searchCriteria.itemVersion.version=release`, json: { count: 1, value: [{ commitId: a1, author: { name: 'Ada Example', email: 'ada@example.com' }, committer: { date: '2026-11-01T10:00:00Z' }, comment: 'feat(relay): start' }] } },
      { match: '/changes', json: { changes: [] } },
      { match: /relay\?api-version=7\.1$/, file: 'azure-devops-repository.json' },
    ]);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch)));
    expect(batch!.changes![0]!.counted).toBeUndefined();
    expect(f.calls.every((c) => c.headers.authorization === undefined)).toBe(true);
  }
  // a named commit is checked on the branch by its common commit, and its build is read for release-damnit verify
  {
    const config = GitConfigSchema.parse({ forge: 'azure-devops', url: base, token: 'T', repositories: ['platform/relay'], check: [`dev.azure.com/acme/platform/relay@${c3}`, `dev.azure.com/acme/platform/relay@${a1}`], verify: [`dev.azure.com/acme/platform/relay@${c3}`] });
    const f = api([
      { match: `diffs/commits?baseVersion=${c3}&baseVersionType=commit&targetVersion=main&targetVersionType=branch`, json: { commonCommit: c3, aheadCount: 0, behindCount: 2 } },
      { match: `diffs/commits?baseVersion=${a1}&baseVersionType=commit&targetVersion=main&targetVersionType=branch`, json: { commonCommit: 'f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0', aheadCount: 1, behindCount: 2 } },
      { match: `${base}/platform/_apis/build/builds?repositoryId=5febef5a-833d-4e14-b9c0-14cb638f91e6&repositoryType=TfsGit`, file: 'azure-devops-builds.json' },
      { match: `${base}/platform/_apis/build/builds/812/timeline`, file: 'azure-devops-timeline.json' },
      { match: `${base}/platform/_apis/build/builds/812/logs/7`, file: 'azure-devops-build-log.txt' },
      { match: `${base}/platform/_apis/build/builds/812/logs/4`, json: 'tests passed' },
      { match: `${repo}/commits/${a1}?`, json: { commitId: a1, author: { name: 'Ada Example', email: 'ada@example.com' }, committer: { date: '2026-11-01T10:00:00Z' }, comment: 'feat(relay): start' } },
    ]);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch, { T: 'pat' })));
    const checked = batch!.changes![0]!.checked!;
    expect(checked[0]).toMatchObject({ sha: c3, full: c3, at: '2026-11-03T10:00:00.000Z', verify: { state: 'verified', pipeline: '812', at: '2026-11-03T10:09:00.000Z' } });
    expect(checked[1]).toEqual({ sha: a1, refused: `commit ${a1.slice(0, 8)} is not on main, the branch dev.azure.com/acme/platform/relay lands on` });
    // The release job's log is read first.
    expect(f.calls.filter((c) => c.url.includes('/logs/')).map((c) => c.url.replace(/^.*\/logs\//, ''))).toEqual(['7?api-version=7.1']);
  }
  // an Azure DevOps connector names its organization, and signs in with a token only
  {
    expect(GitConfigSchema.safeParse({ forge: 'azure-devops', repositories: ['platform/relay'] }).success).toBe(false);
    expect(GitConfigSchema.safeParse({ forge: 'azure-devops', url: base, app: { id: 'Iv23app', privateKey: 'KEY', installation: 7 }, repositories: ['platform/relay'] }).success).toBe(false);
    expect(GitConfigSchema.safeParse({ forge: 'azure-devops', url: base, repositories: ['platform/team/relay'] }).success).toBe(false);
    expect(azureDevopsHost('https://dev.azure.com/acme/')).toBe('dev.azure.com/acme');
    expect(azureDevopsHost('https://tfs.example.com/tfs/DefaultCollection')).toBe('tfs.example.com/tfs/DefaultCollection');
  }
});


test("Azure DevOps answers each build's tests from the project's test runs: only the repository's builds, passed when every run passed, none while one runs", async () => {
  const { azureDevopsForge, buildTests } = await import('./azure-devops.ts');
  const run = (build: number, state: string, total: number, passed: number, at: string, notApplicable = 0) => ({ state, completedDate: at, totalTests: total, passedTests: passed, notApplicableTests: notApplicable, buildConfiguration: { id: build } });
  // a build passes when every run of it completed with every test passed or not applicable, and waits while one still runs
  {
    const got = buildTests([run(1, 'Completed', 10, 10, '2026-11-02T10:00:00Z'), run(1, 'Completed', 4, 3, '2026-11-02T11:00:00Z', 1), run(2, 'Completed', 5, 4, '2026-11-02T10:00:00Z'), run(3, 'InProgress', 0, 0, ''), run(3, 'Completed', 2, 2, '2026-11-02T10:00:00Z'), { state: 'Completed', totalTests: 1, passedTests: 1 }]);
    expect([...got]).toEqual([
      [1, { at: '2026-11-02T11:00:00.000Z', passed: true }],
      [2, { at: '2026-11-02T10:00:00.000Z', passed: false }],
    ]);
  }
  // the project's runs are read in windows of a week, page by page, and joined to the builds of this repository alone
  {
    const project = `${base}/platform`;
    const f = fixtureFetch(dir, [
      { match: `${project}/_apis/test/runs?minLastUpdatedDate=2026-10-29T00:00:00.000Z&maxLastUpdatedDate=2026-11-05T00:00:00.000Z&includeRunDetails=true&api-version`, json: { value: [run(41, 'Completed', 3, 3, '2026-11-01T10:00:00Z')] }, headers: { 'x-ms-continuationtoken': 'next page' } },
      { match: 'continuationToken=next%20page', json: { value: [run(42, 'Completed', 3, 2, '2026-11-02T10:00:00Z'), run(43, 'Completed', 1, 1, '2026-11-02T12:00:00Z')] } },
      { match: `${project}/_apis/test/runs?minLastUpdatedDate=2026-11-05T00:00:00.000Z&maxLastUpdatedDate=2026-11-06T00:00:00.000Z`, json: { value: [run(44, 'Completed', 2, 2, '2026-11-05T10:00:00Z')] } },
      { match: `${project}/_apis/build/builds?buildIds=41,42,43,44`, json: { value: [
        { id: 41, status: 'completed', sourceVersion: a1, definition: { name: 'relay-ci' }, repository: { id: '5febef5a-833d-4e14-b9c0-14cb638f91e6' } },
        { id: 42, status: 'completed', sourceVersion: c3, definition: { name: 'relay-ci' }, repository: { id: '5febef5a-833d-4e14-b9c0-14cb638f91e6' } },
        { id: 43, status: 'completed', sourceVersion: c3, definition: { name: 'other-ci' }, repository: { id: 'another-repository' } },
        { id: 44, status: 'completed', sourceVersion: c3, definition: { name: 'relay-e2e' }, repository: { id: '5febef5a-833d-4e14-b9c0-14cb638f91e6' } },
      ] } },
      { match: new RegExp(`${repo.replace(/[.]/g, '\\.')}\\?api-version=7\\.1$`), file: 'azure-devops-repository.json' },
    ]);
    const config = GitConfigSchema.parse({ forge: 'azure-devops', url: base, token: 'ADO_TOKEN', repositories: ['platform/relay'] });
    const ctx = { ...fixtureContext(config, f.fetch, { ADO_TOKEN: 'pat-test' }), now: () => new Date('2026-11-06T00:00:00Z') };
    const reader = await (await azureDevopsForge(ctx, base)).repository('platform/relay');
    expect(await reader.tests!('2026-10-29T00:00:00.000Z')).toEqual([
      { pipeline: 'relay-ci', sha: a1, at: '2026-11-01T10:00:00.000Z', passed: true },
      { pipeline: 'relay-ci', sha: c3, at: '2026-11-02T10:00:00.000Z', passed: false },
      { pipeline: 'relay-e2e', sha: c3, at: '2026-11-05T10:00:00.000Z', passed: true },
    ]);
  }
});
