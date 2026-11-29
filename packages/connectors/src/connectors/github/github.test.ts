import { describe, expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { runConnector } from '../../run.ts';
import { drain, fixtureFetch, testContext } from '../../testing.ts';
import { githubConnector, GithubConfigSchema, nextLink } from './github.ts';

const dir = `${import.meta.dir}/fixtures`;

function api() {
  return fixtureFetch(dir, [
    { match: 'repos/acme/shop/issues?state=open&per_page=100&page=2', file: 'shop-2.json' },
    { match: 'repos/acme/shop/issues', file: 'shop-1.json', headers: { link: '<https://api.github.com/repos/acme/shop/issues?state=open&per_page=100&page=2>; rel="next", <https://api.github.com/repos/acme/shop/issues?state=open&per_page=100&page=2>; rel="last"' } },
    { match: 'repos/acme/relay/issues', file: 'relay.json' },
  ]);
}

const config = GithubConfigSchema.parse({ token: 'GITHUB_TOKEN', repositories: ['acme/shop', 'acme/relay'], severities: { P0: 'critical' } });

describe('github connector', () => {
  test('reads the open issues list per repository, follows the Link header, and sends the token', async () => {
    const f = api();
    const batches = await drain(githubConnector.discover(testContext(config, f.fetch, { GITHUB_TOKEN: 'ghs' })));
    expect(f.calls.map((c) => c.url.replace('https://api.github.com/', ''))).toEqual([
      'repos/acme/shop/issues?state=open&per_page=100',
      'repos/acme/shop/issues?state=open&per_page=100&page=2',
      'repos/acme/relay/issues?state=open&per_page=100',
    ]);
    expect(f.calls.every((c) => c.headers.authorization === 'Bearer ghs')).toBe(true);
    expect(batches.map((b) => b.items?.length)).toEqual([3, 1]);
    expect(batches.every((b) => b.partial && b.entities.length === 0)).toBe(true);
  });

  test('tells pull requests from issues, drafts from open, and points every item at the repository fact', async () => {
    const [shop, relay] = await drain(githubConnector.discover(testContext(config, api().fetch, { GITHUB_TOKEN: 'ghs' })));
    expect(shop!.items).toEqual([
      { id: 'acme/shop#42', kind: 'pr', title: '#42 Retry payment webhooks', url: 'https://github.com/acme/shop/pull/42', status: 'open', updated: '2026-10-28T07:00:00.000Z', target: { fact: 'repository', value: 'acme/shop' } },
      { id: 'acme/shop#41', kind: 'pr', title: '#41 Spike: new cart layout', url: 'https://github.com/acme/shop/pull/41', status: 'draft', updated: '2026-10-26T12:00:00.000Z', target: { fact: 'repository', value: 'acme/shop' } },
      { id: 'acme/shop#39', kind: 'issue', title: '#39 Checkout fails for saved cards', url: 'https://github.com/acme/shop/issues/39', severity: 'critical', status: 'open', updated: '2026-10-28T09:10:00.000Z', target: { fact: 'repository', value: 'acme/shop' } },
    ]);
    expect(relay!.items?.[0]?.severity).toBe('low');
  });

  test('leaves out pull requests or issues when the config says so, and reads without a token', async () => {
    const f = api();
    const { token: _t, ...rest } = config;
    const batches = await drain(githubConnector.discover(testContext({ ...rest, pulls: false }, f.fetch)));
    expect(batches.flatMap((b) => b.items ?? []).map((i) => i.kind)).toEqual(['issue', 'issue']);
    expect(f.calls[0]!.headers.authorization).toBeUndefined();
  });

  test('runConnector folds the repositories into one full batch', async () => {
    const run = await runConnector(githubConnector, testContext<unknown>(config, api().fetch, { GITHUB_TOKEN: 'ghs' }), 'gh');
    expect(run.batch.items).toHaveLength(4);
    expect(run.batch.partial).toBeUndefined();
  });

  test('a failing repository stops the run with the status', async () => {
    const f = fixtureFetch(dir, [{ match: 'issues', json: { message: 'Not Found' }, status: 404 }]);
    await expect(drain(githubConnector.discover(testContext(config, f.fetch, { GITHUB_TOKEN: 'ghs' })))).rejects.toThrow('404');
  });

  test('as a GitHub App, it reads each repository with its own token, asking for issues, pull requests, and metadata only', async () => {
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
    const f = fixtureFetch(dir, [
      { match: 'app/installations/77/access_tokens', json: { token: 'ghs_app' } },
      { match: 'repos/acme/shop/issues', file: 'shop-2.json' },
      { match: 'repos/acme/relay/issues', file: 'relay.json' },
    ]);
    const appConfig = GithubConfigSchema.parse({ app: { id: '123', installation: 77, privateKey: 'GITHUB_APP_KEY' }, repositories: ['acme/shop', 'acme/relay'] });
    await drain(githubConnector.discover(testContext(appConfig, f.fetch, { GITHUB_APP_KEY: pem })));
    expect(f.calls.map((c) => c.method)).toEqual(['POST', 'GET', 'POST', 'GET']);
    expect(f.calls.filter((c) => c.method === 'POST').map((c) => JSON.parse(c.body!))).toEqual([
      { repositories: ['shop'], permissions: { issues: 'read', pull_requests: 'read', metadata: 'read' } },
      { repositories: ['relay'], permissions: { issues: 'read', pull_requests: 'read', metadata: 'read' } },
    ]);
    expect(f.calls.filter((c) => c.method === 'GET').map((c) => c.headers.authorization)).toEqual(['Bearer ghs_app', 'Bearer ghs_app']);
  });

  test('a token and an app together are refused', () => {
    expect(GithubConfigSchema.safeParse({ token: 'T', app: { id: '1', installation: 1, privateKey: 'K' }, repositories: ['a/b'] }).success).toBe(false);
  });

  test('nextLink finds the next page only', () => {
    expect(nextLink('<https://x/a?page=3>; rel="next", <https://x/a?page=9>; rel="last"')).toBe('https://x/a?page=3');
    expect(nextLink('<https://x/a?page=1>; rel="prev"')).toBeUndefined();
    expect(nextLink(null)).toBeUndefined();
  });

  test('reads the issues the hub names, in any repository, and reports the ones still open with the fact ticket', async () => {
    const f = fixtureFetch(dir, [
      { match: 'repos/acme/comet/issues/7', json: { number: 7, title: 'Vault keys', html_url: 'https://github.com/acme/comet/issues/7', state: 'open', updated_at: '2026-10-28T07:00:00Z', labels: [] } },
      { match: 'repos/acme/comet/issues/9', json: { number: 9, title: 'Old', html_url: 'https://github.com/acme/comet/issues/9', state: 'closed', updated_at: '2026-10-28T07:00:00Z', labels: [] } },
    ]);
    const only = githubConnector.readTickets!(GithubConfigSchema.parse({ token: 'GITHUB_TOKEN' }), ['acme/comet#7', 'acme/comet#9', 'acme/comet#404', 'OPS-1']);
    expect(only.tickets).toEqual(['acme/comet#7', 'acme/comet#9', 'acme/comet#404']);
    const ctx = testContext(only, f.fetch, { GITHUB_TOKEN: 'ghs' });
    const { batch } = await runConnector(githubConnector, ctx, 'gh');
    expect(batch.items).toEqual([
      { id: 'acme/comet#7', kind: 'issue', title: 'acme/comet#7 Vault keys', url: 'https://github.com/acme/comet/issues/7', status: 'open', updated: '2026-10-28T07:00:00.000Z', target: { fact: 'ticket', value: 'acme/comet#7' } },
      { id: 'acme/comet#404', kind: 'issue', title: 'acme/comet#404 cannot be read', status: 'unreadable: 404', target: { fact: 'ticket-unreadable', value: 'acme/comet#404' } },
    ]);
    expect(ctx.log.records.find((r) => r.message === 'github cannot read ticket')?.fields).toEqual({ ticket: 'acme/comet#404', status: 404 });
  });
});
