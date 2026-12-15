import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { starters } from './starters.ts';

describe('new diagram', () => {
  test('preview reports problems without storing anything', async () => {
    const t = await bare();
    const me = await t.bearer('ada');
    const ok = await t.json('/api/v1/preview', { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: starters()[0]!.yaml }) });
    expect([ok.status, ok.body['views']]).toEqual([200, [{ id: 'context', title: 'Context' }]]);
    const bad = await t.json('/api/v1/preview', { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: 'nodes: [' }) });
    expect(bad.body['svg']).toBeNull();
    expect((bad.body['diagnostics'] as unknown[]).length).toBeGreaterThan(0);
    expect((await t.json('/api/v1/workspaces/ada/documents', { headers: me.headers })).body['documents']).toEqual([]);
  });
});
