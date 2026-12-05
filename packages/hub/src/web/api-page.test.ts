import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { apiGroups } from './api-page.ts';

describe('api page', () => {
  test('lists every route of the openapi document, grouped, with the raw document one copy away', async () => {
    const t = await testApp();
    const me = await t.bearer('reader');
    const page = await pageModel(t, '/api', me.headers, 'api');
    const v = page.view;
    const doc = await t.json('/api/v1/openapi.json');
    const paths = doc.body['paths'] as Record<string, Record<string, unknown>>;
    const count = Object.values(paths).reduce((n, ms) => n + Object.keys(ms).length, 0);
    expect(v.groups.flatMap((g) => g.ops)).toHaveLength(count);
    expect(v.count).toBe(count);
    expect(v.doc).toBe('http://hub.test/api/v1/openapi.json');
    const put = v.groups.flatMap((g) => g.ops).find((o) => o.id === 'put-workspaces-workspace-documents-doc');
    expect(put?.path).toBe('/workspaces/:workspace/documents/:doc');
    expect(put?.fields.find((f) => f.title === 'Path')?.rows.map(([k]) => k)).toEqual(['workspace', 'doc']);
    expect(v.groups.map((g) => g.tag)).toContain('admin');
    await t.ctx.db.close();
  });

  test('asks for sign in', async () => {
    const t = await testApp();
    expect((await t.app.request('/api')).status).toBe(401);
    await t.ctx.db.close();
  });

  test('groups read in order, everyday work first, and an unknown tag still gets a group', () => {
    const groups = apiGroups([
      { method: 'get', path: '/admin/users', summary: 'Users', tag: 'admin', auth: 'admin' },
      { method: 'post', path: '/b', summary: 'B', tag: 'documents' },
      { method: 'get', path: '/b', summary: 'B', tag: 'documents' },
      { method: 'get', path: '/x', summary: 'X', tag: 'new-thing' },
      { method: 'get', path: '/me', summary: 'Me', tag: 'auth' },
    ]);
    expect(groups.map((g) => g.title)).toEqual(['You', 'Diagrams', 'Admin', 'New thing']);
    expect(groups[1]!.routes.map((r) => r.method)).toEqual(['get', 'post']);
  });
});
