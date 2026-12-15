import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { jiraMirrorConnector, type Ticket } from '@vantage/connectors';
import { world, type TestApp } from './testing.ts';
import { createWorker } from './worker/loop.ts';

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

const CONFIG = { url: 'https://example.atlassian.net', project: 'OLD', email: 'bot@example.com', token: 'https://vault.example.com/secrets/jira' };

const ticket = (key: string, over: Partial<Ticket> = {}): Ticket => ({ key, url: `https://example.atlassian.net/browse/${key}`, title: `Ticket ${key}`, body: 'Closed long ago.', created: '2024-01-01T00:00:00.000Z', fields: { Status: { type: 'choice', values: ['Done'] } }, links: [], comments: [], attachments: [], ...over });

/** A team workspace with a jira-mirror connector added switched off, as the API adds it, approved by a Platform admin, and a live mirror on it. */
const mirrored = (once?: 'cut' | 'archive') => world(async (t: TestApp) => {
  const admin = await t.bearer('admin', { admin: true });
  const owner = await t.bearer('owner', { admin: false });
  const author = await t.bearer('author', { admin: false });
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: owner.headers, body: JSON.stringify({ name: 'Old Shop' }) })).body as { slug: string; id: string };
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: owner.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/members`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ members: [{ who: 'author@example.com', role: 'author' }] }) })).status).toBe(200);
  const off = { name: 'Jira OLD', slug: 'jira', connector: 'jira-mirror', config: CONFIG, clientId: 'jm-old', enabled: false };
  const made = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: owner.headers, body: JSON.stringify(off) });
  expect(made.status).toBe(201);
  const id = String(made.body['id']);
  expect((await t.json(`/api/v1/admin/connectors/${id}/approve`, { method: 'POST', headers: admin.headers })).status).toBe(200);
  const on = await t.json(`/api/v1/workspaces/${ws.slug}/mirror`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ connector: 'jira', kind: 'OLD', mapping: MAPPING, ...(once ? { once } : {}) }) });
  expect(on.status).toBe(200);
  return { admin, owner, author, ws, id, off };
}, { connectors: [jiraMirrorConnector], env: { CONNECTOR_APPROVAL: 'true' } });
const MIRRORS = { live: mirrored(), archive: mirrored('archive'), cut: mirrored('cut') };

async function seeded(once?: 'cut' | 'archive') {
  const t = await MIRRORS[once ?? 'live']();
  const worker = createWorker(t.ctx);
  const { admin, owner, author, ws, id, off } = t.made;
  const push = async (body: Record<string, unknown>): Promise<void> => {
    expect((await t.json(`/api/v1/connector/${id}/batches`, { method: 'POST', headers: await t.connector('jm-old'), body: JSON.stringify({ source: 'jira', partial: true, entities: [], relations: [], ...body }) })).status).toBe(202);
  };
  const enable = async (): Promise<void> => {
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/connectors/jira`, { method: 'PUT', headers: owner.headers, body: JSON.stringify({ ...off, enabled: true }) })).status).toBe(200);
  };
  return { t, worker, admin, owner, author, ws, id, off, push, enable };
}

describe("a live mirror's own connector behind its lock (VAN-3076)", () => {
  test('its owner and a Platform admin switch it on, set its schedule, and run it now, and its approval stays', async () => {
    const s = await seeded();
    const url = `/api/v1/workspaces/${s.ws.slug}/connectors/jira`;
    const put = await s.t.json(url, { method: 'PUT', headers: s.owner.headers, body: JSON.stringify({ ...s.off, enabled: true, every: 60 }) });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ enabled: true, every: 60, approval: 'approved', blocked: null });
    const run = await s.t.json(`${url}/run`, { method: 'POST', headers: s.owner.headers });
    expect(run.status).toBe(202);
    expect((await s.t.json(url, { method: 'PUT', headers: s.admin.headers, body: JSON.stringify({ ...s.off, enabled: false, every: 60 }) })).body).toMatchObject({ enabled: false });
  });

  test('a change of its kind, client, settings, or name is still refused, and an author who is not its owner steers nothing', async () => {
    const s = await seeded();
    const url = `/api/v1/workspaces/${s.ws.slug}/connectors/jira`;
    for (const change of [{ config: { ...CONFIG, project: 'NEW' } }, { clientId: 'other' }, { name: 'Renamed' }]) {
      const r = await s.t.json(url, { method: 'PUT', headers: s.owner.headers, body: JSON.stringify({ ...s.off, enabled: true, ...change }) });
      expect(r.status).toBe(403);
      expect(String(r.body['error'])).toContain('only its connector writes it');
    }
    expect((await s.t.json(url, { method: 'PUT', headers: s.author.headers, body: JSON.stringify({ ...s.off, enabled: true }) })).status).toBe(403);
    expect((await s.t.json(`${url}/run`, { method: 'POST', headers: s.author.headers })).status).toBe(403);
    const [row] = await s.t.ctx.db.query<{ enabled: boolean; approval: string }>('select enabled, approval from sources where id = $1', [s.id]);
    expect(row).toEqual({ enabled: false, approval: 'approved' });
  });
});

