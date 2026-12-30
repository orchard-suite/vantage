/** Deployments a catalog recorded are kept per source, and a code reader is served the evidence the kinds name (VAN-3059), by tier (VAN-3171). */
import { describe, expect, test } from 'bun:test';
import { gitConnector, type Connector } from '@vantage/connectors';
import { bare } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { sourceById } from '../sources/repo.ts';
import { agent } from '../mcp/testing.ts';

const SHOP = `title: Shop roadmap
kind: { prefix: SHOP, name: Shop roadmap, base: delivery-gated, roles: { approver: [author@example.com] } }
views: []
`;
const sha = (c: string): string => c.repeat(40);

// A failed deployment is kept and never served as evidence.
describe('deployments as delivery evidence', () => {
  test('a catalog run\'s deployments are kept, queue the code reader, and reach it by the tiers and branches the kinds name', async () => {
    const t = await bare({ connectors: [gitConnector as Connector] });
    const me = await t.bearer('author', { admin: true });
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: SHOP }) })).status).toBe(201);
    const git = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config: { forge: 'github', token: 'secret:gh', repositories: ['acme/shop'] }, clientId: 'c-git' }) });
    const catalog = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Catalog', slug: 'catalog', connector: 'push', clientId: 'c-cat' }) });
    expect(git.status).toBe(201);
    // The hub's pool runs it, so the hub can queue its run when a deployment comes in.
    await t.ctx.db.query('update sources set every_minutes = 60, approval = \'approved\' where id = $1', [git.body['id'] as string]);
    const deployments = [
      { id: 'd1', repository: 'github.com/acme/shop', environment: 'Test', sha: sha('a'), at: '2026-11-02T09:00:00Z' },
      { id: 'd2', repository: 'github.com/acme/shop', environment: 'production', sha: sha('a'), at: '2026-11-03T09:00:00Z' },
      { id: 'd3', repository: 'github.com/acme/shop', environment: 'staging', sha: sha('b'), at: '2026-11-03T10:00:00Z' },
      { id: 'd4', repository: 'github.com/acme/other', environment: 'production', sha: sha('c'), at: '2026-11-03T11:00:00Z' },
      { id: 'd5', repository: 'github.com/acme/shop', environment: 'production', sha: sha('b'), at: '2026-11-04T09:00:00Z', status: 'failed' },
      // A spelling of its own reaches a path only through the tier its binding maps it to, and one it maps to none is listed on the run.
      { id: 'd6', repository: 'github.com/acme/shop', environment: 'uat', tier: 'test', sha: sha('d'), at: '2026-11-05T09:00:00Z' },
      { id: 'd7', repository: 'github.com/acme/shop', environment: 'qa-east', sha: sha('e'), at: '2026-11-05T10:00:00Z' },
    ];
    const res = await t.json(`/api/v1/connector/${catalog.body['id'] as string}/batches`, { method: 'POST', headers: await t.connector('c-cat'), body: JSON.stringify({ partial: true, entities: [], deployments }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
    expect((await t.ctx.db.query<{ n: number }>('select count(*)::int as n from deployments'))[0]!.n).toBe(7);
    const run = await t.ctx.db.query<{ warnings: string[] }>('select warnings from source_runs where source_id = $1', [catalog.body['id'] as string]);
    expect(run[0]!.warnings.join('\n')).toContain('maps no tier for qa-east,');
    const queued = await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'connector-run' and payload->>'sourceId' = $1", [git.body['id'] as string]);
    expect(queued[0]!.n).toBeGreaterThan(0);

    const served = (await servedConfig(t.ctx, (await sourceById(t.ctx.db, git.body['id'] as string))!)) as { delivery?: unknown };
    expect(served.delivery).toEqual({
      branches: ['release/*'],
      environments: ['production', 'test'],
      deployments: [
        { repository: 'github.com/acme/shop', environment: 'production', sha: sha('a'), at: '2026-11-03T09:00:00.000Z' },
        { repository: 'github.com/acme/shop', environment: 'test', sha: sha('a'), at: '2026-11-02T09:00:00.000Z' },
        { repository: 'github.com/acme/shop', environment: 'test', sha: sha('d'), at: '2026-11-05T09:00:00.000Z' },
      ],
      // Every code a key may carry: the space's own, and the name an older kind file gave its kind (VAN-3144).
      kinds: ['AUTH', 'SHOP'],
      tests: [],
    });
  });

  test('a path names only a tier the organization holds, and a tier a path names cannot be dropped', async () => {
    const t = await bare();
    const me = await t.bearer('author', { admin: true });
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const kind = (env: string) => `title: Rollout
kind: { prefix: ROLL, name: Rollout, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a rollout goes live
    states:
      - { id: building, text: Building, class: in-progress }
      - { id: live, text: Live, class: done, evidence: [{ deployment: ${env} }] }
    moves:
      - { from: building, to: live, label: deployed, who: [proof] }
`;
    const refused = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: kind('prod-east') }) });
    expect(JSON.stringify(refused.body)).toContain('prod-east, which is not a tier');
    const root = await agent(t, me.headers);
    expect(await root.call('vantage_patch', { edits: [{ address: 'hub/settings', old: '    - production', new: '    - production\n    - prod-east' }] })).toContain('delivery.tiers changed');
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: kind('Prod-East') }) })).status).toBe(201);
    expect((await root.attempt('vantage_patch', { edits: [{ address: 'hub/settings', old: '    - prod-east\n', new: '' }] })).text).toContain('names prod-east');
  });
});
