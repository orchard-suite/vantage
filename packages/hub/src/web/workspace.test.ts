import { describe, expect, test } from 'bun:test';
import { pageModel, spaceSettings, testApp, SAMPLE_YAML } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { DEFAULT_ORG } from '../auth/authenticate.ts';

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await createWorker(t.ctx).drain();
  return { t, me, ws };
}

describe('workspace page', () => {
  test('lists its documents under the frame, with the workspace marked in the sidebar', async () => {
    const { t, me, ws } = await seeded();
    const m = await pageModel(t, `/w/${ws.slug}`, me.headers, 'room');
    expect([m.place, m.node]).toEqual([{ kind: 'workspace', slug: ws.slug }, 'room']);
    expect(m.view.docs.map((d) => d.slug)).toEqual(['sample']);
    // An author's own space says nothing of access; a reader's would say they can only view.
    expect(m.view.head.pills.map((p) => p.word)).not.toContain('You can view');
    expect((await t.app.request(`/w/${ws.slug}`)).status).toBe(401);
    expect((await t.app.request('/w/nope', { headers: me.headers })).status).toBe(404);
  });

  test("a space's settings hold its connectors, publications, members, and activity", async () => {
    const { t, me, ws } = await seeded();
    const settings = () => spaceSettings(t, ws.slug, me.headers);
    expect((await settings()).connectors?.cards).toEqual([]);
    await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Azure', connector: 'push', clientId: 'app-azure' }) });
    const src = (await settings()).connectors?.cards ?? [];
    expect(src.map((c) => c.clientId)).toEqual(['app-azure']);
    expect(src[0]?.run).toBeUndefined();

    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    const docId = (await t.ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1', [wsId]))[0]!.id;
    await t.ctx.db.query(`insert into publications (id, org_id, workspace_id, document_id, name, formats, target, config, trigger) values ('p1', $1, $2, $3, 'Wiki page', '["png","pdf"]', 'fs', '{"path":"/tmp/x"}', '{"kind":"on-save"}')`, [DEFAULT_ORG, wsId, docId]);
    const pubs = (await settings()).publications?.lines ?? [];
    expect(pubs).toEqual([expect.objectContaining({ name: 'Wiki page', what: 'Sample as PNG, PDF', to: 'fs, on every new version', run: { url: `/api/v1/workspaces/${ws.slug}/publications/p1/run`, label: 'Run' } })]);
    const run = await t.app.request(`/api/v1/workspaces/${ws.slug}/publications/p1/run`, { method: 'POST', headers: me.headers });
    expect(run.status).toBe(202);

    const all = await settings();
    expect(all.members?.rows.map((r) => r.role)).toContain('author');
    expect(all.activity).toContainEqual(expect.objectContaining({ verb: 'saved a new version of', subject: 'Sample' }));
    expect(all.activity.map((a) => a.verb)).toContain('asked to publish');
  });

  test('a viewer reads the settings with no members and no run buttons', async () => {
    const { t, ws } = await seeded();
    const viewer = await t.bearer('viewer');
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g1', $1, $2, 'viewer', 'user', $3)", [DEFAULT_ORG, wsId, viewer.principal.userId]);
    expect((await t.app.request(`/w/${ws.slug}?tab=members`, { headers: viewer.headers, redirect: 'manual' })).headers.get('location')).toBe(`/settings/spaces/${ws.slug}#sp-members`);
    const seen = await spaceSettings(t, ws.slug, viewer.headers);
    expect(seen.members).toBeUndefined();
    expect([...(seen.connectors?.cards ?? []), ...(seen.publications?.lines ?? [])].filter((x) => x.run)).toEqual([]);
  });
});
