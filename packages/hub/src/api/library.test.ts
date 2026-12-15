import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { pageModel, SAMPLE_YAML, spaceSettings, world } from '../testing.ts';
import { narrowed } from '../web/library-model.ts';

/** Ada's Platform space with the sample, and someone with no grant on it. */
const platform = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const other = (await t.bearer('grace')).headers;
  await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Platform', slug: 'platform' }) });
  const doc = await t.json('/api/v1/workspaces/platform/documents', { method: 'POST', headers: ada, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  return { owner: { headers: ada }, other: { headers: other }, docId: (doc.body['document'] as { id: string }).id };
});

async function hub() {
  const t = await platform();
  return { t, ...t.made };
}

describe('library', () => {
  test('a star is the reader\'s own and shows in the Library', async () => {
    const { t, owner, other, docId } = await hub();
    expect((await t.app.request(`/api/v1/documents/${docId}/star`, { method: 'PUT', headers: owner.headers })).status).toBe(204);
    const starred = narrowed((await pageModel(t, '/library?show=starred', owner.headers, 'library')).view);
    expect(starred.map((d) => [d.name, d.starred])).toEqual([['Sample', true]]);
    expect((await t.app.request(`/api/v1/documents/${docId}/star`, { method: 'PUT', headers: other.headers })).status).toBe(403);
    expect((await t.app.request(`/api/v1/documents/${docId}/star`, { method: 'DELETE', headers: owner.headers })).status).toBe(204);
    expect(narrowed((await pageModel(t, '/library?show=starred', owner.headers, 'library')).view)).toEqual([]);
  });

  test('folders hold diagrams, refuse a second name, and leave them behind when removed', async () => {
    const { t, owner, docId } = await hub();
    const made = await t.json('/api/v1/workspaces/platform/folders', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Networks' }) });
    expect(made.status).toBe(201);
    const id = made.body['id'] as string;
    expect((await t.json('/api/v1/workspaces/platform/folders', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'networks' }) })).status).toBe(409);
    expect((await t.json(`/api/v1/documents/${docId}/folder`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ folderId: id }) })).status).toBe(200);
    const list = await t.json('/api/v1/workspaces/platform/folders', { headers: owner.headers });
    expect(list.body['folders']).toMatchObject([{ id, name: 'Networks', documents: 1 }]);
    expect((await t.app.request(`/api/v1/workspaces/platform/folders/${id}`, { method: 'DELETE', headers: owner.headers })).status).toBe(204);
    const docs = await t.ctx.db.query<{ folder_id: string | null }>('select folder_id from documents where id = $1', [docId]);
    expect(docs[0]!.folder_id).toBeNull();
  });

  test('an invite grants at once for a known address and waits for an unknown one; only a member may invite', async () => {
    const { t, owner, other, docId } = await hub();
    const known = await t.json('/api/v1/workspaces/platform/invites', { method: 'POST', headers: owner.headers, body: JSON.stringify({ email: 'GRACE@example.com', role: 'viewer' }) });
    expect(known.body['status']).toBe('granted');
    expect((await t.app.request(`/api/v1/documents/${docId}/star`, { method: 'PUT', headers: other.headers })).status).toBe(204);
    const later = await t.json('/api/v1/workspaces/platform/invites', { method: 'POST', headers: owner.headers, body: JSON.stringify({ email: 'builder@example.com', role: 'author' }) });
    expect(later.status).toBe(201);
    expect(JSON.stringify((await spaceSettings(t, 'platform', owner.headers)).members?.rows)).toContain('builder@example.com');
    const invited = await t.bearer('builder');
    const spaces = (await t.json('/api/v1/workspaces', { headers: invited.headers })).body['workspaces'] as { slug: string; role: string }[];
    expect(spaces.find((w) => w.slug === 'platform')?.role).toBe('author');
    expect((await t.json('/api/v1/workspaces/platform/invites', { headers: owner.headers })).body['invites']).toEqual([]);
    expect((await t.json('/api/v1/workspaces/platform/invites', { method: 'POST', headers: other.headers, body: JSON.stringify({ email: 'x@example.com', role: 'viewer' }) })).status).toBe(403);
  });

  test('an import can be laid out fresh, with guessed types the reader overrides', async () => {
    const { t, owner } = await hub();
    const bytes = readFileSync(new URL('../../../import/fixtures/flat.drawio', import.meta.url));
    const send = (q: string) => t.app.request(`/api/v1/workspaces/platform/drawings?filename=flat.drawio${q}`, { method: 'POST', headers: { ...owner.headers, 'content-type': 'application/octet-stream' }, body: bytes });
    const preview = (await (await send('&preview=true')).json()) as { report: { typed: { id: string; name: string; type: string }[] } };
    const db = preview.report.typed.find((g) => g.name === 'Orders DB')!;
    expect(db.type).toBe('database');
    const saved = await send(`&layout=auto&types=${encodeURIComponent(JSON.stringify({ [db.id]: 'storage' }))}`);
    expect(saved.status).toBe(201);
    const slug = ((await saved.json()) as { document: { slug: string } }).document.slug;
    const versions = (await t.json(`/api/v1/workspaces/platform/documents/${slug}/versions`, { headers: owner.headers })).body['versions'] as { id: string }[];
    const yaml = await (await t.app.request(`/api/v1/workspaces/platform/documents/${slug}/versions/${versions[0]!.id}?format=yaml`, { headers: owner.headers })).text();
    expect(yaml).toContain('type: storage');
    expect(yaml).not.toContain('pins:');
  });
});
