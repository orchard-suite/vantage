import { describe, expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { testApp } from '../testing.ts';

describe('connector files', () => {
  test('whether a file is held is one lookup of its key, never a list of the store', async () => {
    const t = await testApp();
    const author = await t.bearer('author');
    const client = await t.connector('files-app');
    const ws = ((await t.json('/api/v1/workspaces', { headers: author.headers })).body['workspaces'] as { slug: string }[])[0]!;
    const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: author.headers, body: JSON.stringify({ name: 'Tracker', slug: 'tracker', connector: 'push', clientId: 'files-app' }) });
    expect(created.status).toBe(201);
    const route = (sha: string): string => `/api/v1/connector/${created.body['id'] as string}/files/${sha}`;
    const bytes = new TextEncoder().encode('an attachment');
    const sha = createHash('sha256').update(bytes).digest('hex');

    const lists = spyOn(t.ctx.blob, 'list');
    try {
      expect((await t.app.request(route(sha), { headers: client })).status).toBe(404);
      expect((await t.app.request(route(sha), { method: 'PUT', headers: client, body: bytes })).status).toBe(204);
      expect((await t.app.request(route(sha), { headers: client })).status).toBe(204);
      expect((await t.app.request(route('0'.repeat(64)), { headers: client })).status).toBe(404);
      expect(lists).not.toHaveBeenCalled();
    } finally {
      lists.mockRestore();
    }
  });
});
