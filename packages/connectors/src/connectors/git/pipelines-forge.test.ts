import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { BatchSchema } from '../../batch.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { gitConnector, GitConfigSchema } from './git.ts';

const dir = `${import.meta.dir}/fixtures`;
const C0 = `c0c0c0c0c${'0'.repeat(31)}`;
const E0 = `e0e0e0e0e${'1'.repeat(31)}`;

test('a forge’s pipelines, jobs, and logs are read for a commit on GitHub and GitLab, and none for a commit named only as one', async () => {
  // on GitHub: the commit\'s workflow runs, a green run\'s jobs, and a job log behind its redirect, read without the token
  {
    const log = readFileSync(`${dir}/github-job-log.txt`, 'utf8');
    const f = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
      { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
      { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: C0 }] },
      { match: `compare/main...${C0}`, json: { status: 'identical' } },
      { match: `commits/${C0.slice(0, 9)}`, json: { sha: C0, parents: [{ sha: 'p'.repeat(40) }], commit: { message: 'feat(orders): land it', committer: { date: '2026-11-29T18:00:00Z' } }, files: [] } },
      { match: `actions/runs?head_sha=${C0}`, json: { workflow_runs: [{ id: 501, status: 'completed', conclusion: 'failure', updated_at: '2026-11-29T18:03:00Z' }, { id: 500, status: 'completed', conclusion: 'success', updated_at: '2026-11-29T18:09:00Z' }] } },
      { match: 'actions/runs/500/jobs', json: { jobs: [{ id: 1, name: 'test / check', status: 'completed', conclusion: 'success' }, { id: 2, name: 'version', status: 'completed', conclusion: 'success' }] } },
      { match: 'actions/jobs/2/logs', status: 302, headers: { location: 'https://logs.example.com/job/2?sig=x' } },
      { match: 'logs.example.com/job/2', json: null },
    ]);
    const serve = async (input: Parameters<typeof f.fetch>[0], init?: Parameters<typeof f.fetch>[1]) => (String(input).startsWith('https://logs.example.com') ? (f.calls.push({ url: String(input), method: 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: undefined, init }), new Response(log)) : f.fetch(input, init));
    const named = `github.com/acme/shop@${C0.slice(0, 9)}`;
    const config = gitConnector.checkCommits!(GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'] }), [], [named]);
    expect([config.check, config.verify]).toEqual([[named], [named]]);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, serve, { T: 'ghs' })));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.changes![0]!.checked![0]!.verify).toEqual({ state: 'verified', pipeline: '500', at: '2026-11-29T18:09:00.000Z', check: 'make check "evals"', landed: [C0] });
    // The release job is read first; the signed address is read without the token.
    expect(f.calls.filter((c) => c.url.includes('/actions/jobs/')).map((c) => c.url)).toEqual(['https://api.github.com/repos/acme/shop/actions/jobs/2/logs']);
    expect(f.calls.find((c) => c.url.startsWith('https://logs.example.com'))!.headers.authorization).toBeUndefined();
  }
  // on GitHub: a commit named as a commit only reads no pipelines
  {
    const f = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
      { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
      { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: C0 }] },
      { match: `compare/main...${C0}`, json: { status: 'identical' } },
      { match: `commits/${C0}`, json: { sha: C0, commit: { message: 'feat: x', committer: { date: '2026-11-29T18:00:00Z' } }, files: [] } },
    ]);
    const config = gitConnector.checkCommits!(GitConfigSchema.parse({ repositories: ['acme/shop'] }), [`github.com/acme/shop@${C0}`]);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch)));
    expect(batch!.changes![0]!.checked![0]!.verify).toBeUndefined();
    expect(f.calls.some((c) => c.url.includes('/actions/'))).toBe(false);
  }
  // on GitLab: the commit\'s pipelines, a green one\'s jobs, and a job trace, with the token
  {
    const project = 'projects/acme%2Fplatform%2Frelay';
    const f = fixtureFetch(dir, [{ match: '/merge_requests', json: [] }, { match: 'repository/tags?per_page', json: [] },
      { match: `${project}/repository/commits?ref_name=main`, json: [{ id: E0, message: 'feat(relay): land it', committed_date: '2026-11-29T18:00:00.000+00:00' }] },
      { match: `commits/${E0}/diff`, json: [] },
      { match: `commits/${E0}/refs?type=branch`, json: [{ type: 'branch', name: 'main' }] },
      { match: `repository/commits/${E0}`, json: { id: E0, message: 'feat(relay): land it', committed_date: '2026-11-29T18:00:00.000+00:00', parent_ids: ['a'.repeat(40)] } },
      { match: `pipelines?sha=${E0}`, json: [{ id: 902, status: 'running' }, { id: 901, status: 'success', updated_at: '2026-11-29T18:07:00.000Z' }] },
      { match: 'pipelines/901/jobs', json: [{ id: 31, name: 'test', status: 'success' }, { id: 32, name: 'release', status: 'success' }] },
      { match: 'jobs/32/trace', file: 'gitlab-job-trace.txt' },
      { match: /projects\/acme%2Fplatform%2Frelay$/, file: 'gitlab-project.json' },
    ]);
    const named = `gitlab.com/acme/platform/relay@${E0}`;
    const config = gitConnector.checkCommits!(GitConfigSchema.parse({ forge: 'gitlab', token: 'T', repositories: ['acme/platform/relay'] }), [named], [named]);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch, { T: 'glpat' })));
    expect(batch!.changes![0]!.checked![0]!.verify).toEqual({ state: 'verified', pipeline: '901', at: '2026-11-29T18:07:00.000Z', check: 'make check', landed: [E0] });
    expect(f.calls.some((c) => c.url.endsWith(`${project}/pipelines?sha=${E0}&per_page=10&order_by=id&sort=desc`))).toBe(true);
    expect(f.calls.filter((c) => c.url.includes('/trace')).every((c) => c.headers['private-token'] === 'glpat')).toBe(true);
  }
});

