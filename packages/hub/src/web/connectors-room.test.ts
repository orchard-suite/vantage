/** The Connectors and drift room: every connector as a square, the one failing longest open with its reads and acts, drift across the organization with the catalog links, publications, and the old address. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pageModel, testApp, type TestApp } from '../testing.ts';
import { recordRun } from '../sources/repo.ts';

const HOUR = 3_600_000;

describe('the Connectors and drift room', () => {
  let t: TestApp;
  let ada: Awaited<ReturnType<TestApp['bearer']>>;
  const room = async (path: string) => (await pageModel(t, path, ada.headers, 'admin-connectors')).view;
  const source = (id: string, name: string, kind: string, wsId: string, every: number | null = 60) =>
    t.ctx.db.query("insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, every_minutes, enabled, approval) values ($1, 'default', $2, $3, $1, $4, '{}', 'client-1', $5, true, 'approved')", [id, wsId, name, kind, every]);
  const read = (id: string, source_id: string, status: 'ok' | 'failed', hoursAgo: number, error: string | null = null) =>
    recordRun(t.ctx.db, { id, orgId: 'default', source_id, job_id: null, trigger: 'push', status, started_at: new Date(Date.now() - hoursAgo * HOUR), finished_at: new Date(Date.now() - hoursAgo * HOUR + 1000), counts: { entities: 3, relations: 1 }, warnings: [], error });

  beforeAll(async () => {
    t = await testApp();
    ada = await t.bearer('ada', { admin: true });
    const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Harbor' }) })).body as { id: string; slug: string };
    await source('forge', 'Forge', 'github', ws.id);
    await source('board', 'Shop board', 'jira', ws.id);
    await source('cloud', 'Cloud', 'azure', ws.id);
    await source('mirror', 'Mirror', 'github', ws.id);
    await read('r1', 'forge', 'ok', 5);
    await read('r2', 'board', 'ok', 50);
    await read('r3', 'board', 'failed', 30, 'jira answered 401');
    await read('r4', 'board', 'failed', 0.5, 'jira answered 401');
    await read('r6', 'cloud', 'ok', 3);
    await read('r5', 'cloud', 'failed', 2.5, 'token expired');
    await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Port map', yaml: 'title: Port map\nviews: []\n' }) });
    await t.ctx.db.query("insert into drift_reports (org_id, document_id, version_id, report, counts) select org_id, id, head_version_id, '{}', '{\"declaredNotObserved\":2,\"observedNotDeclared\":1,\"factMismatch\":0}' from documents where slug = 'port-map'");
  }, 30_000);
  afterAll(async () => {
    await t.ctx.db.close();
  });

  test('every connector is a square colored by its last read, grouped by kind, and the one failing longest opens', async () => {
    const m = await room('/admin/connectors');
    expect(m.tabs.map((x) => x.id)).toEqual(['connectors', 'drift', 'publications']);
    const c = m.connectors!;
    expect(c.groups.map((g) => [g.label, g.squares.map((s) => [s.name, s.tone])])).toEqual([
      ['Github', [['Forge', 'ok'], ['Mirror', 'idle']]],
      ['Azure', [['Cloud', 'bad']]],
      ['Jira', [['Shop board', 'bad']]],
    ]);
    expect(c.key.map((k) => [k.tone, k.n])).toEqual([['ok', 1], ['bad', 2], ['idle', 1]]);
    expect(m.sum).toBe('4 connectors read in, 1 read fine last time, 2 failed. 0 publications send out.');
    const o = c.open!;
    expect(o.flow.name).toBe('Shop board');
    expect(o.failing).toMatch(/^Its reads have failed since \d{4}-\d{2}-\d{2}, .*, so nothing new from it has reached Harbor since then\.$/);
    expect(o.reads.map((r) => [r.id, r.ok, r.error ?? ''])).toEqual([['r4', false, 'jira answered 401'], ['r3', false, 'jira answered 401'], ['r2', true, '']]);
    expect(o.failedRead).toBe('r4');
    expect([o.flow.acts, o.flow.last.text]).toEqual([[], expect.stringMatching(/^Failed [^:]*$/)]);
    expect([o.readNow, o.stop]).toEqual(['/api/v1/workspaces/harbor/connectors/board/run', '/api/v1/admin/connectors/board/stop']);
  });

  test('a square opens its own connector, and Stop takes Read now and Stop away', async () => {
    expect((await room('/admin/connectors?open=forge')).connectors!.open).toMatchObject({ flow: { name: 'Forge' }, reads: [{ id: 'r1', ok: true, line: 'Read 3 things and 1 link' }] });
    expect((await t.json('/api/v1/admin/connectors/cloud/stop', { method: 'POST', headers: ada.headers })).status).toBeLessThan(300);
    const o = (await room('/admin/connectors?open=cloud')).connectors!.open!;
    expect([o.readNow, o.stop]).toEqual([undefined, undefined]);
    expect((await room('/admin/connectors')).connectors!.groups.find((g) => g.kind === 'azure')!.squares[0]!.tone).toBe('off');
  });

  test('drift lists every document that disagrees, beside the links to the catalog', async () => {
    const d = (await room('/admin/connectors?tab=drift')).drift!;
    expect(d.docs.map((x) => [x.name, x.workspace, x.line, x.href])).toEqual([['Port map', 'harbor', '2 boxes nothing real backs, 1 thing no box shows', '/w/harbor/port-map']]);
    expect(d.catalog.map((k) => [k.name, k.text])).toEqual([
      ['Inventory to the catalog', 'Off: the hub pushes nothing'],
      ['Approvals from other systems', 'Off: the Inbox shows only the hub’s own'],
      ['Diagrams bound to what is real', 'No diagram binds a box yet'],
    ]);
  });

  test('publications have their tab, the old address opens the room, and only an admin may', async () => {
    const p = (await room('/admin/connectors?tab=publications')).publications!;
    expect(p.lines).toEqual([]);
    const old = await t.app.request('/admin/flows', { headers: ada.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/admin/connectors']);
    const bob = await t.bearer('bob');
    expect((await t.app.request('/admin/connectors', { headers: bob.headers })).status).toBe(403);
  });
});
