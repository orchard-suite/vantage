import { expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { runConnector } from '../../run.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { githubConnector, GithubConfigSchema } from './github.ts';

const dir = `${import.meta.dir}/fixtures`;
const next = '<https://api.github.com/repos/acme/shop/issues?state=open&per_page=100&page=2>; rel="next", <https://api.github.com/repos/acme/shop/issues?state=open&per_page=100&page=2>; rel="last"';
const api = () => fixtureFetch(dir, [
  { match: 'repos/acme/shop/issues?state=open&per_page=100&page=2', file: 'shop-2.json' },
  { match: 'repos/acme/shop/issues', file: 'shop-1.json', headers: { link: next } },
  { match: 'repos/acme/relay/issues', file: 'relay.json' },
]);
const config = GithubConfigSchema.parse({ token: 'GITHUB_TOKEN', repositories: ['acme/shop', 'acme/relay'], severities: { P0: 'critical' } });

test('reads every page of open issues per repository with the token, telling pull requests, drafts, and issues apart', async () => {
  const f = api();
  const batches = await drain(githubConnector.discover(fixtureContext(config, f.fetch, { GITHUB_TOKEN: 'ghs' })));
  expect(f.calls.map((c) => c.url.replace('https://api.github.com/', ''))).toEqual(['repos/acme/shop/issues?state=open&per_page=100', 'repos/acme/shop/issues?state=open&per_page=100&page=2', 'repos/acme/relay/issues?state=open&per_page=100']);
  expect(f.calls.every((c) => c.headers.authorization === 'Bearer ghs')).toBe(true);
  expect(batches.every((b) => b.partial && b.entities.length === 0)).toBe(true);
  const [shop, relay] = batches;
  expect(shop!.items).toEqual([
    { id: 'acme/shop#42', kind: 'pr', title: '#42 Retry payment webhooks', url: 'https://github.com/acme/shop/pull/42', status: 'open', updated: '2026-10-28T07:00:00.000Z', target: { fact: 'repository', value: 'acme/shop' } },
    { id: 'acme/shop#41', kind: 'pr', title: '#41 Spike: new cart layout', url: 'https://github.com/acme/shop/pull/41', status: 'draft', updated: '2026-10-26T12:00:00.000Z', target: { fact: 'repository', value: 'acme/shop' } },
    { id: 'acme/shop#39', kind: 'issue', title: '#39 Checkout fails for saved cards', url: 'https://github.com/acme/shop/issues/39', severity: 'critical', status: 'open', updated: '2026-10-28T09:10:00.000Z', target: { fact: 'repository', value: 'acme/shop' } },
  ]);
  expect(relay!.items).toHaveLength(1);
  // Pull requests left out by the config, and a public read with no token.
  const { token: _t, ...rest } = config;
  const bare = api();
  expect((await drain(githubConnector.discover(fixtureContext({ ...rest, pulls: false }, bare.fetch)))).flatMap((b) => b.items ?? []).map((i) => i.kind)).toEqual(['issue', 'issue']);
  expect(bare.calls[0]!.headers.authorization).toBeUndefined();
  // A repository that cannot be read stops the run with its status, never a quiet empty list.
  const missing = fixtureFetch(dir, [{ match: 'issues', json: { message: 'Not Found' }, status: 404 }]);
  await expect(drain(githubConnector.discover(fixtureContext(config, missing.fetch, { GITHUB_TOKEN: 'ghs' })))).rejects.toThrow('404');
});

test('as a GitHub App it asks each repository for a read-only token of its own, and never takes a token beside the app', async () => {
  expect(GithubConfigSchema.safeParse({ token: 'T', app: { id: '1', installation: 1, privateKey: 'K' }, repositories: ['a/b'] }).success).toBe(false);
  const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
  const f = fixtureFetch(dir, [{ match: 'app/installations/77/access_tokens', json: { token: 'ghs_app' } }, { match: 'repos/acme/shop/issues', file: 'shop-2.json' }, { match: 'repos/acme/relay/issues', file: 'relay.json' }]);
  const appConfig = GithubConfigSchema.parse({ app: { id: '123', installation: 77, privateKey: 'GITHUB_APP_KEY' }, repositories: ['acme/shop', 'acme/relay'] });
  await drain(githubConnector.discover(fixtureContext(appConfig, f.fetch, { GITHUB_APP_KEY: pem })));
  expect(f.calls.map((c) => c.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
  const read = { issues: 'read', pull_requests: 'read', metadata: 'read' };
  expect(f.calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body!))).toEqual([{ repositories: ['shop'], permissions: read }, { repositories: ['relay'], permissions: read }]);
  expect(f.calls.filter((c) => c.method === 'GET').map((c) => c.headers.authorization)).toEqual(['Bearer ghs_app', 'Bearer ghs_app']);
});

test('reads the issues the hub names in any repository, reports those still open, and names one it cannot read', async () => {
  const issue = (n: number, title: string, state: string) => ({ match: `repos/acme/comet/issues/${n}`, json: { number: n, title, html_url: `https://github.com/acme/comet/issues/${n}`, state, updated_at: '2026-10-28T07:00:00Z', labels: [] } });
  const f = fixtureFetch(dir, [issue(7, 'Vault keys', 'open'), issue(9, 'Old', 'closed')]);
  const only = githubConnector.readTickets!(GithubConfigSchema.parse({ token: 'GITHUB_TOKEN' }), ['acme/comet#7', 'acme/comet#9', 'acme/comet#404', 'OPS-1']);
  expect(only.tickets).toEqual(['acme/comet#7', 'acme/comet#9', 'acme/comet#404']);
  const { batch } = await runConnector(githubConnector, fixtureContext(only, f.fetch, { GITHUB_TOKEN: 'ghs' }), 'gh');
  expect(batch.items).toEqual([
    { id: 'acme/comet#7', kind: 'issue', title: 'acme/comet#7 Vault keys', url: 'https://github.com/acme/comet/issues/7', status: 'open', updated: '2026-10-28T07:00:00.000Z', target: { fact: 'ticket', value: 'acme/comet#7' } },
    { id: 'acme/comet#404', kind: 'issue', title: 'acme/comet#404 cannot be read', status: 'unreadable: 404', target: { fact: 'ticket-unreadable', value: 'acme/comet#404' } },
  ]);
});
