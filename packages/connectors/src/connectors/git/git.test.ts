import { describe, expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { BatchSchema } from '../../batch.ts';
import { keptStore } from '../../kept.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { gitConnector, GitConfigSchema, RELEASE_TAGS, repositoryHost, watches } from './git.ts';

const detail = (sha: string, date: string, title: string, files: { filename: string; patch?: string }[], trailers = '') => ({ sha, commit: { message: `${title}\n\nbody${trailers ? `\n\n${trailers}` : ''}`, author: { name: 'Ada Example', email: 'ada@example.com', date }, committer: { date } }, files });

function api() {
  return fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
    { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
    { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: 'ccc3333' }, { sha: 'bbb2222' }, { sha: 'aaa1111' }] },
    { match: 'commits/aaa1111', json: detail('aaa1111', '2026-11-01T10:00:00Z', 'feat(orders): start', [{ filename: 'src/orders/api.ts', patch: '@@ -0,0 +1 @@\n+start' }]) },
    { match: 'commits/bbb2222', json: detail('bbb2222', '2026-11-02T10:00:00Z', 'docs: readme', [{ filename: 'README.md' }]) },
    { match: 'commits/ccc3333', json: detail('ccc3333', '2026-11-03T10:00:00Z', 'fix(orders): retry', [{ filename: 'src/orders/api.ts', patch: `@@ -1 +1 @@\n${'+x'.repeat(3000)}` }], 'Work: SW-12\nWork: PLAN-3') },
  ]);
}

