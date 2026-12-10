/** The Governance and Access pages, the workspace's Authority, and the `governance` text read what the gate does, and list what is worth a look (VAN-2017). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, spaceSettings, testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { Principal } from '../auth/principal.ts';
import { changeLayer } from '../decisions/policy-text.ts';
import { governance } from './model.ts';
import { access, reachOf } from './access.ts';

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
  games: acme
`;

describe('governance', () => {
  let t: TestApp;
  let ada: { headers: Record<string, string>; principal: Principal };
  let bob: { headers: Record<string, string>; principal: Principal };
  let cara: { headers: Record<string, string>; principal: Principal };
  let admin: Agent;

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    cara = await t.bearer('cara', { groups: ['leads'] });
    admin = await agent(t, ada.headers);
    for (const [name, prefix] of [['Shop', 'SHOP'], ['Games', 'GAME']] as const) {
      await admin.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name } });
      await admin.call('vantage_tool', { tool: 'vantage_registries', arguments: { action: 'create', workspace: name.toLowerCase(), prefix, name: `${name} decisions` } });
    }
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }] });
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) select 'g1', org_id, id, 'author', 'user', $1 from workspaces where slug = 'shop'", [bob.principal.userId]);
    await changeLayer(t.ctx, ada.principal, { kind: 'workspace', name: 'games' }, { rulers: ['person:ada@example.com'], agents: true }, 'api');
    await changeLayer(t.ctx, ada.principal, { kind: 'scope', name: 'shop' }, { rulers: ['team:leads'], needs: 2 }, 'api');
    await t.ctx.db.query("update users set disabled_at = now() where id = $1", [cara.principal.userId]);
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('each workspace that keeps records shows who rules it now, and the findings say what is wrong', async () => {
    const g = await governance(t.ctx.db, ada.principal.orgId);
    const shop = g.workspaces.find((w) => w.slug === 'shop')!;
    const games = g.workspaces.find((w) => w.slug === 'games')!;
    // Cara, the team's only member, is disabled: the team rules nothing.
    expect(shop.rulers).toEqual([]);
    expect(shop.records.needs).toBe(2);
    expect(shop.records.from.rulers).toBe('scope:shop');
    expect(games.rulers).toEqual(['ada@example.com']);
    expect(games.records.agents).toBe(true);
    const kinds = g.findings.map((f) => `${f.severity} ${f.kind}`);
    expect(kinds).toContain('high no-rulers');
    expect(kinds).toContain('medium empty-team');
    expect(kinds).toContain('low agents-rule');
    expect(kinds).toContain('low self-rule');
    expect(kinds.indexOf('high no-rulers')).toBeLessThan(kinds.indexOf('low agents-rule'));
    expect(g.changes.map((c) => c.changes[0])).toContain('workspace:games set');
  });

  test('a proposal that waits too long is a finding', async () => {
    await t.ctx.db.query("update users set disabled_at = null where id = $1", [cara.principal.userId]);
    const said = await admin.call('vantage_write', { writes: [{ address: 'GAME', text: '---\ntitle: Pipes join where the stroke joins\nstatus: proposed\ncategory: 5\ndecided: 2026-11-30\n---\n\n## Context\n\nWhy.\n\n## Decision\n\nWhat.\n\n## Consequences\n\nThen.\n' }] });
    const ref = /([A-Z]+-\d{4})/.exec(said)![1]!;
    await t.ctx.db.query("update decision_revisions set created_at = now() - interval '40 days'");
    const g = await governance(t.ctx.db, ada.principal.orgId);
    expect(g.waiting.find((w) => w.ref === ref)?.days).toBeGreaterThanOrEqual(40);
    expect(g.findings.find((f) => f.kind === 'waiting-long')?.title).toContain(ref);
  });

  test('one person\'s reach: what they open, where they rule, and what they hold', async () => {
    const a = await access(t.ctx.db, ada.principal.orgId);
    expect(a.teams.find((x) => x.group === 'leads')?.members).toEqual(['cara@example.com']);
    expect(a.grants.some((g) => g.workspace === 'shop' && g.who === 'bob@example.com' && g.role === 'author')).toBe(true);
    const r = (await reachOf(t.ctx.db, ada.principal.orgId, a, cara.principal.userId))!;
    expect(r.rules.map((x) => x.workspace.slug)).toEqual(['shop']);
    const b = (await reachOf(t.ctx.db, ada.principal.orgId, a, bob.principal.userId))!;
    expect(b.workspaces.map((w) => w.slug)).toContain('shop');
    expect(b.rules).toEqual([]);
  });

  test('the admin pages are for admins, show the same, and the workspace Settings tab shows its own authority to its owner', async () => {
    // A steward opens the room, never its Approvals or Access tab.
    const asSteward = (await pageModel(t, '/admin/organization?tab=approvals', bob.headers, 'admin-organization')).view;
    expect([asSteward.org.tab, asSteward.approvals, asSteward.org.tabs.map((x) => x.id)]).toEqual(['scope', undefined, ['scope', 'rules', 'move']]);
    expect((await t.app.request('/admin/access', { headers: bob.headers, redirect: 'manual' })).status).toBe(403);
    const gov = (await pageModel(t, '/admin/organization?tab=approvals', ada.headers, 'admin-organization')).view.approvals!;
    expect(gov.workspaces.map((w) => w.slug)).toContain('games');
    expect(gov.layers.map((l) => l.api)).toContain('scope:shop');
    const acc = (await pageModel(t, `/admin/organization?tab=access&person=${encodeURIComponent(bob.principal.userId)}`, ada.headers, 'admin-organization')).view.access!;
    expect(acc.reach).toMatchObject({ id: bob.principal.userId, name: 'bob', viewAs: true });
    const settings = (await spaceSettings(t, 'games', ada.headers)).authority!;
    expect(settings).toMatchObject({ layer: 'workspace:games', canEdit: true });
    expect(settings.fields.map((f) => f.from)).toContain('set by this workspace');
    // A reader who may not change it sees who rules and no form.
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) select 'g2', org_id, id, 'viewer', 'user', $1 from workspaces where slug = 'games'", [bob.principal.userId]);
    const asBob = (await spaceSettings(t, 'games', bob.headers)).authority!;
    expect(asBob.canEdit).toBe(false);
    expect(asBob.rulers.length).toBeGreaterThan(0);
  });

  test('a page form previews, then saves, through the same service', async () => {
    const send = (body: unknown) => t.json('/api/v1/policies/form', { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
    const preview = await send({ layer: 'workspace:games', rulers: 'person:bob@example.com', needs: null, separate: '', agents: 'no', escalate_days: null, lines_rulers: '', lines_needs: null, dryRun: true });
    expect(preview.body['status']).toBe('preview');
    expect(String(preview.body['message'])).toContain('games: gains bob@example.com; loses ada@example.com');
    const saved = await send({ layer: 'workspace:games', rulers: 'person:bob@example.com', agents: 'no' });
    expect(saved.body['status']).toBe('saved');
    expect((await t.json('/api/v1/policies', { headers: ada.headers })).body['policies']).toMatchObject({ workspaces: { games: { rulers: ['person:bob@example.com'], agents: false } } });
  });

  test('agents read governance as text, admins only', async () => {
    expect(await admin.call('vantage_outline', { address: 'governance' })).toContain('## Findings');
    expect(await admin.call('vantage_read', { addresses: ['governance#Workspaces'] })).toContain('- games (GAME): ruled by bob@example.com');
    const bobAgent = await agent(t, bob.headers);
    await expect(bobAgent.call('vantage_read', { addresses: ['governance'] })).rejects.toThrow('governance is for admins');
  });
});
