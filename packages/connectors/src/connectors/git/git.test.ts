import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { BatchSchema } from '../../batch.ts';
import { keptStore } from '../../kept.ts';
import { drain, fixtureFetch, fixtureContext, type Route } from '../../testing.ts';
import type { FetchLike } from '../../connector.ts';
import { gitConnector, GitConfigSchema, RELEASE_TAGS, repositoryHost, watches, type GitConfig } from './git.ts';

const detail = (sha: string, date: string, title: string, files: { filename: string; patch?: string }[], trailers = '') => ({ sha, commit: { message: `${title}\n\nbody${trailers ? `\n\n${trailers}` : ''}`, author: { name: 'Ada Example', email: 'ada@example.com', date }, committer: { date } }, files });

const shop: Route[] = [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
  { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
  { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: 'ccc3333' }, { sha: 'bbb2222' }, { sha: 'aaa1111' }] },
  { match: 'commits/aaa1111', json: detail('aaa1111', '2026-11-01T10:00:00Z', 'feat(orders): start', [{ filename: 'src/orders/api.ts', patch: '@@ -0,0 +1 @@\n+start' }]) },
  { match: 'commits/bbb2222', json: detail('bbb2222', '2026-11-02T10:00:00Z', 'docs: readme', [{ filename: 'README.md' }]) },
  { match: 'commits/ccc3333', json: detail('ccc3333', '2026-11-03T10:00:00Z', 'fix(orders): retry', [{ filename: 'src/orders/api.ts', patch: `@@ -1 +1 @@\n${'+x'.repeat(3000)}` }], 'Work: SW-12\nWork: PLAN-3') },
];
const api = () => fixtureFetch('', shop);
/** The shop's forge, with some routes answered first. */
function over(routes: Route[]) {
  const own = fixtureFetch('', routes);
  const base = api();
  const fetch: FetchLike = async (input, init) => {
    const r = await own.fetch(input, init);
    return r.status === 404 ? base.fetch(input, init) : r;
  };
  return { fetch, calls: own.calls };
}
const run = async (config: GitConfig, fetch: FetchLike, kept = keptStore(), secrets: Record<string, string> = {}) => {
  const [batch] = await drain(gitConnector.discover({ ...fixtureContext(config, fetch, secrets), kept }));
  expect(BatchSchema.safeParse(batch).success).toBe(true);
  return batch!.changes![0]!;
};
const pem = () => generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();

test('reads the default branch oldest first, with each commit\'s author, files, cut diffs, and the items its Work trailers name', async () => {
  const f = api();
  const changes = await run(GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'] }), f.fetch, keptStore(), { T: 'ghs' });
  expect([changes.repository, changes.branch, changes.counted, changes.head]).toEqual(['github.com/acme/shop', 'main', true, 'ccc3333']);
  expect(changes.commits.every((c) => c.author?.email === 'ada@example.com' && c.author.name === 'Ada Example')).toBe(true);
  expect(changes.commits.map((c) => [c.sha, c.title, c.files.map((x) => x.path), c.work])).toEqual([
    ['aaa1111', 'feat(orders): start', ['src/orders/api.ts'], undefined],
    ['bbb2222', 'docs: readme', ['README.md'], undefined],
    ['ccc3333', 'fix(orders): retry', ['src/orders/api.ts'], ['SW-12', 'PLAN-3']],
  ]);
  expect(changes.commits[2]!.files[0]!.patch!.endsWith('cut at 4000 characters')).toBe(true);
  expect(f.calls.every((c) => c.headers.authorization === 'Bearer ghs')).toBe(true);
  // A named branch that is not the default is read, but its commits are not counted (VAN-3098).
  const release = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] }, { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } }, { match: 'repos/acme/shop/commits?sha=release', json: [{ sha: 'aaa1111' }] }, { match: 'commits/aaa1111', json: detail('aaa1111', '2026-11-01T10:00:00Z', 'feat(orders): start', []) }]);
  const named = await run(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'release' }), release.fetch);
  expect([named.branch, named.counted]).toEqual(['release', undefined]);
});

