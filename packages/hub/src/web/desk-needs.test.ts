/** A Desk card asks for what its act needs (VANR-392): read from the move's `needs` in the kind, so no button can only fail. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { setScopeSetting } from '../scopes/setting.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import type { DeskModel } from './desk-model.ts';
import { missingOf, needsBatch, nextStep, type StageView } from './desk-stage-model.ts';

const KINDS = [
  'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n',
  'title: Shop stands\nkind: { prefix: ST, name: Shop stands, lifecycle: life }\nviews:\n  - id: life\n    kind: lifecycle\n    title: How a stand moves\n    states:\n      - { id: open, text: Open, class: not-started }\n      - { id: placed, text: Placed, class: in-progress }\n      - { id: closed, text: Closed, class: done }\n    moves:\n      - { from: open, to: placed, label: place, who: [owner], needs: [scope] }\n      - { from: placed, to: closed, label: close, who: [owner] }\n',
  'title: Shop signs\nkind: { prefix: SG, name: Shop signs, lifecycle: life }\nviews:\n  - id: life\n    kind: lifecycle\n    title: How a sign moves\n    states:\n      - { id: drawn, text: Drawn, class: not-started }\n      - { id: hung, text: Hung, class: done }\n      - { id: binned, text: Binned, class: parked }\n    moves:\n      - { from: drawn, to: hung, label: hang, who: [owner], needs: [owner, revision] }\n      - { from: drawn, to: binned, label: bin, who: [owner] }\n',
];
const scope = (id: string) => ({ id, name: id, kind: 'team', facets: [], profile: {}, topics: {} });

async function seeded(origin: 'hub' | 'catalog' = 'hub') {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  if (origin === 'catalog') await setScopeSetting(t.ctx.db, ada.principal.orgId, { source: 'catalog', catalog: { connector: 'platform/catalog', kinds: ['team'], steward: {}, facets: 'facets', addresses: ['email'], gitIdentities: ['git'], groups: {}, groupClaim: 'name', members: {}, serves: {} }, profile: ['description'] });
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
    const at = (await desk(`/inbox?open=${encodeURIComponent(row)}`)).stage;
    if (!('stage' in at)) throw new Error(`${row} has no stage`);
    return at.stage;
  };
  const card = async (key: string) => (await call('GET', `/items/${key}`))['card'] as { state: string; labels: Record<string, unknown>; scope?: string; owner?: string };
  return { t, browser, call, desk, stage, card };
}

describe('a card that asks for what its act needs', () => {
  test('a request in a space with no triage agent: no act names triage, and a move that needs a link asks for it and lands in one press (VAN-3134)', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' });
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A daily price feed', owner: 'me' });
    const row = (await s.desk('/inbox')).desk.rows.find((r) => r.id === 'item:ADA-2')!;
    // Its moves are decisions, never approvals.
    expect(row.lane).toBe('decide');
    const st = await s.stage('item:ADA-2');
    // Every move the line names is an act on the card, none is triage, and the move on leads. Its asker decides it, so it asks nobody.
    expect(st.acts.map((a) => a.label)).toEqual(['Accept', 'Duplicate', 'Decline']);
    const dup = st.acts[1]!;
    expect(dup.needs?.inputs.map((i) => i.need)).toEqual(['link:duplicates']);
    // Nothing filled in: the act waits and says on what.
    expect(missingOf(dup, {}).inputs).toEqual(['The item it repeats']);
    const vals = { 'link:duplicates': 'ADA-1' };
    expect(missingOf(dup, vals)).toEqual({ inputs: [], elsewhere: [] });
    const r = await s.t.json('/api/v1/items/batch', { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(needsBatch(dup, 'ADA-2', '', vals, 'k1')) });
    expect((r.body['results'] as { status: string }[]).map((x) => x.status)).not.toContain('refused');
    expect((await s.card('ADA-2')).state).toBe('duplicate');
  });

  test("a shaping item its owner asked for, where the lane allows self approval: approve waits on the owner's yes, and a move on is never a send back", async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'SB', title: 'Cache the prices', owner: 'me', body: 'Prices load from one cache.\n\nDone when the cache answers.' });
    await s.call('POST', '/items/ADA-1/move', { to: 'shaping' });
    const row = (await s.desk('/inbox')).desk.rows.find((r) => r.id === 'item:ADA-1')!;
    expect(row.lane).toBe('approve');
    const st = await s.stage('item:ADA-1');
    expect(st.acts.map((a) => [a.label, a.body['to']])).toEqual([
      ['Approve', 'ready'],
      ['Decline', 'declined'],
    ]);
    // Approve needs a size and a Done when list, both on the card: the list starts from what its body says done is.
    const approve = st.acts[0]!;
    expect(approve.needs?.inputs.map((i) => i.need)).toEqual(['criteria', 'label:size']);
    expect(approve.needs?.elsewhere).toEqual([]);
    expect(approve.needs?.inputs[0]?.suggested?.value).toBe('The cache answers');
    expect(nextStep(st).ask).toBe(st.ask);
    // One press writes the list into its body and approves it.
    const vals = { 'label:size': 'small', criteria: 'The cache answers\n- A price change shows within a minute' };
    expect(missingOf(approve, vals)).toEqual({ inputs: [], elsewhere: [] });
    const r = await s.t.json('/api/v1/items/batch', { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(needsBatch(approve, 'ADA-1', '', vals, 'k1')) });
    expect((r.body['results'] as { status: string; line: string }[]).filter((x) => x.status === 'refused')).toEqual([]);
    expect((await s.card('ADA-1')).state).toBe('ready');
    expect((await s.call('GET', '/items/ADA-1?fields=body'))['body']).toBe('Prices load from one cache.\n\nDone when the cache answers.\n\n## Done when\n\n- The cache answers\n- A price change shows within a minute\n');
  });

  test('a move that waits on what only its page gives names its fix, says what it has, and the card leads with the fix (VANW-1492)', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'SG', title: 'A sign by the till', owner: 'me' });
    const st = await s.stage('item:ADA-1');
    const hang = st.acts.find((a) => a.body['to'] === 'hung')!;
    expect(hang.needs?.elsewhere.map((e) => [e.need, e.fix])).toEqual([['revision', 'Name the version']]);
    expect(hang.needs?.met).toEqual(['an owner']);
    expect(nextStep(st)).toEqual({ ask: 'Before you hang: name the version', first: { act: hang, need: hang.needs!.elsewhere[0]! } });
  });
  test('where the scopes come from the catalog, a move that needs a scope offers those scopes', async () => {
    const s = await seeded('catalog');
    await s.call('PUT', '/items', { kind: 'ST', title: 'A stand by the door', owner: 'me' });
    const place = (await s.stage('item:ADA-1')).acts[0]!;
    expect(place.needs?.inputs.map((i) => i.need)).toEqual(['scope']);
    const scopes = place.needs!.inputs[0]!;
    expect(scopes.kind === 'scope' ? scopes.options.map((o) => o.value).sort() : []).toEqual(['checkout', 'payments']);
  });
});
