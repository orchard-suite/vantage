import { describe, expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import { keptStore } from '../../kept.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { gitConnector, GitConfigSchema, gitlabHost } from './git.ts';

const dir = `${import.meta.dir}/fixtures`;
const project = 'projects/acme%2Fplatform%2Frelay';

function api(base = 'https://gitlab.com/api/v4') {
  return fixtureFetch(dir, [{ match: '/merge_requests', json: [] }, { match: 'repository/tags?per_page', json: [] },
    { match: `${base}/${project}/repository/commits?ref_name=main`, file: 'gitlab-commits.json' },
    { match: /commits\/a1a1[0-9a-f]+\/diff/, file: 'gitlab-diff-a1.json' },
    { match: /commits\/b2b2[0-9a-f]+\/diff/, file: 'gitlab-diff-b2.json' },
    { match: /commits\/c3c3[0-9a-f]+\/diff/, file: 'gitlab-diff-c3.json' },
    { match: new RegExp(`${base.replace(/[.]/g, '\\.')}/${project}$`), file: 'gitlab-project.json' },
  ]);
}

describe('git connector on GitLab', () => {
  test('reads a nested project on gitlab.com with its token as PRIVATE-TOKEN, oldest first, with files, diffs, and Work trailers', async () => {
    const f = api();
    const config = GitConfigSchema.parse({ forge: 'gitlab', token: 'GITLAB_TOKEN', repositories: ['acme/platform/relay'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch, { GITLAB_TOKEN: 'glpat-test' })));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    const changes = batch!.changes![0]!;
    expect([changes.repository, changes.branch, changes.head]).toEqual(['gitlab.com/acme/platform/relay', 'main', 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3']);
    expect(changes.commits.map((c) => [c.sha.slice(0, 4), c.at, c.title, c.files.map((x) => x.path), c.work])).toEqual([
      ['a1a1', '2026-11-01T10:00:00.000Z', 'feat(relay): start', ['src/hooks.ts'], undefined],
      ['b2b2', '2026-11-02T10:00:00.000Z', 'docs(relay): readme', ['README.md'], undefined],
      ['c3c3', '2026-11-03T10:00:00.000Z', 'fix(relay): retry a dropped hook', ['src/hooks.ts', 'src/retry.ts'], ['SW-12', 'PLAN-3']],
    ]);
    expect([changes.counted, changes.commits[2]!.author, changes.commits[0]!.author]).toEqual([true, { name: 'Bob Example', email: 'bob@example.com' }, undefined]);
    expect(changes.commits[2]!.files[0]!.patch).toContain('+export const retries = 3;');
    expect(changes.commits[2]!.files[1]!.patch).toBeUndefined();
    expect(f.calls.every((c) => c.headers['private-token'] === 'glpat-test' && c.headers.authorization === undefined)).toBe(true);
    expect(f.calls.map((c) => c.url.replace('https://gitlab.com/api/v4/', ''))).toEqual([
      project,
      `${project}/repository/commits?ref_name=main&per_page=100&page=1`,
      `${project}/repository/commits/a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1/diff?per_page=100&page=1`,
      `${project}/repository/commits/a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1/merge_requests`,
      `${project}/repository/commits/b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2/diff?per_page=100&page=1`,
      `${project}/repository/commits/b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2/merge_requests`,
      `${project}/repository/commits/c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3/diff?per_page=100&page=1`,
      `${project}/repository/commits/c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3/merge_requests`,
      `${project}/repository/tags?per_page=100&page=1`,
    ]);
  });

  test('a value in a Work trailer that is no item key names nothing, and the keys beside it still count', async () => {
    const config = GitConfigSchema.parse({ forge: 'gitlab', token: 'T', repositories: ['acme/platform/relay'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, api().fetch, { T: 'glpat' })));
    expect(batch!.changes![0]!.commits.flatMap((c) => c.work ?? [])).toEqual(['SW-12', 'PLAN-3']);
  });

  test('a self-hosted server is read at its own API and names its projects under its own host; a kept commit is not read again', async () => {
    const base = 'https://git.example.com/api/v4';
    const kept = keptStore();
    const config = GitConfigSchema.parse({ forge: 'gitlab', url: base, token: 'T', repositories: ['acme/platform/relay'], branch: 'main' });
    const [first] = await drain(gitConnector.discover({ ...fixtureContext(config, api(base).fetch, { T: 'glpat' }), kept }));
    expect(first!.changes![0]!.repository).toBe('git.example.com/acme/platform/relay');
    const again = api(base);
    const [second] = await drain(gitConnector.discover({ ...fixtureContext(config, again.fetch, { T: 'glpat' }), kept: keptStore(kept.entries()) }));
    expect(again.calls.map((c) => c.url)).toEqual([`${base}/${project}`, `${base}/${project}/repository/commits?ref_name=main&per_page=100&page=1`, `${base}/${project}/repository/tags?per_page=100&page=1`]);
    expect(second!.changes![0]!.commits[2]!.work).toEqual(['SW-12', 'PLAN-3']);
  });

  test('3037: a named commit is checked against the branches that hold it; one only on another branch is refused', async () => {
    const c3 = 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3';
    const a1 = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
    const f = fixtureFetch(dir, [{ match: '/merge_requests', json: [] }, { match: 'repository/tags?per_page', json: [] },
      { match: /commits\/c3c3[0-9a-f]+\/refs\?type=branch/, file: 'gitlab-refs-c3.json' },
      { match: /commits\/a1a1[0-9a-f]+\/refs\?type=branch/, file: 'gitlab-refs-a1.json' },
      { match: `https://gitlab.com/api/v4/${project}/repository/commits?ref_name=main`, file: 'gitlab-commits.json' },
      { match: /commits\/a1a1[0-9a-f]+\/diff/, file: 'gitlab-diff-a1.json' },
      { match: /commits\/b2b2[0-9a-f]+\/diff/, file: 'gitlab-diff-b2.json' },
      { match: /commits\/c3c3[0-9a-f]+\/diff/, file: 'gitlab-diff-c3.json' },
      { match: /gitlab\.com\/api\/v4\/projects\/acme%2Fplatform%2Frelay$/, file: 'gitlab-project.json' },
    ]);
    const config = gitConnector.checkCommits!(GitConfigSchema.parse({ forge: 'gitlab', repositories: ['acme/platform/relay'] }), [`gitlab.com/acme/platform/relay@${c3}`, `gitlab.com/acme/platform/relay@${a1}`]);
    expect(gitConnector.readsRepository!(config, 'gitlab.com/acme/platform/relay')).toBe(true);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch)));
    expect(batch!.changes![0]!.checked).toEqual([
      { sha: c3, full: c3, at: '2026-11-03T10:00:00.000Z', branches: [{ name: 'main', at: '2026-11-03T10:00:00.000Z' }] },
      { sha: a1, refused: 'commit a1a1a1a1 is not on main, the branch gitlab.com/acme/platform/relay lands on' },
    ]);
    expect(f.calls.some((c) => c.url.endsWith(`${project}/repository/commits/${c3}/refs?type=branch&per_page=100&page=1`))).toBe(true);
  });

  test('GitLab signs in with a token only, and names a host with its port', () => {
    expect(GitConfigSchema.safeParse({ forge: 'gitlab', app: { id: '1', privateKey: 'K' }, repositories: ['acme/relay'] }).success).toBe(false);
    expect(GitConfigSchema.safeParse({ repositories: ['acme/platform/relay'] }).success).toBe(false);
    expect(gitlabHost('https://gitlab.com/api/v4')).toBe('gitlab.com');
    expect(gitlabHost('https://git.example.com:8443/api/v4')).toBe('git.example.com:8443');
  });
});
