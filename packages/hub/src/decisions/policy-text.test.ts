/** Ruling policies are text at `policies`: who may change each layer, the lock, the preview of who gains and loses, deputies, and the old setting's migration (VAN-2016). */
import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bare, world, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { changeLayer, changePolicies, parsePoliciesText, policiesDoc } from './policy-text.ts';
import { layerPolicy } from './policy.ts';

const TREE = `source: hub
scopes:
  - id: acme
    name: Acme
    kind: organization
    steward: person:ada@example.com
  - id: shop
    name: Shop
    kind: program
    parent: acme
    steward: person:bob@example.com
workspaces:
  shop: shop
`;

/** The Shop space with its registry, and the scope tree: Ada stewards Acme, Bob stewards Shop, Cara leads. */
const shop = world(async (t) => {
  const admin = await agent(t, (await t.bearer('ada', { admin: true })).headers);
  await t.bearer('bob');
  await t.bearer('cara', { groups: ['leads'] });
  await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
  await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: 'shop', prefix: 'SHOP', name: 'Shop decisions' } });
  await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
  return {};
});

/** The tests share one hub, in order: the audit reads every change the ones before it made. */
describe('policies as text', () => {
  let t: TestApp;
  let ada: { headers: Record<string, string>; principal: Principal };
  let bob: { headers: Record<string, string>; principal: Principal };
  let cara: { headers: Record<string, string>; principal: Principal };
  let admin: Agent;

  beforeAll(async () => {
    t = await shop();
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    cara = await t.bearer('cara', { groups: ['leads'] });
    admin = await agent(t, ada.headers);
  });

  test('an admin writes and reads them with the text verbs, and the save says who gains the right to rule', async () => {
    const said = await admin.call('vantage_write', { writes: [{ address: 'policies', text: 'workspaces:\n  shop:\n    rulers: [team:leads]\n    needs: 1\n' }] });
    expect(said).toContain('saved policies');
    expect(said).toContain('workspace:shop set; shop: gains cara@example.com; loses bob@example.com');
    expect(await admin.call('vantage_read', { addresses: ['policies'] })).toContain('workspaces:\n  shop:\n    rulers:\n      - team:leads');
    expect(await admin.call('vantage_outline', { address: 'policies' })).toContain('workspaces.shop  rulers ["team:leads"]; needs 1');
    const patched = await admin.call('vantage_patch', { edits: [{ address: 'policies', op: 'set', path: 'workspaces.shop.agents', value: true }] });
    expect(patched).toContain('saved policies');
    expect((await policiesDoc(t.ctx.db, ada.principal.orgId)).workspaces?.['shop']).toEqual({ rulers: ['team:leads'], needs: 1, agents: true });
  });

  test('a dry run answers the same and saves nothing', async () => {
    const before = await policiesDoc(t.ctx.db, ada.principal.orgId);
    const r = await changeLayer(t.ctx, ada.principal, { kind: 'workspace', name: 'shop' }, { rulers: ['person:bob@example.com'] }, 'api', true);
    expect(r.status).toBe('preview');
    expect(r.shift).toEqual(['shop: gains bob@example.com; loses cara@example.com']);
    expect(await policiesDoc(t.ctx.db, ada.principal.orgId)).toEqual(before);
  });

  test('a ruler that names nobody, a scope or space the hub does not have, or a stray field is refused', async () => {
    await expect(changeLayer(t.ctx, ada.principal, { kind: 'workspace', name: 'shop' }, { rulers: ['person:nobody@example.com'] }, 'api')).rejects.toThrow(/is nobody on this hub/);
    await expect(changeLayer(t.ctx, ada.principal, { kind: 'workspace', name: 'shop' }, { rulers: ['team:ghosts'] }, 'api')).rejects.toThrow(/is no team on this hub/);
    await expect(changePolicies(t.ctx, ada.principal, parsePoliciesText('scopes:\n  nowhere: {needs: 2}\n'), 'api')).rejects.toThrow(/no scope nowhere/);
    expect(() => parsePoliciesText('estate: {approvers: [x]}\n')).toThrow(/does not read/);
  });

  test('the steward sets their scope, the space owner their space, and nobody else either; only an admin sets the estate', async () => {
    expect((await changeLayer(t.ctx, bob.principal, { kind: 'scope', name: 'shop' }, { separate: true }, 'api')).status).toBe('saved');
    await expect(changeLayer(t.ctx, cara.principal, { kind: 'scope', name: 'shop' }, { separate: false }, 'api')).rejects.toThrow(/only the steward of shop or an admin/);
    await expect(changeLayer(t.ctx, bob.principal, { kind: 'workspace', name: 'shop' }, { needs: 2 }, 'api')).rejects.toThrow(/only the owner of shop or an admin/);
    await expect(changeLayer(t.ctx, bob.principal, { kind: 'estate' }, { needs: 2 }, 'api')).rejects.toThrow(/only an admin sets the policy at estate/);
  });

  test('a layer under a locked one is never set', async () => {
    await changeLayer(t.ctx, ada.principal, { kind: 'scope', name: 'acme' }, { rulers: ['person:ada@example.com'], locked: true }, 'api');
    await expect(changeLayer(t.ctx, bob.principal, { kind: 'scope', name: 'shop' }, { separate: false }, 'api')).rejects.toThrow(/sits under scope:acme, which is locked/);
    await changeLayer(t.ctx, ada.principal, { kind: 'scope', name: 'acme' }, null, 'api');
    expect(await layerPolicy(t.ctx.db, ada.principal.orgId, 'scope:acme')).toBeUndefined();
  });

  test('a person names their own deputy; an agent names none, and an agent under a delegation changes no policy', async () => {
    const r = await t.json('/api/v1/deputies', { method: 'PUT', headers: bob.headers, body: JSON.stringify({ deputy: 'cara@example.com', until: '2099-01-01' }) });
    expect(r.status).toBe(200);
    expect((await policiesDoc(t.ctx.db, ada.principal.orgId)).deputies).toEqual([{ for: 'bob@example.com', deputy: 'cara@example.com', until: '2099-01-01' }]);
    const next = { ...(await policiesDoc(t.ctx.db, ada.principal.orgId)), deputies: [{ for: 'ada@example.com', deputy: 'cara@example.com', until: '2099-01-01' }] };
    await expect(changePolicies(t.ctx, bob.principal, next, 'api')).rejects.toThrow(/only ada@example.com or an admin names their deputies/);
    const laptop = await createAgent(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const asAgent: Principal = { ...bob.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    await expect(changePolicies(t.ctx, asAgent, { ...(await policiesDoc(t.ctx.db, ada.principal.orgId)), deputies: [] }, 'mcp')).rejects.toThrow(/an agent never names a deputy/);
    // In a session, an agent writes what its person may.
    expect((await changeLayer(t.ctx, asAgent, { kind: 'scope', name: 'shop' }, { separate: false }, 'mcp')).status).toBe('saved');
    await t.ctx.db.query(
      `insert into standing_delegations (id, org_id, number, agent_id, agent_user, granted_by, scope, policy, quiet_days, ends, granted_at, position)
       values ('sd-1', $1, 1, $2, $3, $3, 'shop', '["file"]', 30, current_date + 10, now(), 1)`,
      [bob.principal.orgId, laptop.id, bob.principal.userId],
    );
    await expect(changeLayer(t.ctx, { ...asAgent, background: { kind: 'delegation', ref: '1' } }, { kind: 'scope', name: 'shop' }, { separate: true }, 'mcp')).rejects.toThrow(/under a standing delegation never changes who rules/);
    // The delegation binds its background runs alone; the same agent in a session still writes what its person may (VAN-2020).
    expect((await changeLayer(t.ctx, asAgent, { kind: 'scope', name: 'shop' }, { separate: true }, 'mcp')).status).toBe('saved');
    const deleted = await t.json('/api/v1/deputies/cara@example.com', { method: 'DELETE', headers: bob.headers });
    expect(deleted.status).toBe(200);
    expect((await policiesDoc(t.ctx.db, ada.principal.orgId)).deputies).toBeUndefined();
  });

  test('every change keeps an audit entry with what each layer was before', async () => {
    const rows = await t.ctx.db.query<{ details: { before: Record<string, unknown>; after: Record<string, unknown> } }>("select details from audit where what = 'policy.change' order by at");
    const first = rows[0]!.details;
    expect(first.before).toEqual({ [`workspace:${(await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'shop'"))[0]!.id}`]: null });
    expect(Object.values(first.after)[0]).toEqual({ rulers: ['team:leads'], needs: 1 });
  });
});

describe('the old rulings setting', () => {
  test('moves into a layer per kind, and the estate for estate and default', async () => {
    const t = await bare();
    const org = 'default';
    await t.ctx.db.query(`update orgs set settings = jsonb_set(settings, '{standard}', $2::jsonb) where id = $1`, [org, JSON.stringify({ rulings: { program: { separate: true }, default: { separate: true }, team: { separate: false } } })]);
    const sql = readFileSync(join(import.meta.dir, '../../migrations/0078_ruling_policies.sql'), 'utf8');
    await t.ctx.db.exec(sql.slice(sql.indexOf('insert into ruling_policies')));
    expect(await layerPolicy(t.ctx.db, org, 'kind:program')).toEqual({ separate: true });
    expect(await layerPolicy(t.ctx.db, org, 'estate')).toEqual({ separate: true });
    expect(await layerPolicy(t.ctx.db, org, 'kind:team')).toBeUndefined();
    expect((await t.ctx.db.query<{ s: unknown }>(`select settings #> '{standard,rulings}' as s from orgs where id = $1`, [org]))[0]!.s).toBeNull();
  });
});
