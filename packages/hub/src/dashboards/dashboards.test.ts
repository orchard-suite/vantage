/**
 * Dashboards (VAN-5058, VAN-5059 points 5, 11, and 12): a person's own,
 * kept in order and size; a space's, on its page beside its Overview,
 * shared with its members and changed only by its owner; pins; copies;
 * hidden tabs; panels, sections, and a dashboard's range and choices
 * (VAN-5072); and the same dashboard as text at `<space>/dashboards/<slug>`.
 */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { pageModel, SAMPLE_YAML, world, type TestApp } from '../testing.ts';

type H = Record<string, string>;
const send = (t: TestApp, method: string, path: string, headers: H, body?: unknown) => t.json(path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** An owner and a member of the space Shop, where the member writes but does not own it; each with a document, so Today draws. Seeded once. */
const shop = world(async (t) => {
  const admin = (await t.bearer('admin', { admin: true })).headers;
  const ada = await t.bearer('ada');
  const pat = await t.bearer('pat');
  const made = await send(t, 'POST', '/api/v1/workspaces', admin, { name: 'Shop' });
  await send(t, 'POST', `/api/v1/workspaces/${made.body['slug'] as string}/grants`, admin, { role: 'author', subjectKind: 'org', subjectId: 'default' });
  await t.ctx.db.query("update workspaces set owner_user_id = $1 where slug = 'shop'", [ada.principal.userId]);
  const home = async (h: H): Promise<string> => /saved (\S+)\/sample version/.exec(await (await agent(t, h)).call('vantage_write', { writes: [{ address: '~', text: SAMPLE_YAML }] }))![1]!;
  return { ada: ada.headers, pat: pat.headers, adaHome: await home(ada.headers), patHome: await home(pat.headers) };
});

async function seeded(): Promise<{ t: TestApp; ada: H; pat: H; adaHome: string; patHome: string }> {
  const t = await shop();
  return { t, ...t.made };
}

describe('dashboards', () => {
  test("a person's dashboard keeps its widgets in order and size, and reads back the same from the page and the text", async () => {
    const { t, pat, patHome } = await seeded();
    const made = await send(t, 'POST', '/api/v1/dashboards', pat, { name: 'Launch week' });
    expect(made.body).toMatchObject({ status: 'created', workspace: patHome, slug: 'launch-week', href: `/dashboard/${patHome}/launch-week` });
    const layout = [
      { kind: 'goals', size: 's' },
      { kind: 'orrery', size: 'l', ref: 'q-open-tickets' },
      { kind: 'item', size: 'm', ref: 'sw-12' },
      { kind: 'asks', size: 'l' },
    ];
    const saved = await send(t, 'PUT', `/api/v1/dashboards/${patHome}/launch-week`, pat, { name: 'Launch week', widgets: layout, version: made.body['version'] });
    expect(saved.body['status']).toBe('saved');
    const page = await pageModel(t, `/dashboard/${patHome}/launch-week`, pat, 'dashboard');
    expect(page.view.board.widgets.map((w) => [w.kind, w.size, w.ref ?? ''])).toEqual([
      ['goals', 's', ''],
      ['orrery', 'l', 'q-open-tickets'],
      ['item', 'm', 'SW-12'],
      ['asks', 'l', ''],
    ]);
    expect(page.view.board).toMatchObject({ name: 'Launch week', canEdit: true, version: saved.body['version'] });
    // A thing it cannot show says why in place, and the page still draws.
    expect(page.view.board.widgets[1]).toMatchObject({ data: { missing: 'this hub reads no Orrery catalog' } });
    expect(page.view.board.widgets[2]).toMatchObject({ data: { missing: expect.stringContaining('SW-12') } });
    const read = await (await agent(t, pat)).call('vantage_read', { address: `${patHome}/dashboards/launch-week` });
    expect(read).toContain('kind: orrery\n    size: l\n    ref: q-open-tickets');
    // A save from a version that is not the one saved now is refused.
    expect((await send(t, 'PUT', `/api/v1/dashboards/${patHome}/launch-week`, pat, { name: 'Launch week', widgets: [], version: made.body['version'] })).status).toBe(409);
    // It is a tab beside Today, after Today, and never on Today itself.
    const today = await pageModel(t, '/', pat, 'today');
    expect(today.view.tabs.own.map((x) => [x.name, x.href])).toEqual([['Launch week', `/dashboard/${patHome}/launch-week`]]);
    expect(today.view.widgets.map((w) => w.kind)).not.toContain('orrery');
  });

  test("a dashboard keeps its range, its choices, and its panels and sections; a reader's range is theirs; a panel the rules refuse is refused, never dropped", async () => {
    const { t, pat, patHome } = await seeded();
    const widgets = [
      { kind: 'section', title: 'Reliability', subtitle: 'The core services' },
      { kind: 'panel', title: 'Failure rate', width: '2/3', source: { trend: { blueprint: 'service', field: 'failure_trend', pick: ['$services'] } }, view: { show: 'line', unit: '%' } },
      { kind: 'panel', width: '1/4', source: { note: 'Read me first.' }, view: { show: 'table' } },
    ];
    const made = await send(t, 'POST', '/api/v1/dashboards', pat, { name: 'Health', range: '7d', vars: [{ id: 'services', title: 'Services', blueprint: 'service' }], widgets });
    expect(made.body['status']).toBe('created');
    const page = await pageModel(t, `/dashboard/${patHome}/health?range=90d`, pat, 'dashboard');
    expect(page.view.board.filters).toMatchObject({ range: '90d', saved: { range: '7d', vars: [{ id: 'services', blueprint: 'service' }] }, vars: [{ id: 'services', picked: [] }] });
    expect(page.view.board.widgets.map((w) => [w.kind, w.title ?? '', w.width ?? ''])).toEqual([['section', 'Reliability', ''], ['panel', 'Failure rate', '2/3'], ['panel', '', '1/4']]);
    expect(page.view.board.widgets[2]).toMatchObject({ data: { note: 'Read me first.' } });
    expect(await (await agent(t, pat)).call('vantage_read', { address: `${patHome}/dashboards/health` })).toContain('range: 7d');
    const bad = await send(t, 'PUT', `/api/v1/dashboards/${patHome}/health`, pat, { name: 'Health', widgets: [{ kind: 'panel', source: { trend: { blueprint: 'service' } }, view: { show: 'line' } }], version: made.body['version'] });
    expect(bad.status).toBe(400);
  });

  test("a space's dashboard is a shared tab for each member, after their own; only its owner changes it; a member hides or copies it", async () => {
    const { t, ada, pat, patHome } = await seeded();
    const shared = await send(t, 'POST', '/api/v1/dashboards', ada, { name: 'Ops', workspace: 'shop', widgets: [{ kind: 'programs' }] });
    expect(shared.body).toMatchObject({ status: 'created', workspace: 'shop', slug: 'ops' });
    await send(t, 'POST', '/api/v1/dashboards', pat, { name: 'Mine' });
    const tabs = (await pageModel(t, '/', pat, 'today')).view.tabs;
    expect(tabs.own.map((x) => x.name)).toEqual(['Mine']);
    expect(tabs.shared).toEqual([{ ref: 'shop/ops', name: 'Ops', href: '/w/shop/dashboards/ops', space: 'Shop' }]);
    // It opens on its space's page, beside the Overview; its old address sends people there.
    expect((await t.app.request('/dashboard/shop/ops', { headers: pat })).headers.get('location')).toBe('/w/shop/dashboards/ops');
    const asMember = await pageModel(t, '/w/shop/dashboards/ops', pat, 'room');
    expect(asMember.view.board).toMatchObject({ canEdit: false, space: 'Shop' });
    expect([asMember.view.tabs.map((x) => x.name), asMember.view.canMake]).toEqual([['Overview', 'Ops'], false]);
    // A member who writes in the space still may not change its dashboards, by the page or by the text.
    expect((await send(t, 'PUT', '/api/v1/dashboards/shop/ops', pat, { name: 'Mine now', widgets: [], version: asMember.view.board.version })).status).toBe(403);
    expect((await send(t, 'POST', '/api/v1/dashboards/shop/ops/pin', pat, { kind: 'goals' })).status).toBe(403);
    expect((await send(t, 'POST', '/api/v1/dashboards', pat, { name: 'Sneak', workspace: 'shop' })).status).toBe(403);
    const write = (await (await agent(t, pat)).attempt('vantage_write', { writes: [{ address: 'shop/dashboards/ops', text: 'name: Mine now\nwidgets: []\n' }] })).text;
    expect(write).toContain('only the owner of Shop changes its dashboards');
    expect((await pageModel(t, '/w/shop/dashboards/ops', ada, 'room')).view).toMatchObject({ canMake: true, board: { canEdit: true } });
    // The pin menu lists only what the reader changes, each with what it already pins.
    expect((await send(t, 'POST', `/api/v1/dashboards/${patHome}/mine/pin`, pat, { kind: 'item', ref: 'SW-1' })).status).toBe(200);
    expect(((await send(t, 'GET', '/api/v1/dashboards', pat)).body['dashboards'] as { ref: string; pins: string[] }[]).map((d) => [d.ref, d.pins])).toEqual([[`${patHome}/mine`, ['item:SW-1']]]);
    // A copy is the member's own, theirs to change.
    const copy = await send(t, 'POST', '/api/v1/dashboards/shop/ops/copy', pat);
    expect(copy.body).toMatchObject({ status: 'created', workspace: patHome, slug: 'ops' });
    expect((await pageModel(t, copy.body['href'] as string, pat, 'dashboard')).view.board).toMatchObject({ canEdit: true, name: 'Ops' });
    // Hidden, it leaves the tabs and waits to be shown again.
    await send(t, 'PUT', '/api/v1/me/prefs', pat, { 'dashboards.hidden': ['shop/ops'] });
    const after = (await pageModel(t, '/', pat, 'today')).view.tabs;
    expect(after.shared).toEqual([]);
    expect(after.hidden.map((x) => x.ref)).toEqual(['shop/ops']);
    expect(after.own.map((x) => x.name)).toEqual(['Mine', 'Ops']);
  });

  test("a space opens on its Overview, laid out by the hub until its owner saves it; every member reads the owner's layout, and it never takes a tab beside Today", async () => {
    const { t, ada, pat } = await seeded();
    await send(t, 'POST', '/api/v1/dashboards', ada, { name: 'Ops', workspace: 'shop' });
    const hub = (await pageModel(t, '/w/shop', pat, 'room')).view.board;
    expect([hub.overview, hub.hub, hub.canEdit, hub.widgets.map((w) => w.kind)]).toEqual([true, true, false, ['space-moves', 'space-pulse', 'space-next', 'space-under', 'space-decided', 'space-docs', 'space-health', 'space-start']]);
    // A new dashboard named Overview never takes the Overview's slug.
    expect((await send(t, 'POST', '/api/v1/dashboards', ada, { name: 'Overview', workspace: 'shop' })).body['slug']).toBe('overview-2');
    const saved = await send(t, 'PUT', '/api/v1/dashboards/shop/overview', ada, { name: 'Renamed', widgets: [{ kind: 'space-docs', size: 'm' }, { kind: 'space-health', size: 'l', ref: 'shop' }], version: hub.version });
    expect(saved.body['status']).toBe('created');
    const mine = (await pageModel(t, '/w/shop', pat, 'room')).view.board;
    expect([mine.name, mine.hub, mine.widgets.map((w) => [w.kind, w.size])]).toEqual(['Overview', undefined, [['space-docs', 'm'], ['space-health', 'l']]]);
    expect(mine.widgets[1]).toMatchObject({ data: { space: { slug: 'shop', name: 'Shop' } } });
    expect((await (await agent(t, ada)).call('vantage_outline', { address: 'shop/dashboards' })).split('\n')[1]).toContain('shop/dashboards/overview: Overview, 2 widgets');
    expect((await pageModel(t, '/', pat, 'today')).view.tabs.shared.map((x) => x.ref)).toEqual(['shop/ops', 'shop/overview-2']);
    // Removing it gives the space the hub's layout back.
    await send(t, 'DELETE', '/api/v1/dashboards/shop/overview', ada);
    expect((await pageModel(t, '/w/shop', ada, 'room')).view.board.hub).toBe(true);
  });

  test('pin adds a widget at the end once; a new dashboard can start from a pin', async () => {
    const { t, pat, patHome } = await seeded();
    await send(t, 'POST', '/api/v1/dashboards', pat, { name: 'Watch', widgets: [{ kind: 'goals' }] });
    const pinned = await send(t, 'POST', `/api/v1/dashboards/${patHome}/watch/pin`, pat, { kind: 'item', ref: 'SW-3' });
    expect(pinned.body['status']).toBe('saved');
    expect((await send(t, 'POST', `/api/v1/dashboards/${patHome}/watch/pin`, pat, { kind: 'item', ref: 'sw-3' })).body['status']).toBe('unchanged');
    await send(t, 'POST', `/api/v1/dashboards/${patHome}/watch/pin`, pat, { kind: 'program', ref: 'beacon' });
    const page = await pageModel(t, `/dashboard/${patHome}/watch`, pat, 'dashboard');
    expect(page.view.board.widgets.map((w) => [w.kind, w.ref ?? ''])).toEqual([
      ['goals', ''],
      ['item', 'SW-3'],
      ['program', 'beacon'],
    ]);
    expect(page.view.board.widgets[2]).toMatchObject({ data: { missing: 'program beacon is not one this hub knows' } });
  });

  test('the five verbs read, outline, patch, and remove a dashboard; a document cannot take its address', async () => {
    const { t, pat, patHome } = await seeded();
    const a = await agent(t, pat);
    const made = await a.call('vantage_write', { writes: [{ address: `${patHome}/dashboards/team`, text: 'name: Team\nwidgets:\n  - kind: agents\n    size: s\n  - kind: shipped\n' }] });
    expect(made).toContain(`made ${patHome}/dashboards/team`);
    expect(await a.call('vantage_outline', { address: `${patHome}/dashboards` })).toContain(`${patHome}/dashboards/team: Team, 2 widgets`);
    await a.call('vantage_patch', { edits: [{ address: `${patHome}/dashboards/team`, old: 'kind: agents\n    size: s', new: 'kind: agents\n    size: m' }] });
    const outline = await a.call('vantage_outline', { address: `${patHome}/dashboards/team` });
    expect(outline).toContain('1. agents (m): Your agents, Each run since yesterday');
    expect(outline).toContain('2. shipped (m): Shipped today');
    const bad = await a.attempt('vantage_write', { writes: [{ address: `${patHome}/dashboards/team`, text: 'name: Team\nwidgets:\n  - kind: weather\n' }] });
    expect(bad.text).toContain('guide#dashboards');
    await a.call('vantage_write', { writes: [{ address: `${patHome}/dashboards/team`, text: '' }] });
    expect((await a.attempt('vantage_read', { address: `${patHome}/dashboards/team` })).isError).toBe(true);
    const doc = (await a.attempt('vantage_write', { writes: [{ address: `${patHome}/dashboards`, text: SAMPLE_YAML }] })).text;
    expect(doc).toContain(`a dashboard is written at ${patHome}/dashboards/<slug>, the tab it shows as (guide#dashboards)`);
  });
});
