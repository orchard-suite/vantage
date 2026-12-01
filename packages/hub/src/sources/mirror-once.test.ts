import { describe, expect, test } from 'bun:test';
import type { Ticket } from '@vantage/connectors';
import { testApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { finishCopy } from './mirror-once.ts';
import { JobLog } from '../worker/jobs.ts';

const KIND = `title: Old Shop
kind:
  prefix: OLD
  name: Old Shop
  base: work-item
views: []
`;

const MAPPING = `
state: Status
states:
  OLD: { To Do: open, Done: done }
`;

const ticket = (key: string, over: Partial<Ticket> = {}): Ticket => ({ key, url: `https://example.atlassian.net/browse/${key}`, title: `Ticket ${key}`, body: 'Closed long ago.', created: '2024-01-01T00:00:00.000Z', fields: { Status: { type: 'choice', values: ['Done'] } }, links: [], comments: [{ id: `${key}-c1`, at: '2024-01-02T00:00:00.000Z', text: 'Shipped.' }], attachments: [], ...over });

/** A team workspace that copies a closed Jira project once and archives it, through its jira-mirror connector's door. */
async function seeded(once: 'cut' | 'archive') {
  const t = await testApp();
  const worker = createWorker(t.ctx);
  const admin = await t.bearer('admin', { admin: true });
  const owner = await t.bearer('owner', { admin: false });
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Old Shop' }) })).body as { slug: string; id: string };
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  // The test hub registers no network connectors, so the jira-mirror connector is written as a row, as an author's would be.
  const id = 'jm-old-1';
  await t.ctx.db.query("insert into sources (id, org_id, name, connector, workspace_id, slug, client_id, config, approval) values ($1, 'default', 'Jira OLD', 'jira-mirror', $2, 'jira', 'jm-old', $3, 'approved')", [id, ws.id, JSON.stringify({ url: 'https://example.atlassian.net', project: 'OLD', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' })]);
  const on = await t.json(`/api/v1/workspaces/${ws.slug}/mirror`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ connector: 'jira', kind: 'OLD', mapping: MAPPING, once }) });
  expect(on.status).toBe(200);
  expect(on.body['once']).toBe(once);
  const push = async (body: Record<string, unknown>): Promise<void> => {
    expect((await t.json(`/api/v1/connector/${id}/batches`, { method: 'POST', headers: await t.connector('jm-old'), body: JSON.stringify({ source: 'jira', partial: true, entities: [], relations: [], ...body }) })).status).toBe(202);
  };
  return { t, worker, admin, owner, ws, id, push };
}

describe('a closed project is copied once by its mirror (VAN-3078)', () => {
  test('the run that read every ticket and sent every file lands, then the hub cuts it over and archives it, with every item and its provenance kept', async () => {
    const s = await seeded('archive');
    await s.push({ tickets: [ticket('OLD-1'), ticket('OLD-2', { links: [{ type: 'relates', key: 'OLD-1' }] })] });
    await s.push({ tickets: [ticket('OLD-3')] });
    await s.push({ complete: true });
    await s.worker.drain();
    const [m] = await s.t.ctx.db.query<{ live: boolean; enabled: boolean; disabled_at: Date | null; purge_after: Date | null }>('select m.live, s.enabled, w.disabled_at, w.purge_after from workspace_mirrors m join sources s on s.id = m.source_id join workspaces w on w.id = m.workspace_id where m.workspace_id = $1', [s.ws.id]);
    expect({ live: m!.live, enabled: m!.enabled, archived: m!.disabled_at !== null, purge: m!.purge_after }).toEqual({ live: false, enabled: false, archived: true, purge: null });
    const items = await s.t.ctx.db.query<{ key: string; ref: string; notes: number }>('select key, ref, notes from items where workspace_id = $1 order by key', [s.ws.id]);
    expect(items.map((i) => [i.key, i.ref, i.notes])).toEqual([['OLD-1', 'OLD-1', 1], ['OLD-2', 'OLD-2', 1], ['OLD-3', 'OLD-3', 1]]);
    // Archived: out of reach for its owner, and in the admin console.
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}`, { headers: s.owner.headers })).status).toBe(404);
    expect(await (await s.t.app.request(`/admin/w/${s.ws.slug}`, { headers: s.admin.headers })).text()).toContain('Archived');
    // Restored, it is a cut-over workspace: it takes writes and keeps its Jira provenance.
    await s.t.json(`/api/v1/admin/workspaces/${s.ws.slug}/restore`, { method: 'POST', headers: s.admin.headers });
    const mirror = await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { headers: s.owner.headers });
    expect(mirror.body).toMatchObject({ project: 'OLD', live: false, once: 'archive' });
  });

  test('the copy waits while an earlier push is still unwritten, and a push that failed for good leaves the mirror live', async () => {
    const s = await seeded('cut');
    const log = new JobLog();
    const after = new Date();
    const queued = await s.t.ctx.db.query<{ id: string }>("insert into jobs (id, org_id, kind, payload, state, created_at) values ('j-earlier', 'default', 'ingest', $1, 'queued', $2) returning id", [JSON.stringify({ sourceId: s.id, key: 'k' }), new Date(after.getTime() - 1000)]);
    expect(queued.length).toBe(1);
    expect(await finishCopy(s.t.ctx, { sourceId: s.id, after: after.toISOString() }, log)).toBe('waiting');
    await s.t.ctx.db.query("update jobs set state = 'failed' where id = 'j-earlier'");
    expect(await finishCopy(s.t.ctx, { sourceId: s.id, after: after.toISOString() }, log)).toBe('incomplete');
    expect((await s.t.ctx.db.query<{ live: boolean }>('select live from workspace_mirrors where workspace_id = $1', [s.ws.id]))[0]!.live).toBe(true);
    await s.t.ctx.db.query("update jobs set state = 'done' where id = 'j-earlier'");
    expect(await finishCopy(s.t.ctx, { sourceId: s.id, after: after.toISOString() }, log)).toBe('finished');
    const [w] = await s.t.ctx.db.query<{ disabled_at: Date | null; live: boolean }>('select w.disabled_at, m.live from workspaces w join workspace_mirrors m on m.workspace_id = w.id where w.id = $1', [s.ws.id]);
    expect(w).toEqual({ disabled_at: null, live: false });
  });
});