describe('git connector', () => {
  test('reads the default branch oldest first, with each commit\'s files and cut diffs, as a valid batch', async () => {
    const f = api();
    const config = GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch, { T: 'ghs' })));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    const changes = batch!.changes![0]!;
    expect([changes.repository, changes.branch, changes.counted, changes.head]).toEqual(['github.com/acme/shop', 'main', true, 'ccc3333']);
    expect(changes.commits.every((c) => c.author?.email === 'ada@example.com' && c.author.name === 'Ada Example')).toBe(true);
    expect(changes.commits.map((c) => [c.sha, c.title, c.files.map((x) => x.path)])).toEqual([
      ['aaa1111', 'feat(orders): start', ['src/orders/api.ts']],
      ['bbb2222', 'docs: readme', ['README.md']],
      ['ccc3333', 'fix(orders): retry', ['src/orders/api.ts']],
    ]);
    expect(changes.commits[2]!.files[0]!.patch!.endsWith('cut at 4000 characters')).toBe(true);
    expect(f.calls.every((c) => c.headers.authorization === 'Bearer ghs')).toBe(true);
  });

  test('3098: a named branch that is not the default is read but its commits are not counted', async () => {
    const f = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] }, { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
      { match: 'repos/acme/shop/commits?sha=release', json: [{ sha: 'aaa1111' }] },
      { match: 'commits/aaa1111', json: detail('aaa1111', '2026-11-01T10:00:00Z', 'feat(orders): start', []) }]);
    const [batch] = await drain(gitConnector.discover(fixtureContext(GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'release' }), f.fetch)));
    expect([batch!.changes![0]!.branch, batch!.changes![0]!.counted]).toEqual(['release', undefined]);
    expect(batch!.changes![0]!.commits[0]!.author).toEqual({ name: 'Ada Example', email: 'ada@example.com' });
  });

  test('reads a commit once: the next run takes it from what it kept, and paths narrow the files', async () => {
    const kept = keptStore();
    const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', paths: ['src/'] });
    await drain(gitConnector.discover({ ...fixtureContext(config, api().fetch), kept }));
    const again = api();
    const [batch] = await drain(gitConnector.discover({ ...fixtureContext(config, again.fetch), kept: keptStore(kept.entries()) }));
    expect(again.calls.map((c) => c.url)).toEqual(['https://api.github.com/repos/acme/shop', 'https://api.github.com/repos/acme/shop/commits?sha=main&per_page=100&page=1', 'https://api.github.com/repos/acme/shop/tags?per_page=100&page=1']);
    expect(batch!.changes![0]!.commits.map((c) => c.files.length)).toEqual([1, 0, 1]);
  });

  test('as a GitHub App, it finds the owner\'s installation and reads with a token for that one repository, contents, metadata, pull requests, and actions only', async () => {
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const f = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
      { match: 'repos/acme/shop/installation', json: { id: 41 } },
      { match: 'app/installations/41/access_tokens', json: { token: 'ghs_shop', expires_at: '2026-10-28T11:00:00Z' } },
      { match: /repos\/acme\/shop$/, json: { default_branch: 'main' } },
      { match: 'repos/acme/shop/commits?sha=main', json: [{ sha: 'aaa1111' }] },
      { match: 'commits/aaa1111', json: detail('aaa1111', '2026-11-01T10:00:00Z', 'feat(orders): start', [{ filename: 'src/orders/api.ts' }]) },
    ]);
    const config = GitConfigSchema.parse({ app: { id: 'Iv23app', privateKey: 'KEY' }, repositories: ['acme/shop'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, f.fetch, { KEY: pem })));
    expect(batch!.changes![0]!.head).toBe('aaa1111');
    const [lookup, mint, ...reads] = f.calls;
    expect(lookup!.url).toBe('https://api.github.com/repos/acme/shop/installation');
    expect(mint!.method).toBe('POST');
    expect(JSON.parse(mint!.body!)).toEqual({ repositories: ['shop'], permissions: { contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' } });
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((c) => c.headers.authorization === 'Bearer ghs_shop')).toBe(true);
  });

  test('an installation that has not granted pull requests is asked for each optional set alone, keeps the one it granted, and the run asks without pull requests from then on', async () => {
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const f = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
      { match: 'app/installations/41/access_tokens', json: { token: 'ghs_narrow' } },
      { match: /repos\/acme\/(shop|cart)$/, json: { default_branch: 'main' } },
      { match: /repos\/acme\/(shop|cart)\/commits\?sha=main/, json: [{ sha: 'aaa1111' }] },
      { match: 'commits/aaa1111', json: detail('aaa1111', '2026-11-01T10:00:00Z', 'feat(orders): start', []) },
    ]);
    // GitHub refuses a token that asks for a permission the installation lacks.
    const refusing = async (input: Parameters<typeof f.fetch>[0], init?: Parameters<typeof f.fetch>[1]) =>
      String(input).includes('access_tokens') && String(init?.body).includes('pull_requests') ? (f.calls.push({ url: String(input), method: 'POST', headers: {}, body: String(init?.body), init }), new Response('{"message":"The permissions requested are not granted to this installation."}', { status: 422 })) : f.fetch(input, init);
    const config = GitConfigSchema.parse({ app: { id: 'Iv23app', privateKey: 'KEY', installation: 41 }, repositories: ['acme/shop', 'acme/cart'] });
    const ctx = fixtureContext(config, refusing, { KEY: pem });
    const batches = await drain(gitConnector.discover(ctx));
    expect(batches.map((b) => b.changes![0]!.repository)).toEqual(['github.com/acme/shop', 'github.com/acme/cart']);
    const asked = f.calls.filter((c) => c.url.includes('access_tokens')).map((c) => JSON.parse(c.body!).permissions);
    const narrow = { contents: 'read', metadata: 'read', actions: 'read' };
    expect(asked).toEqual([{ contents: 'read', metadata: 'read', pull_requests: 'read', actions: 'read' }, { contents: 'read', metadata: 'read', pull_requests: 'read' }, narrow, narrow]);
    expect(ctx.log.records.filter((r) => r.message === 'git pull requests not granted').length).toBe(1);
    // The refusal is handled, so it never logs as a failed request.
    expect(ctx.log.records.some((r) => r.message === 'http request failed')).toBe(false);
  });

  test('3037: checks each commit a person named: on the branch with its landing time, refused when it is off the branch or the forge has none', async () => {
    const on = `ddd4444${'0'.repeat(33)}`;
    const off = `eee5555${'0'.repeat(33)}`;
    const base = api();
    const f = fixtureFetch('', [{ match: '/pulls?', json: [] }, { match: '/tags?per_page', json: [] },
      { match: `compare/main...${on}`, json: { status: 'behind' } },
      { match: `compare/main...${off}`, json: { status: 'diverged' } },
      { match: 'commits/ddd4444', json: detail(on, '2025-06-01T10:00:00Z', 'feat: old work', []) },
      { match: 'commits/eee5555', json: detail(off, '2025-06-02T10:00:00Z', 'wip: a branch', []) },
    ]);
    const both = async (input: Parameters<typeof f.fetch>[0], init?: Parameters<typeof f.fetch>[1]) => {
      const r = await f.fetch(input, init);
      return r.status === 404 && !String(input).includes('fff6666') ? base.fetch(input, init) : r;
    };
    const config = gitConnector.checkCommits!(GitConfigSchema.parse({ repositories: ['acme/shop'] }), ['github.com/acme/shop@ddd4444', 'github.com/acme/shop@eee5555', 'github.com/acme/shop@fff6666', 'github.com/acme/other@aaa1111']);
    expect(gitConnector.readsRepository!(config, 'github.com/acme/shop')).toBe(true);
    expect(gitConnector.readsRepository!(config, 'gitlab.com/acme/shop')).toBe(false);
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, both)));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.changes![0]!.checked).toEqual([
      { sha: 'ddd4444', full: on, at: '2025-06-01T10:00:00.000Z', branches: [{ name: 'main', at: '2025-06-01T10:00:00.000Z' }] },
      { sha: 'eee5555', refused: 'commit eee5555 is not on main, the branch github.com/acme/shop lands on' },
      { sha: 'fff6666', refused: 'github.com/acme/shop has no commit fff6666' },
    ]);
    expect(f.calls.some((c) => c.url === `https://api.github.com/repos/acme/shop/compare/main...${on}?per_page=1`)).toBe(true);
  });

  test('paths match as globs, folders, and exact files, the way vantage.yaml watch names them', () => {
    expect(watches(['packages/**/*.ts'], 'packages/hub/src/main.ts')).toBe(true);
    expect(watches(['packages/**/*.ts'], 'packages/hub/README.md')).toBe(false);
    expect(watches(['*.md'], 'README.md')).toBe(true);
    expect(watches(['*.md'], 'docs/spec.md')).toBe(false);
    expect(watches(['docs/**'], 'docs/spec.md')).toBe(true);
    expect(watches(['packages/'], 'packages/hub/src/main.ts')).toBe(true);
    expect(watches(['packages'], 'packages/hub/src/main.ts')).toBe(true);
    expect(watches(['packages/'], 'packagesx/main.ts')).toBe(false);
    expect(watches(['Makefile'], 'Makefile')).toBe(true);
    expect(watches(['Makefile'], 'src/Makefile')).toBe(false);
    expect(watches(undefined, 'anything')).toBe(true);
  });

  test('a glob in paths narrows the files a run keeps', async () => {
    const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', paths: ['*.md'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, api().fetch)));
    expect(batch!.changes![0]!.commits.map((c) => c.files.map((x) => x.path))).toEqual([[], ['README.md'], []]);
  });

  test('reads the Work trailers of each commit as the items it names', async () => {
    const config = GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'] });
    const [batch] = await drain(gitConnector.discover(fixtureContext(config, api().fetch, { T: 'ghs' })));
    expect(batch!.changes![0]!.commits.map((c) => c.work)).toEqual([undefined, undefined, ['SW-12', 'PLAN-3']]);
  });

  test('a commit kept by an older reader is read once more for the keys it names', async () => {
    const config = GitConfigSchema.parse({ token: 'T', repositories: ['acme/shop'], branch: 'main' });
    const old = keptStore({ 'acme/shop@aaa1111': { sha: 'aaa1111', files: [] }, 'acme/shop@bbb2222': { sha: 'bbb2222', files: [] }, 'acme/shop@ccc3333': { sha: 'ccc3333', files: [] } });
    const f = api();
    const [batch] = await drain(gitConnector.discover({ ...fixtureContext(config, f.fetch, { T: 'ghs' }), kept: old }));
    expect(f.calls.filter((c) => c.url.includes('/commits/') && !c.url.includes('/pulls')).length).toBe(3);
    expect(batch!.changes![0]!.commits[2]!.work).toEqual(['SW-12', 'PLAN-3']);
  });

  test('a GitHub config written before forges existed parses as GitHub, unchanged', () => {
    const c = GitConfigSchema.parse({ url: 'https://git.example.com/api/v3', app: { id: 'Iv23app', privateKey: 'KEY', installation: 7 }, repositories: ['acme/shop'], branch: 'main', depth: 50, paths: ['src/'] });
    expect(c).toEqual({ forge: 'github', url: 'https://git.example.com/api/v3', app: { id: 'Iv23app', privateKey: 'KEY', installation: 7 }, repositories: ['acme/shop'], branch: 'main', depth: 50, paths: ['src/'], releases: RELEASE_TAGS });
    expect(GitConfigSchema.safeParse({ repositories: ['acme/platform/shop'] }).success).toBe(false);
  });

  test('a token and an app together are refused', () => {
    expect(GitConfigSchema.safeParse({ token: 'T', app: { id: '1', privateKey: 'K' }, repositories: ['a/b'] }).success).toBe(false);
  });

  test('names a repository by the host people use', () => {
    expect(repositoryHost('https://api.github.com')).toBe('github.com');
    expect(repositoryHost('https://git.example.com/api/v3')).toBe('git.example.com');
  });
  test('3057: finds the first release that carries a commit naming an item, keeps it, and asks no more once found', async () => {
    const own = fixtureFetch('', [
      { match: '/tags?per_page', json: [{ name: 'v1.0.0', commit: { sha: 'ccc3333' } }, { name: 'nightly', commit: { sha: 'ccc3333' } }] },
      { match: 'compare/v1.0.0...ccc3333', json: { status: 'identical' } },
    ]);
    const base = api();
    const both = async (input: Parameters<typeof own.fetch>[0], init?: Parameters<typeof own.fetch>[1]) => {
      const r = await own.fetch(input, init);
      return r.status === 404 ? base.fetch(input, init) : r;
    };
    const kept = keptStore();
    const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main' });
    const [batch] = await drain(gitConnector.discover({ ...fixtureContext(config, both), kept }));
    const commits = batch!.changes![0]!.commits;
    expect(commits[2]!.release).toEqual({ tag: 'v1.0.0', at: '2026-11-03T10:00:00.000Z' });
    expect(commits[0]!.release).toBeUndefined();
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    const again = fixtureFetch('', [{ match: /repos\/acme\/shop$/, json: { default_branch: 'main' } }, { match: '/tags?per_page', json: [{ name: 'v1.0.0', commit: { sha: 'ccc3333' } }] }, { match: 'commits?sha=main', json: [{ sha: 'ccc3333' }, { sha: 'bbb2222' }, { sha: 'aaa1111' }] }]);
    const [second] = await drain(gitConnector.discover({ ...fixtureContext(config, again.fetch), kept: keptStore(kept.entries()) }));
    expect(second!.changes![0]!.commits[2]!.release?.tag).toBe('v1.0.0');
    expect(again.calls.some((c) => c.url.includes('compare'))).toBe(false);
  });

  test('3057: in a repository that versions each component, a component tag is a release by default, and a rerun finds one cut after the commit was kept', async () => {
    const tags = [{ name: 'worker-v0.1.31', commit: { sha: 'ccc3333' } }, { name: 'api-v3.16.0', commit: { sha: 'ccc3333' } }, { name: 'nightly-build', commit: { sha: 'ccc3333' } }];
    const forge = (cut: boolean) => {
      const own = fixtureFetch('', [{ match: '/tags?per_page', json: cut ? tags : [] }, { match: /compare\/[a-z]+-v[0-9.]+\.\.\.ccc3333/, json: { status: 'identical' } }]);
      const base = api();
      return { own, fetch: async (input: Parameters<typeof own.fetch>[0], init?: Parameters<typeof own.fetch>[1]) => {
        const r = await own.fetch(input, init);
        return r.status === 404 ? base.fetch(input, init) : r;
      } };
    };
    const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main' });
    const kept = keptStore();
    // Before any tag: the commit is kept with no release.
    const [first] = await drain(gitConnector.discover({ ...fixtureContext(config, forge(false).fetch), kept }));
    expect(first!.changes![0]!.commits[2]!.release).toBeUndefined();
    // The component tags exist now; the kept commit is asked about again, and the first of them that carries it ships it.
    const cut = forge(true);
    const [second] = await drain(gitConnector.discover({ ...fixtureContext(config, cut.fetch), kept: keptStore(kept.entries()) }));
    expect(second!.changes![0]!.commits[2]!.release).toEqual({ tag: 'api-v3.16.0', at: '2026-11-03T10:00:00.000Z' });
    expect(second!.changes![0]!.commits[0]!.release).toBeUndefined();
    expect(cut.own.calls.some((c) => c.url.includes('nightly-build'))).toBe(false);
  });

  test('3059: a key of no kind the hub has names nothing, and the run spends no forge call on it', async () => {
    const own = fixtureFetch('', [{ match: '/tags?per_page', json: [{ name: 'v1.0.0', commit: { sha: 'ccc3333' } }] }, { match: 'compare/v1.0.0...ccc3333', json: { status: 'identical' } }]);
    const base = api();
    const both = async (input: Parameters<typeof own.fetch>[0], init?: Parameters<typeof own.fetch>[1]) => {
      const r = await own.fetch(input, init);
      return r.status === 404 ? base.fetch(input, init) : r;
    };
    // The hub has PLAN and not SW: the commit's SW-12 is a citation, not an item.
    const only = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', delivery: { kinds: ['PLAN'] } });
    const [batch] = await drain(gitConnector.discover({ ...fixtureContext(only, both), kept: keptStore() }));
    expect(batch!.changes![0]!.commits[2]!.work).toEqual(['PLAN-3']);
    const none = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', delivery: { kinds: ['RISK'] } });
    const quiet = api();
    const [nothing] = await drain(gitConnector.discover({ ...fixtureContext(none, quiet.fetch), kept: keptStore() }));
    expect(nothing!.changes![0]!.commits.every((c) => c.work === undefined)).toBe(true);
    expect(quiet.calls.some((c) => c.url.includes('/compare/'))).toBe(false);
  });

  test('3057: releases false reads no tags', async () => {
    const f = api();
    const config = GitConfigSchema.parse({ repositories: ['acme/shop'], branch: 'main', releases: false });
    await drain(gitConnector.discover(fixtureContext(config, f.fetch)));
    expect(f.calls.some((c) => c.url.includes('/tags'))).toBe(false);
  });

  test('3057: a repository that releases by landing reads no tags, and each commit that names an item is its own release, named after the branch, cut when it landed', async () => {
    const f = api();
    const config = GitConfigSchema.parse({ repositories: [{ repository: 'acme/shop', releases: 'landing' }], branch: 'main' });
    const [batch] = await drain(gitConnector.discover({ ...fixtureContext(config, f.fetch), kept: keptStore() }));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    const commits = batch!.changes![0]!.commits;
    expect(commits[2]!.release).toEqual({ tag: 'main', at: '2026-11-03T10:00:00.000Z' });
    expect(commits[0]!.release).toBeUndefined();
    expect(f.calls.some((c) => c.url.includes('/tags') || c.url.includes('/compare/'))).toBe(false);
  });

  test('3057: an entry\'s own rule wins over the connector\'s, a plain entry keeps the connector\'s, and a checked commit by landing is released on its own day', async () => {
    const config = GitConfigSchema.parse({ repositories: ['acme/shop', { repository: 'acme/deploy' }], releases: 'landing', check: ['github.com/acme/shop@aaa1111'] });
    expect(config.repositories).toEqual(['acme/shop', { repository: 'acme/deploy' }]);
    expect(gitConnector.readsRepository!(config, 'github.com/acme/deploy')).toBe(true);
    const f = fixtureFetch('', [{ match: 'compare/main...aaa1111', json: { status: 'behind' } }]);
    const both = async (input: Parameters<typeof f.fetch>[0], init?: Parameters<typeof f.fetch>[1]) => {
      const r = await f.fetch(input, init);
      return r.status === 404 ? api().fetch(input, init) : r;
    };
    const shop = GitConfigSchema.parse({ ...config, repositories: ['acme/shop'], branch: 'main' });
    const [batch] = await drain(gitConnector.discover({ ...fixtureContext(shop, both), kept: keptStore() }));
    expect(batch!.changes![0]!.checked![0]!.release).toEqual({ tag: 'main', at: '2026-11-01T10:00:00.000Z' });
    const tags = GitConfigSchema.parse({ repositories: [{ repository: 'acme/shop', releases: false }], branch: 'main', releases: 'landing' });
    const quiet = api();
    const [none] = await drain(gitConnector.discover({ ...fixtureContext(tags, quiet.fetch), kept: keptStore() }));
    expect(none!.changes![0]!.commits.every((c) => c.release === undefined)).toBe(true);
  });

  test('an entry names one repository and nothing else', () => {
    expect(GitConfigSchema.safeParse({ repositories: [{ repository: 'acme/shop', releases: 'landing', branch: 'main' }] }).success).toBe(false);
    expect(GitConfigSchema.safeParse({ repositories: [{ repository: 'acme/platform/shop' }] }).success).toBe(false);
  });
});
