import { expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import { keptStore } from '../../kept.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { evidenceBranches, evidenceOf } from './evidence.ts';
import { gitConnector, GitConfigSchema } from './git.ts';

const sha = (c: string): string => c.repeat(40);
const A = sha('a');
const B = sha('b');
const D1 = sha('1');
const D2 = sha('2');
const D3 = sha('3');

/** A history where deployment n carries every commit up to its own. */
const history = [A, D1, B, D2, D3];
const ancestor = async (x: string, of: string): Promise<boolean> => history.indexOf(x) <= history.indexOf(of);

test('a commit carries its branches and first deployment per environment, asking only about served branches, within budget, past a missing revision', async () => {
  // only branches a served glob matches are asked about, never the run\'s own
  {
    expect(evidenceBranches(['main', 'release/1.2', 'release/1.3', 'feature/x', 'production'], ['release/*', 'production'], 'main')).toEqual(['release/1.2', 'release/1.3', 'production']);
  }
  // a commit carries its own branch at its landing time, other branches once found, and the first deployment per environment that carries it
  {
    const deployments = [
      { repository: 'github.com/acme/shop', environment: 'test', sha: D1, at: '2026-11-01T11:00:00Z' },
      { repository: 'github.com/acme/shop', environment: 'test', sha: D2, at: '2026-11-02T11:00:00Z' },
      { repository: 'github.com/acme/shop', environment: 'test', sha: D3, at: '2026-11-03T11:00:00Z' },
      { repository: 'github.com/acme/shop', environment: 'production', sha: D3, at: '2026-11-04T11:00:00Z' },
      { repository: 'github.com/acme/other', environment: 'production', sha: D3, at: '2026-11-01T09:00:00Z' },
    ];
    const reader = { contains: async (branch: string, x: string) => branch === 'release/1' && x === B, isAncestor: ancestor };
    const run = { repository: 'github.com/acme/shop', branch: 'main', others: ['release/1'], delivery: { branches: ['release/*'], environments: ['test', 'production', 'staging'], deployments, tests: [] }, observed: '2026-11-05T00:00:00.000Z', budget: { left: 100 } };
    const got = await evidenceOf(reader, { sha: B, at: '2026-11-01T12:00:00.000Z' }, run);
    expect(got).toEqual({
      branches: [{ name: 'main', at: '2026-11-01T12:00:00.000Z' }, { name: 'release/1', at: '2026-11-05T00:00:00.000Z' }],
      deployed: [{ environment: 'test', at: '2026-11-02T11:00:00Z', revision: D2 }, { environment: 'production', at: '2026-11-04T11:00:00Z', revision: D3 }],
    });
    // What was found is kept and never asked again.
    const calls = run.budget.left;
    expect(await evidenceOf(reader, { sha: B, at: '2026-11-01T12:00:00.000Z', ...got }, run)).toEqual(got);
    expect(run.budget.left).toBe(calls);
  }
  // a deployment that finished before the commit landed is never asked about, and a spent budget asks nothing
  {
    let asked = 0;
    const reader = { contains: async () => true, isAncestor: async () => ((asked += 1), true) };
    const deployments = [{ repository: 'github.com/acme/shop', environment: 'test', sha: D1, at: '2026-10-01T00:00:00Z' }];
    const run = { repository: 'github.com/acme/shop', branch: 'main', others: ['release/1'], delivery: { branches: [], environments: ['test'], deployments, tests: [] }, observed: '2026-11-05T00:00:00.000Z', budget: { left: 100 } };
    expect((await evidenceOf(reader, { sha: A, at: '2026-11-01T00:00:00.000Z' }, run)).deployed).toBeUndefined();
    expect(asked).toBe(0);
    expect((await evidenceOf(reader, { sha: A }, { ...run, budget: { left: 0 } })).branches).toEqual([{ name: 'main', at: '2026-11-05T00:00:00.000Z' }]);
  }
  // a revision the forge does not have carries nothing, and the run goes on with no failed request
  {
    const { githubForge } = await import('./github.ts');
    const f = fixtureFetch('https://api.github.com', [
      { match: `compare/${D1}...${A}`, json: { status: 'behind' } },
      { match: `compare/${D2}...${A}`, status: 404, json: { message: 'Not Found' } },
    ]);
    const ctx = fixtureContext(GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'] }), f.fetch, { T: 'tok' });
    const reader = await (await githubForge(ctx, 'https://api.github.com')).repository('acme/shop');
    expect(await reader.isAncestor(A, D1)).toBe(true);
    expect(await reader.isAncestor(A, D2)).toBe(false);
    expect(ctx.log.records.some((r) => r.message === 'http request failed')).toBe(false);
  }
});

test('a commit carries, per pipeline glob, the first version that carries it whose tests in that pipeline all passed', async () => {
  const tests = [
    // Before the commit landed: never asked about.
    { pipeline: 'shop-ci', sha: D1, at: '2026-10-30T00:00:00.000Z', passed: true },
    // A version that carries it, but its tests failed.
    { pipeline: 'shop-ci', sha: D2, at: '2026-11-02T00:00:00.000Z', passed: false },
    { pipeline: 'shop-ci', sha: D3, at: '2026-11-03T00:00:00.000Z', passed: true },
    { pipeline: 'shop-e2e', sha: D3, at: '2026-11-04T00:00:00.000Z', passed: true },
  ];
  let read = 0;
  const run = { repository: 'github.com/acme/shop', branch: 'main', others: [], delivery: { branches: [], environments: [], deployments: [], tests: ['shop-ci', '*-e2e', 'nightly'] }, observed: '2026-11-05T00:00:00.000Z', budget: { left: 100 }, tests: async () => ((read += 1), tests) };
  const got = await evidenceOf({ contains: async () => false, isAncestor: ancestor }, { sha: B, at: '2026-11-01T12:00:00.000Z' }, run);
  expect(got.tested).toEqual([
    { pipeline: 'shop-ci', at: '2026-11-03T00:00:00.000Z', revision: D3 },
    { pipeline: 'shop-e2e', at: '2026-11-04T00:00:00.000Z', revision: D3 },
  ]);
  // What was found is kept and never asked again.
  const left = run.budget.left;
  expect((await evidenceOf({ contains: async () => false, isAncestor: ancestor }, { sha: B, at: '2026-11-01T12:00:00.000Z', ...got }, run)).tested).toEqual(got.tested);
  expect(run.budget.left).toBe(left);
  // A forge that keeps no test runs carries none.
  expect((await evidenceOf({ contains: async () => false, isAncestor: ancestor }, { sha: B, at: '2026-11-01T12:00:00.000Z' }, { ...run, tests: undefined })).tested).toBeUndefined();
});

test('a run reads the keys and closing words a pull request names and the deployments the hub served, and keeps them', async () => {
  const c1 = sha('c');
  const detail = { sha: c1, commit: { message: 'Merge pull request #7 from acme/sw-12-login', committer: { date: '2026-11-01T10:00:00Z' } }, files: [] };
  const f = fixtureFetch('', [
    { match: `commits/${c1}/pulls`, json: [{ title: 'Add the login page', body: 'Fixes SW-12\n\nPart of PLAN-3', head: { ref: 'sw-12-login' } }] },
    { match: '/tags?per_page', json: [] },
    { match: '/branches?per_page', json: [{ name: 'main' }, { name: 'release/1' }] },
    { match: `compare/release%2F1...${c1}`, json: { status: 'behind' } },
    { match: `compare/${D1}...${c1}`, json: { status: 'behind' } },
    { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: c1 }] },
    { match: `commits/${c1}`, json: detail },
    { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
  ]);
  const served = gitConnector.withDelivery!(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main' }), {
    branches: ['release/*'],
    environments: ['production'],
    deployments: [
      { repository: 'github.com/acme/shop', environment: 'production', sha: D1, at: '2026-11-02T00:00:00Z' },
      { repository: 'gitlab.com/acme/shop', environment: 'production', sha: D2, at: '2026-11-02T00:00:00Z' },
    ],
    tests: [],
  });
  expect(served.delivery!.deployments.map((d) => d.repository)).toEqual(['github.com/acme/shop']);
  const kept = keptStore();
  const [batch] = await drain(gitConnector.discover({ ...fixtureContext(served, f.fetch), kept }));
  expect(BatchSchema.safeParse(batch).success).toBe(true);
  const c = batch!.changes![0]!.commits[0]!;
  expect([c.work, c.closes]).toEqual([['SW-12', 'PLAN-3'], ['SW-12']]);
  expect(c.branches!.map((b) => b.name)).toEqual(['main', 'release/1']);
  expect(c.deployed).toEqual([{ environment: 'production', at: '2026-11-02T00:00:00Z', revision: D1 }]);
  const again = fixtureFetch('', [{ match: /repos\/acme\/shop$/, json: { default_branch: 'main' } }, { match: '/tags?per_page', json: [] }, { match: '/branches?per_page', json: [{ name: 'main' }, { name: 'release/1' }] }, { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: c1 }] }]);
  const [second] = await drain(gitConnector.discover({ ...fixtureContext(served, again.fetch), kept: keptStore(kept.entries()) }));
  expect(second!.changes![0]!.commits[0]!.deployed).toEqual(c.deployed);
  expect(again.calls.some((x) => x.url.includes('compare') || x.url.includes('/pulls'))).toBe(false);
});

