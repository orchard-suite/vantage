import { describe, expect, test } from 'bun:test';
import { jiraMirrorConnector, type Connector, type Ticket } from '@vantage/connectors';
import { endJobs, world, type TestApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { finishCopy } from './mirror-once.ts';
import { JobLog } from '../worker/jobs.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { sourceById } from './repo.ts';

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
const copy = (once: 'cut' | 'archive') => async (t: TestApp) => {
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
  return { admin, owner, ws, id };
};
const copies = { cut: world(copy('cut'), { connectors: [jiraMirrorConnector as Connector] }), archive: world(copy('archive'), { connectors: [jiraMirrorConnector as Connector] }) };

async function seeded(once: 'cut' | 'archive') {
  const t = await copies[once]();
  const { admin, owner, ws, id } = t.made;
  const worker = createWorker(t.ctx);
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

  test('the copy waits while an earlier push is still unwritten, and a push that failed for good leaves the mirror live and owing a full read', async () => {
    const s = await seeded('cut');
    const log = new JobLog();
    const after = new Date();
    const queued = await s.t.ctx.db.query<{ id: string }>("insert into jobs (id, org_id, kind, payload, state, created_at) values ('j-earlier', 'default', 'ingest', $1, 'queued', $2) returning id", [JSON.stringify({ sourceId: s.id, key: 'k' }), new Date(after.getTime() - 1000)]);
    expect(queued.length).toBe(1);
    expect(await finishCopy(s.t.ctx, { sourceId: s.id, after: after.toISOString() }, log)).toBe('waiting');
    await endJobs(s.t.ctx.db, "id = 'j-earlier'", [], { state: 'failed' });
    expect(await finishCopy(s.t.ctx, { sourceId: s.id, after: after.toISOString() }, log)).toBe('incomplete');
    expect((await s.t.ctx.db.query<{ live: boolean; read_all: boolean }>('select live, read_all from workspace_mirrors where workspace_id = $1', [s.ws.id]))[0]).toEqual({ live: true, read_all: true });
  });

  test('a copy whose push failed for good asks its connector to read every ticket, and finishes on the full read once all of it is written', async () => {
    const s = await seeded('cut');
    const config = async (): Promise<Record<string, unknown>> => (await servedConfig(s.t.ctx, (await sourceById(s.t.ctx.db, s.id))!)) as Record<string, unknown>;
    expect(await config()).not.toHaveProperty('readAll');
    // The first run's push of OLD-1 failed for good; its last push says every ticket is read and no file is owed.
    const first = '2026-01-01T00:00:00.000Z';
    await s.t.ctx.db.query("insert into job_history (id, org_id, kind, payload, state, created_at) values ('j-lost', 'default', 'ingest', $1, 'failed', now() - interval '1 minute')", [JSON.stringify({ sourceId: s.id, key: 'k', observed: first })]);
    await s.push({ observed: first, tickets: [ticket('OLD-2')], complete: true });
    await s.worker.drain();
    expect(await config()).toMatchObject({ project: 'OLD', readAll: true });
    // A run that began before the hub asked reads only what changed: the copy still owes the full read.
    await s.push({ observed: '2026-01-01T01:00:00.000Z', tickets: [], complete: true });
    await s.worker.drain();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { headers: s.owner.headers })).body).toMatchObject({ live: true, readAll: true });
    // The full read sends every ticket again; the push that failed before it no longer holds the copy.
    const full = '2026-01-01T02:00:00.000Z';
    await s.push({ observed: full, tickets: [ticket('OLD-1'), ticket('OLD-2')] });
    await s.push({ observed: full, complete: true, full: true });
    await s.worker.drain();
    const [m] = await s.t.ctx.db.query<{ live: boolean; read_all: boolean }>('select live, read_all from workspace_mirrors where workspace_id = $1', [s.ws.id]);
    expect(m).toEqual({ live: false, read_all: false });
    expect((await s.t.ctx.db.query<{ key: string }>('select key from items where workspace_id = $1 order by key', [s.ws.id])).map((i) => i.key)).toEqual(['OLD-1', 'OLD-2']);
  });

  test("a full read finishes nothing while one of its own pushes failed", async () => {
    const s = await seeded('cut');
    const full = '2026-01-01T02:00:00.000Z';
    await s.t.ctx.db.query("insert into job_history (id, org_id, kind, payload, state, created_at) values ('j-own', 'default', 'ingest', $1, 'failed', now() - interval '1 minute')", [JSON.stringify({ sourceId: s.id, key: 'k', observed: full })]);
    expect(await finishCopy(s.t.ctx, { sourceId: s.id, after: new Date().toISOString(), observed: full, full: true }, new JobLog())).toBe('incomplete');
    expect((await s.t.ctx.db.query<{ live: boolean; read_all: boolean }>('select live, read_all from workspace_mirrors where workspace_id = $1', [s.ws.id]))[0]).toEqual({ live: true, read_all: true });
  });
});
