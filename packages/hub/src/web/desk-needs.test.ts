/** A Desk card asks for what its act needs (VANR-392): read from the move's `needs` in the kind, so no button can only fail. */
import { describe, expect, test } from 'bun:test';
import { pageModel, world } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { missingOf, needsBatch, nextStep, type StageView } from './desk-stage-model.ts';

const KINDS = [
  'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n',
  'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n',
  'title: Shop fittings\nkind: { prefix: SF, name: Shop fittings, base: agentic-work, closed: true }\nviews: []\n',
  'title: Shop stands\nkind: { prefix: ST, name: Shop stands, lifecycle: life }\nviews:\n  - id: life\n    kind: lifecycle\n    title: How a stand moves\n    states:\n      - { id: open, text: Open, class: not-started }\n      - { id: placed, text: Placed, class: in-progress }\n      - { id: closed, text: Closed, class: done }\n    moves:\n      - { from: open, to: placed, label: place, who: [owner], needs: [scope] }\n      - { from: placed, to: closed, label: close, who: [owner] }\n',
  'title: Shop signs\nkind: { prefix: SG, name: Shop signs, lifecycle: life }\nviews:\n  - id: life\n    kind: lifecycle\n    title: How a sign moves\n    states:\n      - { id: drawn, text: Drawn, class: not-started }\n      - { id: hung, text: Hung, class: done }\n      - { id: binned, text: Binned, class: parked }\n    moves:\n      - { from: drawn, to: hung, label: hang, who: [owner], needs: [owner, revision] }\n      - { from: drawn, to: binned, label: bin, who: [owner] }\n',
];
const scope = (id: string) => ({ id, name: id, kind: 'team', facets: [], profile: {}, topics: {} });

const BROWSER = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };

/** Ada's space under the checkout team, holding a request, a build, a stand, and a sign kind, and no item yet. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments'), scope('checkout')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'checkout');
  return { ada: ada.headers };
});

async function seeded() {
  const t = await shop();
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...t.made.ada }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const desk = async (path: string) => (await pageModel(t, path, BROWSER, 'desk')).view;
  const stage = async (row: string): Promise<StageView> => {
    const at = (await desk(`/inbox?open=${encodeURIComponent(row)}`)).stage;
    if (!('stage' in at)) throw new Error(`${row} has no stage`);
    return at.stage;
  };
  /** Sends what the card sends when its act is pressed with these values. */
  const press = async (act: StageView['acts'][number], key: string, vals: Record<string, string>) => ((await t.json('/api/v1/items/batch', { method: 'POST', headers: { ...BROWSER, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(needsBatch(act, key, '', vals, 'k1')) })).body['results'] as { status: string }[]).filter((x) => x.status === 'refused');
  const card = async (key: string) => (await call('GET', `/items/${key}`))['card'] as { state: string };
  return { t, call, desk, stage, press, card };
}

describe('a card that asks for what its act needs, so no button can only fail', () => {
  test('a request: no act names triage, and a move that needs a link asks for it and lands in one press (VAN-3134)', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A price feed for the shop', owner: 'me' });
    await s.call('PUT', '/items', { kind: 'REQ', title: 'A daily price feed', owner: 'me' });
    expect((await s.desk('/inbox')).desk.rows.find((r) => r.id === 'item:ADA-2')?.lane).toBe('decide');
    const st = await s.stage('item:ADA-2');
    expect(st.acts.map((a) => a.label)).toEqual(['Accept', 'Resolve', 'Duplicate', 'Decline']);
    // Accepting asks for the work it becomes, offered as new work of a kind that holds work (VAN-3155).
    const work = st.acts[0]!.needs?.inputs.find((i) => i.need === 'work');
    expect(work && 'kinds' in work ? work.kinds.map((k) => k.name) : []).toEqual(['Shop builds']);
    // A list its owner closed is offered nowhere, and takes nothing new.
    expect((await s.t.json('/api/v1/items', { method: 'PUT', headers: { 'idempotency-key': 'closed', ...s.t.made.ada }, body: JSON.stringify({ kind: 'SF', title: 'One more shelf' }) })).body['error']).toContain('closed');
    const dup = st.acts[2]!;
    expect(dup.needs?.inputs.map((i) => i.need)).toEqual(['link:duplicates']);
    expect(missingOf(dup, {}).inputs).toEqual(['The item it repeats']);
    const vals = { 'link:duplicates': 'ADA-1' };
    expect(missingOf(dup, vals)).toEqual({ inputs: [], elsewhere: [] });
    expect(await s.press(dup, 'ADA-2', vals)).toEqual([]);
    expect((await s.card('ADA-2')).state).toBe('duplicate');
  });

  test("a shaping item's Approve asks for its size and Done when list, and one press writes the list into its body and approves it", async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'SB', title: 'Cache the prices', owner: 'me', body: 'Prices load from one cache.\n\nDone when the cache answers.' });
    await s.call('POST', '/items/ADA-1/move', { to: 'shaping' });
    const st = await s.stage('item:ADA-1');
    expect(st.acts.map((a) => [a.label, a.body['to']])).toEqual([['Approve', 'ready']]);
    const approve = st.acts[0]!;
    expect([approve.needs?.inputs.map((i) => i.need), approve.needs?.elsewhere]).toEqual([['criteria', 'label:size'], []]);
    // The list starts from what its body says done is.
    expect(approve.needs?.inputs[0]?.suggested?.value).toBe('The cache answers');
    expect(await s.press(approve, 'ADA-1', { 'label:size': 'small', criteria: 'The cache answers\n- A price change shows within a minute' })).toEqual([]);
    expect((await s.card('ADA-1')).state).toBe('ready');
    expect((await s.call('GET', '/items/ADA-1?fields=body'))['body']).toBe('Prices load from one cache.\n\nDone when the cache answers.\n\n## Done when\n\n- The cache answers\n- A price change shows within a minute\n');
  });

  test('a move that waits on what only its page gives names its fix, and the card leads with it (VANW-1492)', async () => {
    const s = await seeded();
    await s.call('PUT', '/items', { kind: 'SG', title: 'A sign by the till', owner: 'me' });
    const st = await s.stage('item:ADA-1');
    const hang = st.acts.find((a) => a.body['to'] === 'hung')!;
    expect([hang.needs?.elsewhere.map((e) => [e.need, e.fix]), hang.needs?.met]).toEqual([[['revision', 'Name the version']], ['an owner']]);
    expect(nextStep(st)).toEqual({ ask: 'Before you hang: name the version', first: { act: hang, need: hang.needs!.elsewhere[0]! } });
  });
});
