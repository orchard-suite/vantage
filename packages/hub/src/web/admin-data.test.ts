import { describe, expect, test } from 'bun:test';
import { bare, headVersionOf, SAMPLE_YAML } from '../testing.ts';
import { adminFootprint, adminWorkspaceDetail } from './admin-data.ts';

describe('the admin footprint', () => {
  test('counts bytes by kind, who reaches each space, and where each person is a member', async () => {
    const t = await bare();
    const admin = await t.bearer('admin', { admin: true });
    const grace = await t.bearer('grace');
    const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Platform' }) })).body as { slug: string };
    const doc = (await t.json(`/api/v1/workspaces/${team.slug}/documents`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ yaml: SAMPLE_YAML, name: 'Edge' }) })).body['document'] as { slug: string };
    await t.json(`/api/v1/workspaces/${team.slug}/documents/${doc.slug}`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ yaml: `${SAMPLE_YAML}\n# again\n`, expectedVersion: await headVersionOf(t, team.slug, doc.slug) }) });
    await t.json(`/api/v1/workspaces/${team.slug}/grants`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: grace.principal.userId }) });
    await t.json(`/api/v1/workspaces/${team.slug}/grants`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'org', subjectId: 'default' }) });
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [team.slug]))[0]!.id;
    await t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s1', 'default', $1, 'Fleet', 'fleet', 'push', '{}', 'client-1', true)", [wsId]);
    await t.ctx.db.query("insert into observed_entities (source_id, key, data, observed) values ('s1', 'a', '{\"name\":\"web\"}', 'now')");

    const fp = await adminFootprint(t.ctx.db, 'default');
    const ws = fp.workspaces.find((w) => w.slug === team.slug)!;
    expect(ws.diagrams).toBe(1);
    // Two of the diagram's: the Tasks and Work lists ship with the hub and have no document (VAN-3144).
    expect(ws.versions).toBe(2);
    expect(ws.disk.history).toBeGreaterThan(SAMPLE_YAML.length * 2);
    expect(ws.disk.observed).toBe('{"name": "web"}'.length);
    expect(ws.bytes).toBe(ws.disk.renders + ws.disk.history + ws.disk.observed);
    expect(ws.reach).toBe(2);
    expect(ws.connectors).toBe(1);
    expect(ws.waiting).toBe(1);

    const p = fp.people.find((x) => x.id === grace.principal.userId)!;
    expect(p.owns).toBe(1);
    expect(p.memberOf).toBe(1);
    expect(fp.memberships.get(grace.principal.userId)).toMatchObject([{ workspace: { slug: team.slug }, role: 'author', via: 'grace' }]);
    const boss = fp.people.find((x) => x.id === admin.principal.userId)!;
    // What the admin owns: the team space and their own, which holds no document.
    expect(boss.bytes).toBe(fp.workspaces.filter((w) => w.ownerId === admin.principal.userId).reduce((s, w) => s + w.bytes, 0));
    expect(boss.bytes).toBe(ws.bytes);
    expect(boss.made).toBe(1);

    const detail = (await adminWorkspaceDetail(t.ctx.db, fp, team.slug))!;
    expect(detail.diagrams).toMatchObject([{ slug: doc.slug, versions: 2 }]);
    expect(detail.diagrams[0]!.bytes).toBe(detail.diagrams[0]!.disk.renders + detail.diagrams[0]!.disk.history);
    expect(detail.grants.map((g) => [g.kind, g.role, g.people])).toEqual([['user', 'author', 1], ['user', 'author', 1], ['org', 'viewer', 2]]);
    // The diagram's two saves.
    expect(detail.recent.length).toBe(2);
  });
});
