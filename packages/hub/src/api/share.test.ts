/** Export, share, and import: only a reader exports, only a writer makes guest links, and a preview saves nothing. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { world, SAMPLE_YAML } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';

const FIXTURES = join(import.meta.dir, '..', '..', '..', 'import', 'fixtures');

/** Ada's sample diagram, drawn, in her own space, which Grace reads. */
const shop = world(async (t) => {
  const ada = (await t.bearer('ada')).headers;
  const grace = await t.bearer('grace');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const created = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada, body: JSON.stringify({ yaml: SAMPLE_YAML }) });
  await t.json(`/api/v1/workspaces/${ws}/grants`, { method: 'POST', headers: ada, body: JSON.stringify({ role: 'viewer', subjectKind: 'user', subjectId: grace.principal.userId }) });
  await createWorker(t.ctx).drain();
  return { ada, grace: grace.headers, ws, id: (created.body['document'] as { id: string }).id };
});

describe('export, share, and import', () => {
  test('exports a picture to a reader only, and refuses a format it does not make', async () => {
    const t = await shop();
    const { ada, id } = t.made;
    const png = await t.app.request(`/api/v1/documents/${id}/export?format=png&views=context`, { headers: ada });
    expect([png.status, png.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await t.app.request(`/api/v1/documents/${id}/export?format=gif`, { headers: ada })).status).toBe(400);
    expect((await t.app.request(`/api/v1/documents/${id}/export?format=png`)).status).toBe(401);
  });

  test('a page of words exports as a PDF of that page alone, though the document holds no picture', async () => {
    const asked: string[] = [];
    const t = await shop({
      env: { SLIDE_RENDERER_URL: 'http://renderer.test' },
      fetch: (async (_url: unknown, init?: RequestInit) => {
        asked.push((JSON.parse(String(init?.body)) as { html: string }).html);
        return new Response('%PDF-1.7');
      }) as typeof fetch,
    });
    const { ada, ws } = t.made;
    const yaml = 'title: Shop briefs\nviews:\n  - { id: brief, kind: doc, title: Brief, file: pages/brief.md }\n  - { id: notes, kind: doc, title: Notes, file: pages/notes.md }\n';
    const made = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada, body: JSON.stringify({ yaml, pages: { 'pages/brief.md': '# Brief\n\nThe till stopped.\n', 'pages/notes.md': '# Notes\n\nOnly for us.\n' } }) });
    const id = (made.body['document'] as { id: string }).id;
    const one = await t.app.request(`/api/v1/documents/${id}/export?format=pdf&views=brief`, { headers: ada });
    expect([one.status, one.headers.get('content-type')]).toEqual([200, 'application/pdf']);
    expect(asked[0]).toContain('The till stopped.');
    expect(asked[0]).not.toContain('Only for us.');
    expect((await t.app.request(`/api/v1/documents/${id}/export?format=pdf`, { headers: ada })).status).toBe(200);
    expect(asked[1]).toContain('Only for us.');
  });

  test('a writer makes and removes guest links by document id; a reader sees none and makes none', async () => {
    const t = await shop();
    const { ada, grace, id } = t.made;
    const links = async (headers: Record<string, string>) => (await t.json(`/api/v1/documents/${id}/share`, { headers })).body;
    expect((await links(ada))['canShare']).toBe(true);
    const link = await t.json(`/api/v1/documents/${id}/guest-links`, { method: 'POST', headers: ada, body: JSON.stringify({ expiresInHours: 24, passcode: 'harbor', view: 'context' }) });
    expect(link.status).toBe(201);
    expect(((await links(ada))['guestLinks'] as unknown[]).length).toBe(1);
    expect([(await links(grace))['canShare'], (await links(grace))['guestLinks']]).toEqual([false, []]);
    expect((await t.app.request(`/api/v1/documents/${id}/guest-links`, { method: 'POST', headers: { ...grace, 'content-type': 'application/json' }, body: '{}' })).status).toBe(403);
    expect((await t.app.request(`/api/v1/documents/${id}/guest-links/${String(link.body['id'])}`, { method: 'DELETE', headers: ada })).status).toBe(204);
    expect(((await links(ada))['guestLinks'] as unknown[]).length).toBe(0);
  });

  test('a drawing previews without saving, imports as a document, and a file that is not one is refused', async () => {
    const t = await shop();
    const { ada, ws } = t.made;
    const bytes = readFileSync(join(FIXTURES, 'containers.drawio'));
    const docs = async () => (await t.ctx.db.query('select id from documents')).length;
    const before = await docs();
    const send = (query: string, body: BodyInit) => t.json(`/api/v1/workspaces/${ws}/drawings?${query}`, { method: 'POST', headers: { ...ada, 'content-type': 'application/octet-stream' }, body });
    const preview = await send('filename=containers.drawio&preview=true', bytes);
    expect([preview.status, (preview.body['report'] as { format: string }).format]).toEqual([200, 'drawio']);
    expect(await docs()).toBe(before);
    expect((await send('filename=containers.drawio', bytes)).status).toBe(201);
    expect(await docs()).toBe(before + 1);
    expect((await send('filename=nope.drawio', 'not a drawing')).status).toBe(400);
  });
});
