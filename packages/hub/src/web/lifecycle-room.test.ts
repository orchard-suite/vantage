/** The Data lifecycle room: what the hub keeps and for how long, archived and deleted workspaces with size and purge date, the cleanup and the purge each with what it frees, and restores. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';

describe('the Data lifecycle room', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  let bob: Awaited<ReturnType<TestApp['bearer']>>;
  const room = async () => (await pageModel(t, '/admin/data', ada.headers, 'admin-data')).view;
  const make = async (name: string): Promise<string> => {
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name }) })).body as { slug: string };
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Port map', yaml: 'title: Port map\nviews: []\n' }) });
    return ws.slug;
  };

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    bob = await t.bearer('bob');
    const harbor = await make('Harbor');
    const beacon = await make('Beacon');
    expect((await t.json(`/api/v1/workspaces/${harbor}/archive`, { method: 'POST', headers: ada.headers })).status).toBe(200);
    expect((await t.json(`/api/v1/admin/workspaces/${beacon}/disable`, { method: 'POST', headers: ada.headers })).status).toBe(200);
    await t.ctx.db.query("insert into job_history (id, org_id, kind, state, payload, attempts, max_attempts, run_at, created_at, updated_at) select 'old-' || g, 'default', 'render', 'done', '{}', 1, 3, now(), now() - interval '90 days', now() - interval '90 days' from generate_series(1, 3) g");
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('is for admins only', async () => {
    expect((await t.app.request('/admin/data', { headers: bob.headers })).status).toBe(403);
  });

  test('says how long each kind of data is kept and what lets it go', async () => {
    const m = await room();
    const keep = Object.fromEntries(m.keeps.map((k) => [k.what, [k.keep, k.by]]));
    expect(keep['Versions of a document']![0]).toStartWith(`The newest ${t.ctx.config.RETENTION_VERSIONS} of each`);
    expect(keep['Deleted workspaces']).toEqual([`${t.ctx.config.PURGE_GRACE_DAYS} days, then purged with everything in them.`, 'The nightly purge']);
    expect(keep['Archived workspaces']![1]).toBe('Nothing on its own');
    expect(keep['Sprout conversations']![0]).toStartWith('90 days');
  });

  test('lists archived and deleted workspaces with size and purge date, each with Restore', async () => {
    const m = await room();
    expect(m.sum).toContain('1 archived workspace and 1 deleted workspace keep');
    const harbor = m.spaces.rows.find((r) => r.name === 'Harbor')!;
    const beacon = m.spaces.rows.find((r) => r.name === 'Beacon')!;
    expect(harbor).toMatchObject({ state: 'archived', purge: 'None: kept until someone deletes it', holds: '0 items, 1 document' });
    expect(harbor.size).toMatch(/B$/);
    expect(harbor.acts.map((a) => a.label)).toEqual(['Restore', 'Delete']);
    expect(harbor.acts[1]!.confirm).toContain('is purged on');
    expect(beacon.state).toBe('deleted');
    expect(beacon.purge).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(beacon.acts.map((a) => a.label)).toEqual(['Restore']);
    expect((await t.json(harbor.acts[0]!.url, { method: 'POST', headers: ada.headers })).status).toBe(200);
    expect((await room()).spaces.rows.map((r) => r.name)).toEqual(['Beacon']);
  });

  test('each sweep says what it would free, and its button queues only that sweep', async () => {
    const m = await room();
    const cleanup = m.sweeps.find((s) => s.id === 'cleanup')!;
    expect(cleanup.frees).toContain('3 finished jobs');
    expect(cleanup.confirm).toContain('3 finished jobs');
    expect(m.sweeps.find((s) => s.id === 'purge')!.frees).toEqual(['No deleted workspace is past its purge date.']);
    const sent = await t.json(m.url, { method: 'POST', headers: ada.headers, body: JSON.stringify(cleanup.body) });
    expect(sent.status).toBe(202);
    const jobs = sent.body['jobs'] as { gc: string | null; purge: string | null };
    expect(typeof jobs.gc).toBe('string');
    expect(jobs.purge).toBeNull();
  });

  test('lists each restore from a backup', async () => {
    await t.ctx.db.query("insert into restores (id, at, source, sha256, tables, rows, matched, mismatches, migrations, seconds) values ('r1', now(), 'nightly.dump', 'abc', 40, 1200, false, '[{\"table\":\"items\",\"dump\":10,\"database\":9}]', '{}', 12)");
    const r = (await room()).restores;
    expect(r).toMatchObject([{ source: 'nightly.dump', ok: false, mismatches: ['items: 10 rows in the backup, 9 in the database'] }]);
    expect(r[0]!.line).toStartWith('40 tables and 1200 rows in 12 s');
  });
});
