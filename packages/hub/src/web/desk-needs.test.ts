/** A Desk card asks for what its act needs (VANR-392): read from the move's `needs` in the kind, so no button can only fail. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { setScopeSetting } from '../scopes/setting.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import type { DeskModel } from './desk-model.ts';
import { missingOf, needsBatch, type StageView } from './desk-stage-model.ts';

const KINDS = [
  'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n',
  'title: Shop stands\nkind: { prefix: ST, name: Shop stands, lifecycle: life }\nviews:\n  - id: life\n    kind: lifecycle\n    title: How a stand moves\n    states:\n      - { id: open, text: Open, class: not-started }\n      - { id: placed, text: Placed, class: in-progress }\n      - { id: closed, text: Closed, class: done }\n    moves:\n      - { from: open, to: placed, label: place, who: [owner], needs: [scope] }\n      - { from: placed, to: closed, label: close, who: [owner] }\n',
];
const scope = (id: string) => ({ id, name: id, kind: 'team', facets: [], profile: {}, topics: {} });

async function seeded(origin: 'hub' | 'catalog' = 'hub') {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  if (origin === 'catalog') await setScopeSetting(t.ctx.db, ada.principal.orgId, { source: 'catalog', catalog: { connector: 'platform/catalog', kinds: ['team'], steward: {}, facets: 'facets', addresses: ['email'], gitIdentities: ['git'], groups: {}, groupClaim: 'name', serves: {} }, profile: ['description'] });
  await replaceScopes(t.ctx.db, ada.principal.orgId, origin, [scope('payments'), scope('checkout')]);
  if (origin === 'hub') await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'checkout');
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const desk = async (path: string): Promise<DeskModel> => {
    const m = (await (await t.app.request(path, { headers: { ...browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk') throw new Error(`${path} drew ${m.view.kind}`);
    return m.view;
  };
  const stage = async (row: string): Promise<StageView> => {
    const at = (await desk(`/?open=${encodeURIComponent(row)}`)).stage;
    if (!('stage' in at)) throw new Error(`${row} has no stage`);
    return at.stage;
  };
  const card = async (key: string) => (await call('GET', `/items/${key}`))['card'] as { state: string; labels: Record<string, unknown>; scope?: string; owner?: string };
  return { t, browser, call, desk, stage, card };
}

describe('a card that asks for what its act needs', () => {
  test('a request that waits on triage reaches no Desk, and no card offers triage: no space has the triage agent', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me', labels: { size: 'medium' } });
    expect((await s.desk('/')).desk.rows.map((r) => r.id)).not.toContain('item:REQ-1');
    // Moved on by hand, it is a request like any item: its card offers what its line names, each with what it needs.
    await s.call('POST', '/items/REQ-1/move', { to: 'triaged' });
    const row = (await s.desk('/')).desk.rows.find((r) => r.id === 'item:REQ-1')!;
    expect(row.lane).toBe('decide');
    // Its line names the move on, the act the card leads with, never a duplicate or a decline.
    expect(row.where).toEndWith('your turn: accept');
    const st = await s.stage('item:REQ-1');
    expect(st.acts.map((a) => a.label)).toEqual(['Accept', 'Duplicate', 'Decline']);
    expect(st.acts.flatMap((a) => a.needs?.inputs.map((i) => [i.need, i.kind]) ?? [])).toEqual([['link:duplicates', 'link']]);
    const duplicate = st.acts[1]!;
    expect(missingOf(duplicate, {}).inputs).toEqual(['A duplicates link, by key']);
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed', owner: 'me' });
    const vals = { 'link:duplicates': 'REQ-2' };
    expect(missingOf(duplicate, vals)).toEqual({ inputs: [], elsewhere: [] });
    const r = await s.t.json('/api/v1/items/batch', { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(needsBatch(duplicate, 'REQ-1', '', vals, 'k1')) });
    expect((r.body['results'] as { status: string }[]).map((x) => x.status)).not.toContain('refused');
    expect((await s.card('REQ-1')).state).toBe('duplicate');
  });

  test("a shaping item its owner asked for, where the lane allows self approval: approve waits on the owner's yes, and a move on is never a send back", async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'SB', title: 'Cache the prices', owner: 'me' });
    await s.call('POST', '/items/SB-1/move', { to: 'shaping' });
    const row = (await s.desk('/')).desk.rows.find((r) => r.id === 'item:SB-1')!;
    expect(row.lane).toBe('approve');
    const st = await s.stage('item:SB-1');
    expect(st.acts.map((a) => [a.label, a.body['to']])).toEqual([
      ['Approve', 'ready'],
      ['Decline', 'declined'],
    ]);
    // Approve needs a size the card can set, and a Done when list only the item's page can give.
    const approve = st.acts[0]!;
    expect(approve.needs?.inputs.map((i) => i.need)).toEqual(['label:size']);
    expect(approve.needs?.elsewhere).toEqual(['a Done when list, written on its page']);
    expect(missingOf(approve, { 'label:size': 'small' }).elsewhere).toHaveLength(1);
  });
  test('where the scopes come from the catalog, a move that needs a scope offers those scopes', async () => {
    const s = await seeded('catalog');
    await s.call('PUT', '/items', { kind: 'ST', title: 'A stand by the door', owner: 'me' });
    const place = (await s.stage('item:ST-1')).acts[0]!;
    expect(place.needs?.inputs.map((i) => i.need)).toEqual(['scope']);
    const scopes = place.needs!.inputs[0]!;
    expect(scopes.kind === 'scope' ? scopes.options.map((o) => o.value).sort() : []).toEqual(['checkout', 'payments']);
  });
});
