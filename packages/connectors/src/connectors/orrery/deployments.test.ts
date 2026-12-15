import { expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { orreryConnector, OrreryConfigSchema } from './orrery.ts';
import { repositoryFromKey, repositoryOf } from './deployments.ts';

const rev = (c: string): string => c.repeat(40);

const page = (entities: unknown[]) => ({ entities, total: entities.length, limit: 200, offset: 0 });

const deployments = page([
  // A forge deployment names its repository and environment itself.
  { blueprint: 'sw_deployment', key: 'forge/shop/41', title: 'shop #41', state: 'active', fields: { status: 'succeeded', revision: rev('a'), deployed_at: '2026-11-02T10:00:00Z', environment_name: 'Test' }, relations: { repository: [{ blueprint: 'sw_repository', key: 'github/acme/shop' }] } },
  // A sync names its app, whose repository and environment stand in.
  { blueprint: 'sw_deployment', key: 'home/argocd/shop/7', title: 'shop #7', state: 'active', fields: { status: 'succeeded', revision: rev('b'), deployed_at: '2026-11-03T10:00:00Z' }, relations: { app: [{ blueprint: 'argocd_app', key: 'home/argocd/shop' }], repository: [{ blueprint: 'sw_repository', key: 'github/acme/storefront' }] } },
  // A self-hosted forge maps by hosts, and one with a dot is a host already.
  { blueprint: 'sw_deployment', key: 'forge/relay/2', title: 'relay #2', state: 'active', fields: { status: 'failed', revision: rev('c'), deployed_at: '2026-11-03T11:00:00Z', environment_name: 'production' }, relations: { repository: [{ blueprint: 'sw_repository', key: 'git.example.com/acme/relay' }] } },
  // Nothing says where it came from, so it is left out.
  { blueprint: 'sw_deployment', key: 'forge/lost/1', title: 'lost #1', state: 'active', fields: { status: 'succeeded', revision: rev('d'), deployed_at: '2026-11-03T12:00:00Z', environment_name: 'production' }, relations: {} },
  // An infrastructure apply is recorded with only its service, and its address is the catalog's run, whose approval says who approved it (VAN-3171).
  { blueprint: 'sw_deployment', key: 'github/acme/infra/live/prod/1', title: 'live prod', state: 'active', fields: { status: 'succeeded', revision: rev('e'), deployed_at: '2026-11-03T13:00:00Z', environment_name: 'prod', url: 'https://catalog.example.com/actions/runs/r42' }, relations: { service: [{ blueprint: 'sw_service', key: 'github/acme/infra/live' }] } },
]);

const services = page([{ blueprint: 'sw_service', key: 'github/acme/infra/live', title: 'live', state: 'active', fields: { repository_url: 'https://github.com/acme/infra' }, relations: {} }]);
const approvals = page([{ blueprint: 'it_approval', key: 'orrery/run/r42', title: 'Apply infrastructure on live', state: 'active', fields: { decision: 'approved', approved_by: ['Ops@Example.com'], decided_by: 'Ops@Example.com', decided_at: '2026-11-03T12:30:00Z' }, relations: {} }]);

const apps = page([{ blueprint: 'argocd_app', key: 'home/argocd/shop', title: 'shop', state: 'active', fields: { repo_url: 'https://github.com/acme/shop.git' }, relations: { environment: [{ blueprint: 'sw_environment', key: 'production' }] } }]);

test('Orrery deployments that ended in the window are read with repository, environment, commit, and time, and none without the config', async () => {
  // a repository is named host/owner/name from a key or a URL
  {
    const hosts = { github: 'github.com', gitlab: 'gitlab.com' };
    expect(repositoryFromKey('github/acme/shop', hosts)).toBe('github.com/acme/shop');
    expect(repositoryFromKey('gitlab/acme/platform/relay', hosts)).toBe('gitlab.com/acme/platform/relay');
    expect(repositoryFromKey('git.example.com/acme/relay', hosts)).toBe('git.example.com/acme/relay');
    expect(repositoryFromKey('bitbucket/acme/shop', hosts)).toBeUndefined();
    expect(repositoryOf('https://github.com/acme/shop.git')).toBe('github.com/acme/shop');
    expect(repositoryOf('git@gitlab.com:acme/platform/relay.git')).toBe('gitlab.com/acme/platform/relay');
    expect(repositoryOf('not a url')).toBeUndefined();
  }
  // reads the deployments that ended in the window, succeeded or failed, each with its repository, environment, commit, and time, before any blueprint
  {
    const f = fixtureFetch('', [
      { match: '/v1/whoami', json: { web: 'https://catalog.example.com/' } },
      { match: 'blueprint=sw_deployment', json: deployments },
      { match: 'blueprint=argocd_app', json: apps },
      { match: 'blueprint=sw_service', json: services },
      { match: 'blueprint=it_approval', json: approvals },
    ]);
    const config = OrreryConfigSchema.parse({ url: 'https://catalog.example.test', token: 'T', blueprints: [], alerts: false, deployments: { days: 14, tiers: { Test: 'staging', prod: 'production' } } });
    const ctx = fixtureContext(config, f.fetch, { T: 'tok' });
    const [batch] = await drain(orreryConnector.discover(ctx));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.deployments!.map(({ id, repository, environment, sha, at }) => [id, repository, environment, sha.slice(0, 1), at])).toEqual([
      ['sw_deployment:forge/shop/41', 'github.com/acme/shop', 'test', 'a', '2026-11-02T10:00:00.000Z'],
      ['sw_deployment:home/argocd/shop/7', 'github.com/acme/shop', 'production', 'b', '2026-11-03T10:00:00.000Z'],
      ['sw_deployment:forge/relay/2', 'git.example.com/acme/relay', 'production', 'c', '2026-11-03T11:00:00.000Z'],
      ['sw_deployment:github/acme/infra/live/prod/1', 'github.com/acme/infra', 'prod', 'e', '2026-11-03T13:00:00.000Z'],
    ]);
    // A failed deployment comes too, marked, so the hub can tell it from evidence.
    expect(batch!.deployments!.map((d) => d.status)).toEqual(['succeeded', 'succeeded', 'failed', 'succeeded']);
    // The binding maps a name to its tier once, in any case; a name it does not map goes with none, for the hub to place or list.
    expect(batch!.deployments!.map((d) => d.tier)).toEqual(['staging', undefined, undefined, 'production']);
    expect(batch!.deployments!.map((d) => d.approvals)).toEqual([undefined, undefined, undefined, [{ by: 'ops@example.com', at: '2026-11-03T12:30:00.000Z' }]]);
    expect(batch!.deployments![0]!.url).toBe('https://catalog.example.com/entities/sw_deployment/forge/shop/41');
    const asked = new URL(f.calls.find((c) => c.url.includes('blueprint=sw_deployment'))!.url);
    expect(JSON.parse(asked.searchParams.get('filter')!)).toEqual({ and: [{ field: 'status', op: 'in', value: ['succeeded', 'failed'] }, { field: 'deployed_at', op: 'within', value: '14d' }] });
    expect(ctx.log.records.some((r) => r.message === 'orrery deployments read' && (r.fields as { skipped: number }).skipped === 1)).toBe(true);
  }
  // a config without deployments reads none
  {
    const f = fixtureFetch('', [{ match: '/v1/whoami', json: { web: 'https://catalog.example.com/' } }]);
    const config = OrreryConfigSchema.parse({ url: 'https://catalog.example.test', token: 'T', blueprints: [], alerts: false });
    expect(await drain(orreryConnector.discover(fixtureContext(config, f.fetch, { T: 'tok' })))).toEqual([]);
    expect(f.calls.some((c) => c.url.includes('sw_deployment'))).toBe(false);
  }
});

