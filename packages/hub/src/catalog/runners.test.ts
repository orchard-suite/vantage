/** What runs on its own reaches the catalog (VAN-3021, ORC-0062): every workspace, a personal one with only its owner and installs, and each agent, routine, job install, connector, and publication, tied to what it serves. */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';
import { installJob, switchInstall } from '../jobs/install-write.ts';
import { createAgent } from '../auth/agents.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { makeRoutine } from '../tracking/routine-write.ts';
import { move, put } from '../tracking/write.ts';
import { putSecret } from '../secrets.ts';
import { pushCatalog } from './push.ts';
import { PREFIX } from './kinds.ts';

const PUSH = { url: 'https://catalog.example.com', token: 'catalog-push' };
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const REQUESTS = 'title: Shop asks\nkind: { prefix: ASK, name: Shop asks, base: request }\nviews: []\n';
const DOC = 'title: Checkout\nnodes:\n  - { name: Shop API, type: api }\nviews: []\n';
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

type Sent = { blueprint: string; key: string; title: string; fields: Record<string, unknown>; relations: Record<string, unknown> };

describe('what runs on its own, in the catalog', () => {
  test('each workspace, agent, routine, job install, connector, and publication is pushed with its settings and what it is tied to', async () => {
    const { t, net, ada, bob, wsId } = await seeded({ CATALOG_PUSH: JSON.stringify(PUSH) });
    const org = ada.principal.orgId;
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, org, 'catalog-push', 'push-123');
    for (const yaml of [WORK, REQUESTS, DOC]) expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    await replaceScopes(t.ctx.db, org, 'hub', [{ id: 'shop', name: 'shop', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    await setWorkspaceScope(t.ctx.db, org, wsId, 'shop');
    const agent = await createAgent(t.ctx.db, { orgId: org, userId: ada.principal.userId, name: 'tidy-up', client: 'graft', host: 'runtime-1' });
    const standing = await grantStanding(t.ctx, ada.principal, { agent: agent.id, scope: 'shop', policy: ['file'], ends: nextYear });
    await makeRoutine(t.ctx, ada.principal, { delegation: standing.number, name: 'Take what starts', on: 'moved', kind: 'SW', to: 'doing' });
    await put(t.ctx, ada.principal, { kind: 'ASK', title: 'A coach for my goals', owner: 'me', scope: 'shop', labels: { size: 'small' } }, 'a1');
    await move(t.ctx, ada.principal, 'ASK-1', { to: 'triaged' }, 'a2');

    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', budget: { amount: 20, per: '7d' } });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], request: 'ASK-1', guidance: 'Keep it short.' });
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    const bobs = (await t.ctx.db.query<{ id: string; slug: string }>("select id, slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!;
    const own = await installJob(t.ctx, ada.principal, { workspace: bobs.slug, template: 'tidy-up' });

    const docId = (await t.ctx.db.query<{ id: string }>("select id from documents where slug = 'checkout'"))[0]!.id;
    await t.ctx.db.query("insert into sources (id, org_id, name, connector, slug, workspace_id, client_id, approval, every_minutes) values ('src-1', $1, 'Shop catalog', 'orrery', 'shop-catalog', $2, 'c1', 'approved', 60)", [org, wsId]);
    await t.ctx.db.query("insert into sources (id, org_id, name, connector, slug, workspace_id, client_id) values ('src-2', $1, 'Bob notes', 'git', 'bob-notes', $2, 'c1')", [org, bobs.id]);
    await t.ctx.db.query(`insert into publications (id, org_id, workspace_id, document_id, name, formats, target, trigger, approval) values ('pub-1', $1, $2, $3, 'Checkout wiki', '["png"]', 'confluence', '{"kind":"on-change"}', 'approved')`, [org, wsId, docId]);
    expect(Number((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'catalog' and state = 'queued'"))[0]!.n)).toBe(1);

    expect(await pushCatalog(t.ctx, org)).toMatchObject({ status: 'pushed' });
    const slug = (await t.ctx.db.query<{ slug: string }>('select slug from orgs where id = $1', [org]))[0]!.slug;
    const sent = net.calls.filter((c) => c.url.endsWith('/entities')).flatMap((c) => (JSON.parse(c.body!) as { entities: Sent[] }).entities);
    const one = (blueprint: string, key: string): Sent | undefined => sent.find((e) => e.blueprint === `${PREFIX}${blueprint}` && e.key === `${slug}/${key}`);
    const ws = `${PREFIX}workspace:${slug}/shop-floor`;

    expect(one('workspace', 'shop-floor')).toMatchObject({ fields: { kind: 'team', scope: 'shop', level: 'internal', owner: 'ada@example.com' } });
    expect(one('workspace', bobs.slug)).toMatchObject({ fields: { kind: 'personal', owner: 'bob@example.com' } });
    // A personal workspace's contents stay out: its connector does not travel.
    expect(sent.some((e) => e.title === 'Bob notes')).toBe(false);

    expect(one('agent', `agent/${agent.id}`)).toMatchObject({ title: 'tidy-up', fields: { person: 'ada@example.com', client: 'graft', host: 'runtime-1', template: 'tidy-up' } });
    expect(one('routine', 'routine/1')).toMatchObject({ fields: { on: 'moved', state: 'on', made_by: 'ada@example.com' }, relations: { delegation: `${PREFIX}delegation:${slug}/delegation/${standing.number}`, kind: `${PREFIX}kind:${slug}/kind/SW` } });

    expect(one('install', `install/${tidy.id}`)).toMatchObject({ title: 'tidy-up in shop-floor', fields: { template: 'tidy-up', mode: 'workspace', acts: 'suggest', budget: 20, budget_per: '7d', on: true, installed_by: 'ada@example.com', turned_on_by: ['ada@example.com'] }, relations: { workspace: ws, request: null } });
    expect(one('install', `install/${coach.id}`)).toMatchObject({ fields: { mode: 'personal', guidance: 'Keep it short.', people: ['bob@example.com'], on_for: ['bob@example.com'], turned_on_by: ['ada@example.com'] }, relations: { workspace: ws, request: `${PREFIX}item:${slug}/ASK-1` } });
    expect(one('install', `install/${own.id}`)).toMatchObject({ fields: { on: false }, relations: { workspace: `${PREFIX}workspace:${slug}/${bobs.slug}` } });

    expect(one('connector', 'shop-floor/connector/shop-catalog')).toMatchObject({ fields: { system: 'orrery', schedule: 'every 60 minutes', approval: 'approved', enabled: true }, relations: { workspace: ws } });
    expect(one('publication', 'shop-floor/publication/pub-1')).toMatchObject({ fields: { system: 'confluence', formats: ['png'], on: 'on-change' }, relations: { workspace: ws, document: `${PREFIX}document:${slug}/shop-floor/checkout` } });

    // A removed install leaves the catalog on the next push, which is a snapshot.
    await t.json(`/api/v1/installs/${own.id}`, { method: 'DELETE', headers: ada.headers });
    net.calls.length = 0;
    expect(await pushCatalog(t.ctx, org)).toMatchObject({ status: 'pushed' });
    const again = net.calls.filter((c) => c.url.endsWith('/entities')).flatMap((c) => (JSON.parse(c.body!) as { entities: Sent[] }).entities);
    expect(again.some((e) => e.key === `${slug}/install/${own.id}`)).toBe(false);
    expect(net.calls.at(-1)!.url).toBe('https://catalog.example.com/v1/ingest/runs/run-1/commit');
  });
});
