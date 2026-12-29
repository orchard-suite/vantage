/** An admin's library holds only their own and shared spaces, the console still reaches the rest, and a diagram moves only where its mover may write. */
import { describe, expect, test } from 'bun:test';
import { pageModel, SAMPLE_YAML, world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';

type Ws = { slug: string };

/** An admin, and Grace with a private diagram in her own space. */
const shop = world(async (t) => {
  const admin = await t.bearer('admin', { admin: true });
  const grace = (await t.bearer('grace')).headers;
  const ws = ((await t.json('/api/v1/workspaces', { headers: grace })).body['workspaces'] as Ws[])[0]!.slug;
  await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: grace, body: JSON.stringify({ yaml: SAMPLE_YAML, name: 'Private harbor map' }) });
  await createWorker(t.ctx).drain();
  const doc = ((await t.json(`/api/v1/workspaces/${ws}/documents`, { headers: grace })).body['documents'] as { id: string; slug: string }[])[0]!;
  return { admin: admin.headers, adminId: admin.principal.userId, grace, ws, doc: { id: doc.id, slug: doc.slug } };
});

describe('an admin library holds only their own and shared spaces', () => {
  test('lists and search leave out spaces nobody shared, ?all is an admin\'s alone, and the console and a direct open still reach them', async () => {
    const t = await shop();
    const { admin, adminId, grace, ws } = t.made;
    const slugs = async (path: string, headers: Record<string, string>) => ((await t.json(path, { headers })).body['workspaces'] as Ws[]).map((w) => w.slug);
    expect(await slugs('/api/v1/workspaces', admin)).not.toContain(ws);
    expect(await slugs('/api/v1/workspaces?all=true', admin)).toContain(ws);
    expect(await slugs('/api/v1/workspaces?all=true', grace)).toEqual([ws]);
    const hits = async (headers: Record<string, string>) => ((await t.json('/api/v1/search?q=Shoppers', { headers })).body['hits'] as unknown[]).length;
    expect([await hits(admin), await hits(grace)]).toEqual([0, 1]);
    const visit = await pageModel(t, `/w/${ws}?tab=overview`, admin, 'room');
    expect([visit.place, visit.view.head.visiting]).toEqual([{ kind: 'admin' }, true]);
    expect((await pageModel(t, `/admin/w/${ws}`, admin, 'admin-workspace')).view.live).toBe(true);
    // Sharing brings it into the admin's library.
    await t.json(`/api/v1/workspaces/${ws}/grants`, { method: 'POST', headers: grace, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: adminId }) });
    expect(await slugs('/api/v1/workspaces', admin)).toContain(ws);
  });
});

describe('moving a diagram between spaces', () => {
  test('carries its publications and history; needs author where it goes; a clash is 409', async () => {
    const t = await shop();
    const { admin, grace, ws, doc } = t.made;
    const team = (await t.json('/api/v1/workspaces', { method: 'POST', headers: admin, body: JSON.stringify({ name: 'Platform' }) })).body as Ws;
    await t.json(`/api/v1/workspaces/${ws}/publications`, { method: 'POST', headers: grace, body: JSON.stringify({ name: 'Wiki', document: doc.slug, formats: ['png'], target: 'webhook', config: { url: 'https://wiki.example.test/in' } }) });
    const move = (headers: Record<string, string>, id: string, body: unknown) => t.json(`/api/v1/documents/${id}/move`, { method: 'POST', headers, body: JSON.stringify(body) });
    expect((await move(grace, doc.id, { workspace: team.slug })).status).toBe(403);
    expect((await move(admin, doc.id, { workspace: team.slug })).status).toBe(200);
    expect(((await t.json(`/api/v1/workspaces/${ws}/documents`, { headers: grace })).body['documents'] as unknown[])).toEqual([]);
    expect(((await t.json(`/api/v1/workspaces/${team.slug}/documents/${doc.slug}/versions`, { headers: admin })).body['versions'] as unknown[]).length).toBe(1);
    expect(((await t.json(`/api/v1/workspaces/${team.slug}/publications`, { headers: admin })).body['publications'] as { name: string }[]).map((p) => p.name)).toEqual(['Wiki']);
    // A new diagram here takes another slug, and cannot land on the moved one (VAN-3045).
    await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: grace, body: JSON.stringify({ yaml: SAMPLE_YAML, name: 'Private harbor map' }) });
    const again = ((await t.json(`/api/v1/workspaces/${ws}/documents`, { headers: grace })).body['documents'] as { id: string; slug: string }[])[0]!;
    expect(again.slug).not.toBe(doc.slug);
    expect((await move(admin, again.id, { workspace: team.slug, slug: doc.slug })).status).toBe(409);
  });
});
