/** The Connectors and drift room: Stop on a connector, by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { bare, pageModel } from '../testing.ts';

describe('the Connectors and drift room', () => {
  test('Stop takes Read now and Stop away, and only an admin opens the room', async () => {
    const t = await bare();
    const ada = (await t.bearer('ada', { admin: true })).headers;
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Harbor' }) })).body as { id: string };
    await t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, every_minutes, enabled, approval) values ('cloud', 'default', $1, 'Cloud', 'cloud', 'azure', '{}', 'client-1', 60, true, 'approved')", [ws.id]);
    const open = async () => (await pageModel(t, '/admin/connectors?open=cloud', ada, 'admin-connectors')).view.connectors!.open!;
    expect((await open()).stop).toBe('/api/v1/admin/connectors/cloud/stop');
    expect((await t.json('/api/v1/admin/connectors/cloud/stop', { method: 'POST', headers: ada })).status).toBeLessThan(300);
    const o = await open();
    expect([o.readNow, o.stop]).toEqual([undefined, undefined]);
    expect((await t.app.request('/admin/connectors', { headers: (await t.bearer('grace')).headers })).status).toBe(403);
  });
});
