import { describe, expect, test } from 'bun:test';
import { world, SAMPLE_YAML } from '../testing.ts';

/** An author's personal space with the sample saved once, a viewer granted on it, and a stranger. */
const saved = world(async (t) => {
  const author = await t.bearer('author');
  const viewer = await t.bearer('viewer');
  const ws = ((await t.json('/api/v1/workspaces', { headers: author.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: author.headers, body: JSON.stringify({ yaml: SAMPLE_YAML, message: 'first' }) });
  expect(created.status).toBe(201);
  await t.json(`/api/v1/workspaces/${ws.slug}/grants`, { method: 'POST', headers: author.headers, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: viewer.principal.userId }) });
  return { author: author.headers, authorId: author.principal.userId, viewer: viewer.headers, stranger: (await t.bearer('stranger')).headers, slug: ws.slug, v1: (created.body['version'] as { id: string }).id };
});

describe('documents api', () => {
  test('a save over a version someone else moved is refused with the diff; versions, search, export, and import keep every word', async () => {
    const t = await saved();
    const { author: me, slug, v1 } = t.made;
    const doc = `/api/v1/workspaces/${slug}/documents/sample`;
    const second = await t.json(doc, { method: 'PUT', headers: me, body: JSON.stringify({ yaml: SAMPLE_YAML.replace('title: Sample', 'title: Second'), expectedVersion: v1, message: 'rename' }) });
    expect(second.body['status']).toBe('saved');
    const conflict = await t.json(doc, { method: 'PUT', headers: me, body: JSON.stringify({ yaml: SAMPLE_YAML.replace('title: Sample', 'title: Third'), expectedVersion: v1 }) });
    expect(conflict.status).toBe(409);
    expect(String(conflict.body['diff'])).toContain('+title: Second');
    expect(((await t.json(`${doc}/versions`, { headers: me })).body['versions'] as unknown[]).length).toBe(2);
    expect(await (await t.app.request(`${doc}/versions/${v1}?format=yaml`, { headers: me })).text()).toBe(SAMPLE_YAML);
    expect(await (await t.app.request(`${doc}/diff`, { headers: me })).text()).toContain('-title: Sample');

    // Search finds the author's words, and nothing for someone who may not read them.
    expect(((await t.json('/api/v1/search?q=orders', { headers: me })).body['hits'] as { documentSlug: string }[]).map((h) => h.documentSlug)).toEqual(['sample']);
    expect(((await t.json('/api/v1/search?q=orders', { headers: t.made.stranger })).body['hits'] as unknown[]).length).toBe(0);

    const zip = await t.app.request(`/api/v1/workspaces/${slug}/export`, { headers: me });
    expect(zip.headers.get('content-type')).toBe('application/zip');
    const bytes = new Uint8Array(await zip.arrayBuffer());
    expect((await t.json('/api/v1/workspaces', { method: 'POST', headers: me, body: JSON.stringify({ name: 'Platform' }) })).status).toBe(201);
    const imported = await t.json('/api/v1/workspaces/platform/import', { method: 'POST', headers: { ...me, 'content-type': 'application/zip' }, body: bytes });
    // The task and work lists ship with the hub and have no document, so an export carries none.
    expect((imported.body['results'] as { file: string; status: string; document?: string }[]).map((r) => `${r.document ?? r.file}:${r.status}`)).toEqual(['sample:saved']);
    const single = await t.json('/api/v1/workspaces/platform/import?name=Second', { method: 'POST', headers: { ...me, 'content-type': 'application/yaml' }, body: SAMPLE_YAML });
    expect((single.body['results'] as { document: string }[])[0]!.document).toBe('second');
    expect(((await t.json('/api/v1/workspaces/platform/documents', { headers: me })).body['documents'] as unknown[]).length).toBe(2);
  });

  test('comments: a viewer comments and takes back only words of their own, and each act is audited', async () => {
    const t = await saved();
    const { author, viewer, slug } = t.made;
    const base = `/api/v1/workspaces/${slug}/documents/sample/comments`;
    const c1 = await t.json(base, { method: 'POST', headers: viewer, body: JSON.stringify({ text: 'Move the database down', view: 'context', targets: ['orders-db'] }) });
    expect(c1.status).toBe(201);
    const id = c1.body['id'] as string;
    expect((await t.json(base, { method: 'POST', headers: viewer, body: JSON.stringify({ text: 'Which view?', targets: ['orders-db'] }) })).status).toBe(400);
    expect((await t.json(`${base}/${id}/resolve`, { method: 'POST', headers: author, body: JSON.stringify({ resolved: true }) })).body['resolvedBy']).toBe(t.made.authorId);
    expect(((await t.json(`${base}?open=true`, { headers: author })).body['comments'] as unknown[]).length).toBe(0);
    const theirs = (await t.json(base, { method: 'POST', headers: author, body: JSON.stringify({ text: 'It moved.', view: 'context' }) })).body['id'] as string;
    expect((await t.json(`${base}/${theirs}`, { method: 'DELETE', headers: viewer })).status).toBe(403);
    expect((await t.json(`${base}/${id}`, { method: 'DELETE', headers: viewer })).status).toBe(204);
    const audit = await t.ctx.db.query<{ what: string }>("select what from audit where what like 'comment.%' order by at");
    expect(audit.map((a) => a.what)).toEqual(['comment.create', 'comment.resolve', 'comment.create', 'comment.delete']);
  });
});