test('reads a commit once, keeps only the files its paths watch, and reads again one an older reader kept without its keys', async () => {
  const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', paths: ['src/'] });
  const kept = keptStore();
  await run(config, api().fetch, kept);
  const again = api();
  const changes = await run(config, again.fetch, keptStore(kept.entries()));
  expect(again.calls.map((c) => c.url)).toEqual(['https://api.github.com/repos/acme/shop', 'https://api.github.com/repos/acme/shop/commits?sha=main&per_page=100&page=1', 'https://api.github.com/repos/acme/shop/tags?per_page=100&page=1']);
  expect(changes.commits.map((c) => c.files.length)).toEqual([1, 0, 1]);
  expect((await run(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', paths: ['*.md'] }), api().fetch)).commits.map((c) => c.files.map((x) => x.path))).toEqual([[], ['README.md'], []]);
  const old = keptStore({ 'acme/shop@aaa1111': { sha: 'aaa1111', files: [] }, 'acme/shop@bbb2222': { sha: 'bbb2222', files: [] }, 'acme/shop@ccc3333': { sha: 'ccc3333', files: [] } });
  const f = api();
  const reread = await run(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main' }), f.fetch, old);
  expect(f.calls.filter((c) => c.url.includes('/commits/') && !c.url.includes('/pulls')).length).toBe(3);
  expect(reread.commits[2]!.work).toEqual(['SW-12', 'PLAN-3']);
});

test('as a GitHub App it reads each repository with a read-only token of its own, and drops pull requests where the installation never granted them', async () => {
  const key = pem();
  const f = fixtureFetch('', [{ match: 'repos/acme/shop/installation', json: { id: 41 } }, { match: 'app/installations/41/access_tokens', json: { token: 'ghs_shop', expires_at: '2026-10-28T11:00:00Z' } }, ...shop]);
  const changes = await run(GitConfigSchema.parse({ app: { id: 'Iv23app', privateKey: 'KEY' }, repositories: ['acme/shop'] }), f.fetch, keptStore(), { KEY: key });
  expect(changes.head).toBe('ccc3333');
  const [lookup, mint, ...reads] = f.calls;
  expect([lookup!.url, mint!.method]).toEqual(['https://api.github.com/repos/acme/shop/installation', 'POST']);
  expect(JSON.parse(mint!.body!)).toEqual({ repositories: ['shop'], permissions: { contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' } });
  expect(reads.length > 0 && reads.every((c) => c.headers.authorization === 'Bearer ghs_shop')).toBe(true);

  const narrowRoutes = fixtureFetch('', [{ match: 'app/installations/41/access_tokens', json: { token: 'ghs_narrow' } }, { match: /repos\/acme\/(shop|cart)$/, json: { default_branch: 'main' } }, { match: /repos\/acme\/(shop|cart)\/commits\?sha=main/, json: [{ sha: 'aaa1111' }] }, ...shop]);
  // GitHub refuses a token that asks for a permission the installation lacks.
  const refusing: FetchLike = async (input, init) =>
    String(input).includes('access_tokens') && String(init?.body).includes('pull_requests') ? (narrowRoutes.calls.push({ url: String(input), method: 'POST', headers: {}, body: String(init?.body), init }), new Response('{"message":"The permissions requested are not granted to this installation."}', { status: 422 })) : narrowRoutes.fetch(input, init);
  const ctx = fixtureContext(GitConfigSchema.parse({ app: { id: 'Iv23app', privateKey: 'KEY', installation: 41 }, repositories: ['acme/shop', 'acme/cart'] }), refusing, { KEY: key });
  expect((await drain(gitConnector.discover(ctx))).map((b) => b.changes![0]!.repository)).toEqual(['github.com/acme/shop', 'github.com/acme/cart']);
  const narrow = { contents: 'read', metadata: 'read', actions: 'read' };
  expect(narrowRoutes.calls.filter((c) => c.url.includes('access_tokens')).map((c) => JSON.parse(c.body!).permissions)).toEqual([{ contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' }, { contents: 'read', metadata: 'read', pull_requests: 'read' }, narrow, narrow]);
  expect(ctx.log.records.filter((r) => r.message === 'git pull requests not granted').length).toBe(1);
  expect(ctx.log.records.some((r) => r.message === 'http request failed')).toBe(false);
});

test('checks each commit a person named: on the branch with its landing time, refused when off the branch or missing (VAN-3037)', async () => {
  const on = `ddd4444${'0'.repeat(33)}`;
  const off = `eee5555${'0'.repeat(33)}`;
  const f = over([{ match: `compare/main...${on}`, json: { status: 'behind' } }, { match: `compare/main...${off}`, json: { status: 'diverged' } }, { match: 'commits/ddd4444', json: detail(on, '2025-06-01T10:00:00Z', 'feat: old work', []) }, { match: 'commits/eee5555', json: detail(off, '2025-06-02T10:00:00Z', 'wip: a branch', []) }]);
  const config = gitConnector.checkCommits!(GitConfigSchema.parse({ repositories: ['acme/shop'] }), ['github.com/acme/shop@ddd4444', 'github.com/acme/shop@eee5555', 'github.com/acme/shop@fff6666', 'github.com/acme/other@aaa1111']);
  expect([gitConnector.readsRepository!(config, 'github.com/acme/shop'), gitConnector.readsRepository!(config, 'gitlab.com/acme/shop')]).toEqual([true, false]);
  expect((await run(config, f.fetch)).checked).toEqual([
    { sha: 'ddd4444', full: on, at: '2025-06-01T10:00:00.000Z', branches: [{ name: 'main', at: '2025-06-01T10:00:00.000Z' }] },
    { sha: 'eee5555', refused: 'commit eee5555 is not on main, the branch github.com/acme/shop lands on' },
    { sha: 'fff6666', refused: 'github.com/acme/shop has no commit fff6666' },
  ]);
});

test('a commit that names an item ships in the first release tag that carries it, kept so no run asks again (VAN-3057)', async () => {
  const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main' });
  const kept = keptStore();
  const tagged = await run(config, over([{ match: '/tags?per_page', json: [{ name: 'v1.0.0', commit: { sha: 'ccc3333' } }, { name: 'nightly', commit: { sha: 'ccc3333' } }] }, { match: 'compare/v1.0.0...ccc3333', json: { status: 'identical' } }]).fetch, kept);
  expect([tagged.commits[2]!.release, tagged.commits[0]!.release]).toEqual([{ tag: 'v1.0.0', at: '2026-11-03T10:00:00.000Z' }, undefined]);
  const again = fixtureFetch('', [{ match: /repos\/acme\/shop$/, json: { default_branch: 'main' } }, { match: '/tags?per_page', json: [{ name: 'v1.0.0', commit: { sha: 'ccc3333' } }] }, { match: 'commits?sha=main', json: [{ sha: 'ccc3333' }, { sha: 'bbb2222' }, { sha: 'aaa1111' }] }]);
  expect((await run(config, again.fetch, keptStore(kept.entries()))).commits[2]!.release?.tag).toBe('v1.0.0');
  expect(again.calls.some((c) => c.url.includes('compare'))).toBe(false);

  // A component tag is a release by default, and a rerun finds one cut after the commit was kept.
  const components = keptStore();
  expect((await run(config, api().fetch, components)).commits[2]!.release).toBeUndefined();
  const cut = over([{ match: '/tags?per_page', json: [{ name: 'worker-v0.1.31', commit: { sha: 'ccc3333' } }, { name: 'api-v3.16.0', commit: { sha: 'ccc3333' } }, { name: 'nightly-build', commit: { sha: 'ccc3333' } }] }, { match: /compare\/[a-z]+-v[0-9.]+\.\.\.ccc3333/, json: { status: 'identical' } }]);
  expect((await run(config, cut.fetch, keptStore(components.entries()))).commits[2]!.release).toEqual({ tag: 'api-v3.16.0', at: '2026-11-03T10:00:00.000Z' });
  expect(cut.calls.some((c) => c.url.includes('nightly-build'))).toBe(false);
});

test('a repository that releases by landing reads no tags: each commit that names an item ships on the branch the day it landed (VAN-3057)', async () => {
  const f = api();
  const landing = await run(GitConfigSchema.parse({ repositories: [{ repository: 'acme/shop', releases: 'landing' }], branch: 'main' }), f.fetch);
  expect([landing.commits[2]!.release, landing.commits[0]!.release]).toEqual([{ tag: 'main', at: '2026-11-03T10:00:00.000Z' }, undefined]);
  expect(f.calls.some((c) => c.url.includes('/tags') || c.url.includes('/compare/'))).toBe(false);
  const none = api();
  await run(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', releases: false }), none.fetch);
  expect(none.calls.some((c) => c.url.includes('/tags'))).toBe(false);
  // An entry's own rule wins over the connector's; a checked commit by landing ships on its own day.
  const config = GitConfigSchema.parse({ repositories: ['acme/shop', { repository: 'acme/deploy' }], releases: 'landing', check: ['github.com/acme/shop@aaa1111'] });
  expect(gitConnector.readsRepository!(config, 'github.com/acme/deploy')).toBe(true);
  const checked = await run(GitConfigSchema.parse({ ...config, repositories: ['acme/shop'], branch: 'main' }), over([{ match: 'compare/main...aaa1111', json: { status: 'behind' } }, { match: /commits\/aaa1111$/, json: detail(`aaa1111${'0'.repeat(33)}`, '2026-11-01T10:00:00Z', 'feat(orders): start', []) }]).fetch);
  expect(checked.checked![0]!.release).toEqual({ tag: 'main', at: '2026-11-01T10:00:00.000Z' });
  const own = await run(GitConfigSchema.parse({ repositories: [{ repository: 'acme/shop', releases: false }], branch: 'main', releases: 'landing' }), api().fetch);
  expect(own.commits.every((c) => c.release === undefined)).toBe(true);
});

test('a key of no kind the hub has names nothing, and the run spends no forge call on it (VAN-3059)', async () => {
  const tagged = over([{ match: '/tags?per_page', json: [{ name: 'v1.0.0', commit: { sha: 'ccc3333' } }] }, { match: 'compare/v1.0.0...ccc3333', json: { status: 'identical' } }]);
  expect((await run(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', delivery: { kinds: ['PLAN'] } }), tagged.fetch)).commits[2]!.work).toEqual(['PLAN-3']);
  const quiet = api();
  expect((await run(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', delivery: { kinds: ['RISK'] } }), quiet.fetch)).commits.every((c) => c.work === undefined)).toBe(true);
  expect(quiet.calls.some((c) => c.url.includes('/compare/'))).toBe(false);
});

test('a config written before forges existed still parses as GitHub, and a config that names two things at once is refused', () => {
  const c = GitConfigSchema.parse({ url: 'https://git.example.com/api/v3', app: { id: 'Iv23app', privateKey: 'KEY', installation: 7 }, repositories: ['acme/shop'], branch: 'main', depth: 50, paths: ['src/'] });
  expect(c).toEqual({ forge: 'github', url: 'https://git.example.com/api/v3', app: { id: 'Iv23app', privateKey: 'KEY', installation: 7 }, repositories: ['acme/shop'], branch: 'main', depth: 50, paths: ['src/'], releases: RELEASE_TAGS });
  expect(repositoryHost('https://git.example.com/api/v3')).toBe('git.example.com');
  expect(repositoryHost('https://api.github.com')).toBe('github.com');
  for (const bad of [{ repositories: ['acme/platform/shop'] }, { token: 'T', app: { id: '1', privateKey: 'K' }, repositories: ['a/b'] }, { repositories: [{ repository: 'acme/shop', releases: 'landing', branch: 'main' }] }, { repositories: [{ repository: 'acme/platform/shop' }] }]) expect(GitConfigSchema.safeParse(bad).success).toBe(false);
});

test('watched paths match as globs, folders, and exact files, the way vantage.yaml names them', () => {
  const cases: [string[] | undefined, string, boolean][] = [
    [['packages/**/*.ts'], 'packages/hub/src/main.ts', true], [['packages/**/*.ts'], 'packages/hub/README.md', false],
    [['*.md'], 'README.md', true], [['*.md'], 'docs/spec.md', false], [['docs/**'], 'docs/spec.md', true],
    [['packages/'], 'packages/hub/src/main.ts', true], [['packages'], 'packages/hub/src/main.ts', true], [['packages/'], 'packagesx/main.ts', false],
    [['Makefile'], 'Makefile', true], [['Makefile'], 'src/Makefile', false], [undefined, 'anything', true],
  ];
  for (const [paths, file, want] of cases) expect([paths, file, watches(paths, file)]).toEqual([paths, file, want]);
});
