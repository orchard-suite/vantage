/** The Data lifecycle room: restoring an archived space, and a sweep that queues only itself, by an admin alone. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';

/** Harbor archived and Beacon deleted, each holding a document, three finished jobs past keeping, and someone with no role. */
const kept = world(async (t) => {
  const ada = (await t.bearer('ada', { admin: true })).headers;
  const make = async (name: string): Promise<string> => {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada, body: JSON.stringify({ name }) })).body as { slug: string };
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada, body: JSON.stringify({ name: 'Port map', yaml: 'title: Port map\nviews: []\n' }) });
    return ws.slug;
  };
  expect((await t.json(`/api/v1/workspaces/${await make('Harbor')}/archive`, { method: 'POST', headers: ada })).status).toBe(200);
  expect((await t.json(`/api/v1/admin/workspaces/${await make('Beacon')}/disable`, { method: 'POST', headers: ada })).status).toBe(200);
  await t.ctx.db.query("insert into job_history (id, org_id, kind, state, payload, attempts, max_attempts, run_at, created_at, updated_at) select 'old-' || g, 'default', 'render', 'done', '{}', 1, 3, now(), now() - interval '90 days', now() - interval '90 days' from generate_series(1, 3) g");
  return { ada, other: (await t.bearer('grace')).headers };
});

describe('the Data lifecycle room', () => {
  test('an archived space restores, a deleted one waits for its purge date, and only an admin opens the room', async () => {
    const t = await kept();
    const { ada, other } = t.made;
    const room = async () => (await pageModel(t, '/admin/data', ada, 'admin-data')).view;
    expect((await t.app.request('/admin/data', { headers: other })).status).toBe(403);
    const rows = (await room()).spaces.rows;
    const harbor = rows.find((r) => r.name === 'Harbor')!;
    expect([harbor.state, harbor.acts.map((a) => a.label)]).toEqual(['archived', ['Restore', 'Delete']]);
    expect(rows.find((r) => r.name === 'Beacon')!.purge).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect((await t.json(harbor.acts[0]!.url, { method: 'POST', headers: ada })).status).toBe(200);
    expect((await room()).spaces.rows.map((r) => r.name)).toEqual(['Beacon']);
  });

  test('each sweep says what it would free, and its button queues only that sweep', async () => {
    const t = await kept();
    const m = (await pageModel(t, '/admin/data', t.made.ada, 'admin-data')).view;
    const cleanup = m.sweeps.find((s) => s.id === 'cleanup')!;
    expect(cleanup.frees).toContain('3 finished jobs');
    expect(m.sweeps.find((s) => s.id === 'purge')!.frees).toEqual(['No deleted space is past its purge date.']);
    const sent = await t.json(m.url, { method: 'POST', headers: t.made.ada, body: JSON.stringify(cleanup.body) });
    expect(sent.status).toBe(202);
    const jobs = sent.body['jobs'] as { gc: string | null; purge: string | null };
    expect([typeof jobs.gc, jobs.purge]).toEqual(['string', null]);
  });
});
