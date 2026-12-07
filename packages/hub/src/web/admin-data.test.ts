import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, testApp, headVersionOf, pageModel } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { adminFootprint, adminWorkspaceDetail } from './admin-data.ts';

describe('the admin footprint', () => {
  test('counts bytes by kind, who reaches each workspace, and where each person is a member', async () => {
    const t = await testApp();
    const admin = await t.bearer('admin', { admin: true });
    const pat = await t.bearer('pat');
    const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Platform' }) })).body as { slug: string };
    const doc = (await t.json(`/api/v1/workspaces/${team.slug}/documents`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ yaml: SAMPLE_YAML, name: 'Edge' }) })).body['document'] as { slug: string };
    await t.json(`/api/v1/workspaces/${team.slug}/documents/${doc.slug}`, { method: 'PUT', headers: admin.headers, body: JSON.stringify({ yaml: `${SAMPLE_YAML}\n# again\n`, expectedVersion: await headVersionOf(t, team.slug, doc.slug) }) });
    await t.json(`/api/v1/workspaces/${team.slug}/grants`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: pat.principal.userId }) });
    await t.json(`/api/v1/workspaces/${team.slug}/grants`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'org', subjectId: 'default' }) });
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [team.slug]))[0]!.id;
    await t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s1', 'default', $1, 'Fleet', 'fleet', 'push', '{}', 'client-1', true)", [wsId]);
    await t.ctx.db.query("insert into observed_entities (source_id, key, data, observed) values ('s1', 'a', '{\"name\":\"web\"}', 'now')");
    await createWorker(t.ctx).drain();

    const fp = await adminFootprint(t.ctx.db, 'default');
    const ws = fp.workspaces.find((w) => w.slug === team.slug)!;
    expect(ws.diagrams).toBe(1);
    // Two of the diagram's, and one each of the Tasks and Work lists the hub gave the space (VAN-3133, VAN-3135).
    expect(ws.versions).toBe(4);
    expect(ws.disk.history).toBeGreaterThan(SAMPLE_YAML.length * 2);
    expect(ws.disk.renders).toBeGreaterThan(0);
    expect(ws.disk.observed).toBe('{"name": "web"}'.length);
    expect(ws.bytes).toBe(ws.disk.renders + ws.disk.history + ws.disk.observed);
    expect(ws.reach).toBe(2);
    expect(ws.connectors).toBe(1);
    expect(ws.waiting).toBe(1);

    const p = fp.people.find((x) => x.id === pat.principal.userId)!;
    expect(p.owns).toBe(1);
    expect(p.memberOf).toBe(1);
    expect(fp.memberships.get(pat.principal.userId)).toMatchObject([{ workspace: { slug: team.slug }, role: 'author', via: 'pat' }]);
    const boss = fp.people.find((x) => x.id === admin.principal.userId)!;
    // What the admin owns: the team space and their own, with its task and work lists.
    expect(boss.bytes).toBe(fp.workspaces.filter((w) => w.ownerId === admin.principal.userId).reduce((s, w) => s + w.bytes, 0));
    expect(boss.bytes).toBeGreaterThan(ws.bytes);
    expect(boss.made).toBe(1);

    const detail = (await adminWorkspaceDetail(t.ctx.db, fp, team.slug))!;
    expect(detail.diagrams).toMatchObject([{ slug: doc.slug, versions: 2, views: 1 }]);
    expect(detail.diagrams[0]!.bytes).toBe(detail.diagrams[0]!.disk.renders + detail.diagrams[0]!.disk.history);
    expect(detail.grants.map((g) => [g.kind, g.role, g.people])).toEqual([['user', 'author', 1], ['user', 'author', 1], ['org', 'viewer', 2]]);
    // The diagram's two saves, and the hub's writes of the space's Tasks and Work lists.
    expect(detail.recent.length).toBe(4);
    await t.ctx.db.close();
  });

  test('the pages draw the map, the access grid with the delete rule, and a person', async () => {
    const t = await testApp();
    const admin = await t.bearer('admin', { admin: true });
    const pat = await t.bearer('pat');
    const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Platform' }) })).body as { slug: string };
    await t.json(`/api/v1/workspaces/${team.slug}/documents`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ yaml: SAMPLE_YAML, name: 'Edge' }) });
    await t.json(`/api/v1/workspaces/${team.slug}/grants`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ role: 'author', subjectKind: 'user', subjectId: pat.principal.userId }) });
    await createWorker(t.ctx).drain();

    const home = (await pageModel(t, '/admin/workspaces', admin.headers, 'admin-workspaces')).view;
    if ('find' in home) throw new Error('a search');
    expect(home.map.tiles.find((x) => x.href === `/admin/w/${team.slug}`)?.tone).toBe('team');
    expect([home.count, home.diagrams]).toEqual([3, 1]);
    const page = (await pageModel(t, `/admin/w/${team.slug}`, admin.headers, 'admin-workspace')).view;
    expect(page.access.rows.find((r) => r.href === `/admin/people/${pat.principal.userId}`)?.can).toContain('own');
    expect(page.access.rule).toBe('An author may delete the diagrams they made.');
    const person = (await pageModel(t, `/admin/people/${pat.principal.userId}`, admin.headers, 'admin-person')).view;
    expect(person.memberships.find((m) => m.slug === team.slug)?.via).toBe('pat');
    expect((await t.app.request('/admin/w/nowhere', { headers: admin.headers })).status).toBe(404);
    await t.ctx.db.close();
  });
});