describe("a live mirror's own connector through MCP (VAN-3076)", () => {
  test('its owner switches it on and runs it with the connector tools; a change to its settings is refused', async () => {
    const s = await seeded();
    const mcp = new Client({ name: 'test', version: '0' });
    await mcp.connect(new StreamableHTTPClientTransport(new URL('http://hub.test/mcp?tools=all'), { fetch: (input, init) => Promise.resolve(s.t.app.request(String(input), init)), requestInit: { headers: s.owner.headers } }));
    const call = async (name: string, args: Record<string, unknown>) => (await mcp.callTool({ name, arguments: { workspace: s.ws.slug, connector: 'jira', ...args } })) as { content: { text: string }[]; isError?: boolean };
    expect((await call('vantage_connector_save', { enabled: true, every: 60 })).content[0]!.text).toContain('approval=approved enabled=true');
    expect((await call('vantage_connector_run', {})).content[0]!.text).toContain('queued jira');
    const refused = await call('vantage_connector_save', { config: { ...CONFIG, project: 'NEW' } });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toContain('only its connector writes it');
  });
});

describe('a cut-over copy armed again (VAN-3078)', () => {
  test('a copy archived by hand before its connector ran is restored, armed again, and archives itself when done, with no item made twice', async () => {
    const s = await seeded('archive');
    await s.enable();
    await s.push({ tickets: [ticket('OLD-1'), ticket('OLD-2')] });
    await s.worker.drain();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { method: 'DELETE', headers: s.owner.headers })).status).toBe(200);
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/archive`, { method: 'POST', headers: s.owner.headers })).status).toBeLessThan(300);
    expect((await s.t.json(`/api/v1/admin/workspaces/${s.ws.slug}/restore`, { method: 'POST', headers: s.admin.headers })).status).toBe(200);
    const again = await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { method: 'PUT', headers: s.admin.headers, body: JSON.stringify({ connector: 'jira', kind: 'OLD', mapping: MAPPING, once: 'archive' }) });
    expect(again.status).toBe(200);
    // It owes a full read: the hub asks its connector to read every ticket, not only those changed since its last run.
    expect(again.body).toMatchObject({ live: true, once: 'archive', readAll: true });
    expect(again.body['cutAt']).toBeUndefined();
    const served = await s.t.json(`/api/v1/connector/${s.id}`, { headers: await s.t.connector('jm-old') });
    expect(served.status).toBe(200);
    expect(JSON.stringify(served.body)).toContain('"readAll":true');
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/connectors/jira`, { method: 'PUT', headers: s.admin.headers, body: JSON.stringify({ ...s.off, enabled: true, every: 60 }) })).status).toBe(200);
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/connectors/jira/run`, { method: 'POST', headers: s.admin.headers })).status).toBe(202);
    await s.push({ tickets: [ticket('OLD-1'), ticket('OLD-2'), ticket('OLD-3')] });
    await s.push({ complete: true, full: true });
    await s.worker.drain();
    const items = await s.t.ctx.db.query<{ key: string }>('select key from items where workspace_id = $1 order by key', [s.ws.id]);
    expect(items.map((i) => i.key)).toEqual(['OLD-1', 'OLD-2', 'OLD-3']);
    const [w] = await s.t.ctx.db.query<{ live: boolean; archived: boolean }>('select m.live, w.disabled_at is not null as archived from workspaces w join workspace_mirrors m on m.workspace_id = w.id where w.id = $1', [s.ws.id]);
    expect(w).toEqual({ live: false, archived: true });
  });

  test('a mirror that stays live, armed again, pays its full read once with the first run that read every ticket', async () => {
    const s = await seeded();
    await s.enable();
    await s.push({ tickets: [ticket('OLD-1')] });
    await s.worker.drain();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { method: 'DELETE', headers: s.owner.headers })).status).toBe(200);
    const again = await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { method: 'PUT', headers: s.owner.headers, body: JSON.stringify({ connector: 'jira', kind: 'OLD', mapping: MAPPING }) });
    expect(again.body).toMatchObject({ live: true, readAll: true });
    await s.enable();
    await s.push({ tickets: [ticket('OLD-1'), ticket('OLD-2')], complete: true, full: true });
    await s.worker.drain();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { headers: s.owner.headers })).body['readAll']).toBeUndefined();
    expect((await s.t.ctx.db.query<{ key: string }>('select key from items where workspace_id = $1 order by key', [s.ws.id])).map((i) => i.key)).toEqual(['OLD-1', 'OLD-2']);
  });

  test('once anyone else wrote an item there, before or after the cut, it is never armed again and the answer names the write', async () => {
    const s = await seeded('cut');
    await s.enable();
    await s.push({ tickets: [ticket('OLD-1')] });
    await s.push({ complete: true });
    await s.worker.drain();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { headers: s.owner.headers })).body).toMatchObject({ live: false });
    const note = await s.t.json('/api/v1/items/OLD-1/notes', { method: 'POST', headers: { ...s.author.headers, 'idempotency-key': 'note-1' }, body: JSON.stringify({ text: 'Picked up after the cut.' }) });
    expect(note.status).toBeLessThan(300);
    const again = await s.t.json(`/api/v1/workspaces/${s.ws.slug}/mirror`, { method: 'PUT', headers: s.owner.headers, body: JSON.stringify({ connector: 'jira', kind: 'OLD', mapping: MAPPING, once: 'cut' }) });
    expect(again.status).toBe(409);
    expect(String(again.body['error'])).toMatch(/author wrote OLD-1 there \(noted, \d{4}-\d\d-\d\d\)/);
  });
});
