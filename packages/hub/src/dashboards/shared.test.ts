/**
 * A space's dashboard shared outside the space (VAN-5079): its owner
 * names who reads it, each reads it as a tab beside Today, hides it, and
 * sees nothing else of the space; each widget reads as them; a whole
 * organization sees it as a tab only once they join; and a reader taken
 * off loses it at once.
 */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { pageModel, SAMPLE_YAML, world, type TestApp } from '../testing.ts';

type H = Record<string, string>;
const send = (t: TestApp, method: string, path: string, headers: H, body?: unknown) => t.json(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** Ledger, a space only its owner is in, with a document and a dashboard; two people outside it, each with a home of their own so Today draws. */
const ledger = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const ada = await t.bearer('ada');
  const pat = await t.bearer('pat');
  const kim = await t.bearer('kim');
  await send(t, 'POST', '/api/v1/workspaces', admin, { name: 'Ledger' });
  await t.ctx.db.query("update workspaces set owner_user_id = $1 where slug = 'ledger'", [ada.principal.userId]);
  await send(t, 'POST', '/api/v1/workspaces/ledger/grants', admin, { role: 'author', subjectKind: 'user', subjectId: ada.principal.userId });
  await (await agent(t, ada.headers)).call('vantage_write', { writes: [{ address: 'ledger/plan', text: SAMPLE_YAML }] });
  for (const h of [pat.headers, kim.headers]) await (await agent(t, h)).call('vantage_write', { writes: [{ address: '~', text: SAMPLE_YAML }] });
  const made = await send(t, 'POST', '/api/v1/dashboards', ada.headers, { name: 'For leaders', workspace: 'ledger', widgets: [{ kind: 'space-work', size: 's' }, { kind: 'goals', size: 's' }] });
  expect(made.body['status']).toBe('created');
  return { ada: ada.headers, pat: pat.headers, kim: kim.headers };
});

describe("a space's dashboard shared outside the space", () => {
  test('a person named reads it beside Today as a tab, hides it, and opens nothing else of the space; taken off, they lose it at once', async () => {
    const t = await ledger();
    const { ada, pat } = t.made;
    const page = '/dashboard/ledger/for-leaders';
    // Before it is shared, someone outside the space opens none of it, and only its owner shares it.
    expect((await t.app.request(page, { headers: pat })).status).toBe(403);
    expect((await send(t, 'POST', '/api/v1/dashboards/ledger/for-leaders/share', pat, { add: ['pat@example.com'] })).status).toBe(403);

    const shared = await send(t, 'POST', '/api/v1/dashboards/ledger/for-leaders/share', ada, { add: ['pat@example.com'] });
    expect(shared.body).toMatchObject({ bundle: { name: 'For leaders, Ledger' }, readers: [{ name: 'pat@example.com' }] });

    const today = await pageModel(t, '/', pat, 'today');
    expect(today.view.tabs.shared.map((x) => [x.name, x.space, x.href])).toEqual([['For leaders', 'Ledger', page]]);
    const board = (await pageModel(t, page, pat, 'dashboard')).view.board;
    expect(board).toMatchObject({ name: 'For leaders', space: 'Ledger', canEdit: false });
    // Each widget reads as the reader: the space's own work stays closed to them; their own goals are theirs.
    expect(board.widgets[0]).toMatchObject({ kind: 'space-work', data: { missing: expect.stringContaining('may not open') } });
    expect(board.widgets[1]!.kind).toBe('goals');

    // Nothing else of the space opens: its page, its other dashboards, its documents, its list, or a change.
    expect((await t.app.request('/w/ledger', { headers: pat })).status).toBe(403);
    expect((await t.app.request('/w/ledger/plan', { headers: pat })).status).toBe(403);
    const reader = await agent(t, pat);
    for (const [tool, address] of [['vantage_read', 'ledger/plan'], ['vantage_outline', 'ledger/dashboards'], ['vantage_outline', 'ledger']] as const) {
      const r = await reader.attempt(tool, tool === 'vantage_read' ? { addresses: [address] } : { address });
      expect([address, r.isError, r.text]).toEqual([address, true, expect.stringContaining('cannot open')]);
    }
    expect((await t.app.request('/dashboard/ledger/overview', { headers: pat })).status).toBe(403);
    expect((await send(t, 'PUT', '/api/v1/dashboards/ledger/for-leaders', pat, { name: 'Mine now', widgets: [], version: board.version })).status).toBe(403);
    expect((await send(t, 'GET', '/api/v1/items?query=workspace:ledger', pat)).body).toMatchObject({ total: 0 });

    // They keep it off their home, and it waits to be shown again.
    await send(t, 'PUT', '/api/v1/me/prefs', pat, { 'dashboards.hidden': ['ledger/for-leaders'] });
    const hid = (await pageModel(t, '/', pat, 'today')).view.tabs;
    expect([hid.shared.length, hid.hidden.map((x) => x.ref)]).toEqual([0, ['ledger/for-leaders']]);

    // Taken off, they lose it at once.
    const off = await send(t, 'POST', '/api/v1/dashboards/ledger/for-leaders/share', ada, { remove: [(shared.body['readers'] as { key: string }[])[0]!.key] });
    expect(off.body['readers']).toEqual([]);
    expect((await t.app.request(page, { headers: pat })).status).toBe(403);
    expect((await pageModel(t, '/', pat, 'today')).view.tabs.hidden).toEqual([]);
  });

  test('shared with everyone, it is a tab only for those who join its bundle; deleting the dashboard shares nothing in its place', async () => {
    const t = await ledger();
    const { ada, kim } = t.made;
    const shared = await send(t, 'POST', '/api/v1/dashboards/ledger/for-leaders/share', ada, { add: ['org'] });
    const bundle = (shared.body['bundle'] as { slug: string }).slug;
    expect((await pageModel(t, '/', kim, 'today')).view.tabs.shared).toEqual([]);
    // Anyone it reaches may open it, tab or not.
    expect((await t.app.request('/dashboard/ledger/for-leaders', { headers: kim })).status).toBe(200);
    await send(t, 'POST', `/api/v1/bundles/${bundle}`, kim, { act: 'join' });
    expect((await pageModel(t, '/', kim, 'today')).view.tabs.shared.map((x) => x.ref)).toEqual(['ledger/for-leaders']);

    // Its bundle lists it, as its readers open it.
    expect(await (await t.app.request(`/api/v1/bundles/${bundle}`, { headers: kim })).text()).toContain('ledger/dashboards/for-leaders');

    await send(t, 'DELETE', '/api/v1/dashboards/ledger/for-leaders', ada);
    await send(t, 'POST', '/api/v1/dashboards', ada, { name: 'For leaders', workspace: 'ledger' });
    expect((await t.app.request('/dashboard/ledger/for-leaders', { headers: kim })).status).toBe(403);
  });
});
