/** The Desk is home: each row opens its stage, and each act on the stage or the Floor writes through the hub's own API (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { runHistory } from '../desk/history.ts';
import { PAGE_HEADER } from './app-paths.ts';
import type { PageModel } from './app-page.ts';
import { lookOf, type DeskModel } from './desk-model.ts';
import { actBody, noteLabel, type Act, type StageView } from './desk-stage-model.ts';
import { todayAsks } from './today-model.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];

const PROPOSAL = 'Split the cache work.\n\n```proposal\nreason: The cache work is too large for one pass.\nevidence: [ADA-1#history]\nchanges:\n  - { id: c1, do: create, kind: SW, title: Warm the cache }\n  - { id: c2, do: create, kind: SW, title: Expire the cache }\n```\n';

/** The rows a Desk lists, in order. */
const ids = (d: DeskModel): string[] => d.desk.rows.map((r) => r.id);

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
  const call = async (headers: Record<string, string>, method: string, path: string, body?: unknown) => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  // A question Bob asks Ada on her item, a proposal Bob makes for her to accept, and a record Bob proposes for her to rule on.
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Cache the prices', owner: 'ada@example.com' });
  await call(bob.headers, 'POST', '/items/ADA-1/hold', { person: 'me' });
  await call(bob.headers, 'POST', '/items/ADA-1/move', { to: 'doing' });
  await call(bob.headers, 'POST', '/items/ADA-1/move', { ask: 'Should the cache live a week?', header: 'A question', why: 'The work waits on it.', words: true });
  await call(bob.headers, 'PUT', '/items', { kind: 'PROP', title: 'Split the cache work', owner: 'ada@example.com', body: PROPOSAL });
  await call(ada.headers, 'POST', `/workspaces/${ws.slug}/registries`, { prefix: 'SHOP', name: 'Shop decisions' });
  await call(bob.headers, 'POST', '/registries/SHOP/decisions', { title: 'Prices are cached', status: 'proposed', category: 3, decidedOn: '2026-11-20', context: 'Why.', decision: 'Prices are cached for a day.', consequences: 'What follows.', position: { line: 'Prices are cached for a day', binding: 'must', binds: ['systems'] } });
  // An agent of Ada's at work on an item of hers.
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Read through the cache', owner: 'ada@example.com' });
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'vantage on laptop-1', agentId: agent.id });
  const run = { authorization: `Bearer ${plaintext}`, 'x-vantage-run': 'run-1' };
  await call(run, 'POST', '/items/ADA-3/hold', { claim: 60 });
  await call(run, 'POST', '/items/ADA-3/move', { to: 'doing' });
  await call(run, 'POST', '/runs/beat', {});
  /** The Desk's model at an address, as the app asks for it. */
  const desk = async (path: string, headers: Record<string, string> = browser): Promise<DeskModel> => {
    const m = (await (await t.app.request(path, { headers: { ...headers, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (m.view.kind !== 'desk') throw new Error(`${path} drew ${m.view.kind}`);
    return m.view;
  };
  /** A row's stage, or undefined when it no longer waits. */
  const stage = async (row: string): Promise<StageView | undefined> => {
    const at = (await desk(`/inbox?open=${encodeURIComponent(row)}`)).stage;
    return 'stage' in at ? at.stage : undefined;
  };
  /** Sends an act as the stage does: its body, the note in its field, and the ticked parts. */
  const send = async (a: Act, note = '', ticked: readonly string[] = [], all = 0) => t.json(a.api, { method: 'POST', headers: { ...browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(actBody(a, note, ticked, all)) });
  return { t, ada, browser, desk, stage, send, run, call };
}

describe('the Inbox', () => {
  test('is home: the queue by what the reader must do, the first row on the stage, the Floor beside it', async () => {
    const s = await seeded();
    const home = await s.desk('/inbox');
    expect(home).toMatchObject({ tab: 'needs', view: 'inbox' });
    expect(home.desk.counts.all).toBe(3);
    // Approve, then Answer, then Decide (VAN-5024).
    expect(ids(home)).toEqual(['item:ADA-2', 'item:ADA-1', 'record:SHOP-3001']);
    expect(home.desk.rows[0]!.lane).toBe('approve');
    // The first row is open on the stage, drawn on what it changes.
    expect(home.open).toBe('item:ADA-2');
    const st = 'stage' in home.stage ? home.stage.stage : undefined;
    expect(st?.form === 'proposal' ? st.cards.map((c) => c.title) : []).toContain('Warm the cache');
    // The Floor shows the agent at work, which may be steered and stopped.
    expect(home.floor.working).toMatchObject([{ id: 'run-1', claimed: true, agent: { name: 'vantage', host: 'laptop-1' }, item: { key: 'ADA-3' } }]);
    // A tab narrows the queue; an old address lands on the Desk.
    const answer = await s.desk('/inbox?tab=answer');
    expect(answer).toMatchObject({ tab: 'needs', lane: 'answer' });
    expect(answer.desk.rows.filter((r) => r.lane === 'answer').map((r) => r.id)).toEqual(['item:ADA-1']);
    for (const [from, to] of [['/work', '/mine'], ['/?show=mentions', '/inbox?tab=mentioned']] as const) {
      const r = await s.t.app.request(from, { headers: s.browser });
      expect(r.status).toBe(301);
      expect(r.headers.get('location')).toBe(to);
    }
  });

  test('is the Inbox at its own address: the tab an old Inbox link names, the view the reader keeps, and the asks alone in its count', async () => {
    const s = await seeded();
    const inbox = await s.desk('/inbox');
    expect(inbox).toMatchObject({ tab: 'needs', view: 'inbox', upkeep: [] });
    // Home is Today now (VAN-5044 point 1): its asks are the Inbox's, heaviest first, and an old Desk address opens the Inbox.
    const home = (await (await s.t.app.request('/', { headers: { ...s.browser, [PAGE_HEADER]: '1' } })).json()) as PageModel;
    if (home.view.kind !== 'today') throw new Error(`the home page drew ${home.view.kind}`);
    expect(home.view.counts.asks).toBe(3);
    expect(todayAsks(home.view).map((a) => a.row.id).sort()).toEqual(ids(inbox).sort());
    const old = await s.t.app.request('/?tab=answer&open=item%3AADA-1', { headers: s.browser });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/inbox?tab=answer&open=item%3AADA-1']);
    expect(await s.desk('/inbox?tab=check')).toMatchObject({ tab: 'upkeep' });
    expect(await s.desk('/inbox?tab=mentioned')).toMatchObject({ tab: 'updates' });
    // Updates opens no card of its own; the panel's parts show there.
    expect((await s.desk('/inbox?tab=updates')).open).toBeUndefined();
    await s.call(s.ada.headers, 'PUT', '/me/prefs', { 'inbox.view': 'focus' });
    expect((await s.desk('/inbox')).view).toBe('focus');
    expect((await s.desk('/inbox?view=list')).view).toBe('list');
    const r = await s.t.app.request('/inbox', { headers: { ...s.browser, [PAGE_HEADER]: '1' } });
    expect(((await r.json()) as PageModel).title).toBe('Inbox (3)');
  });

  test('names the agent that asked and let go as stopped, and says what answering frees', async () => {
    const s = await seeded();
    // The agent asks on ADA-3, then lets go (its claim opened the walk-in order ADA-4); ADA-5 waits on ADA-3.
    await s.call(s.run, 'POST', '/items/ADA-3/move', { ask: 'The mail tools failed. Should I try again?', header: 'A question', why: 'The work waits on it.', words: true });
    await s.call(s.run, 'POST', '/items/ADA-3/notes', { text: 'What is left: save the draft.' });
    await s.call(s.run, 'POST', '/items/ADA-3/release', {});
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Send the reply', owner: 'ada@example.com' });
    await s.call(s.ada.headers, 'POST', '/items/ADA-5/links', { rel: 'waits-on', target: 'ADA-3' });
    const home = await s.desk('/inbox?tab=answer');
    const answers = home.desk.rows.filter((r) => r.lane === 'answer');
    // The heavier question comes first in its lane.
    expect(answers.map((r) => r.id)).toEqual(['item:ADA-3', 'item:ADA-1']);
    const row = answers[0]!;
    expect(lookOf(row)).toMatchObject({ tone: 'red', word: 'Stopped' });
    expect(row.who).toMatchObject({ kind: 'agent', name: 'vantage on laptop-1' });
    expect(row.form === 'question' ? row.asks : '').toContain('The mail tools failed.');
    expect(row.weight.frees).toBe(1);
    const st = await s.stage('item:ADA-3');
    if (st?.form !== 'question') throw new Error('not a question');
    expect(st.row.agent).toBe('stopped');
    expect(st.note?.prose.html).toContain('What is left: save the draft.');
    expect(st.row.weight.freed.map((f) => f.title)).toEqual(['Send the reply']);
  });

  test('accepts a record from its stage', async () => {
    const s = await seeded();
    const acts = (await s.stage('record:SHOP-3001'))!.acts;
    expect(acts.map((a) => [a.api, a.note, a.needsNote ?? false])).toEqual([['/api/v1/decisions/SHOP-3001/rule', 'note', false], ['/api/v1/decisions/SHOP-3001/rule', 'decline', true]]);
    expect((await s.send(acts[0]!)).status).toBe(200);
    expect(((await s.t.json('/api/v1/decisions/SHOP-3001', { headers: s.ada.headers })).body['decision'] as { status: string }).status).toBe('accepted');
    expect(ids(await s.desk('/inbox'))).not.toContain('record:SHOP-3001');
  });

  test('answers a question, which clears it and leaves the item where it was (VAN-3137)', async () => {
    const s = await seeded();
    const st = (await s.stage('item:ADA-1'))!;
    // The stage hands the chat's question card the question as it was asked, and where its answer goes (VAN-3142).
    if (st.form !== 'question') throw new Error('not a question');
    expect(st.card).toMatchObject({ header: 'A question', why: 'The work waits on it.', text: 'Should the cache live a week?', choices: [], multi: false, api: '/api/v1/items/ADA-1/answer' });
    expect(st.acts).toEqual([]);
    expect((await s.t.json(st.card.api, { method: 'POST', headers: { ...s.browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ question: st.card.id, text: 'A day is enough.' }) })).status).toBe(200);
    const item = (await s.t.json('/api/v1/items/ADA-1', { headers: s.ada.headers })).body['card'] as { state: string };
    expect(item.state).toBe('doing');
    expect(ids(await s.desk('/inbox'))).not.toContain('item:ADA-1');
  });

  test('accepts the ticked parts of a proposal', async () => {
    const s = await seeded();
    const st = (await s.stage('item:ADA-2'))!;
    if (st.form !== 'proposal') throw new Error('not a proposal');
    expect(st.cards.map((c) => c.id)).toEqual(['c1', 'c2']);
    const approve = st.acts.find((a) => a.ticks)!;
    expect(approve).toMatchObject({ api: '/api/v1/items/ADA-2/move', ticks: 'accept' });
    expect((await s.send(approve, '', ['c1'], 2)).status).toBe(200);
    const made = (await s.t.json('/api/v1/items?kind=SW', { headers: s.ada.headers })).body['rows'] as { title: string }[];
    expect(made.map((r) => r.title)).toContain('Warm the cache');
    expect(made.map((r) => r.title)).not.toContain('Expire the cache');
  });

  test('a plan change already true leaves the Inbox on its own, and a stale one is approved as it reads now (VAN-3177)', async () => {
    const s = await seeded();
    const link = (remove: boolean) => s.t.json('/api/v1/items/ADA-1/links', { method: 'POST', headers: { ...s.ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ rel: 'relates', target: 'ADA-3', ...(remove ? { remove } : {}) }) });
    const relate = 'Relate them.\n\n```proposal\nreason: They share the cache.\nevidence: []\nchanges:\n  - { id: c1, do: link, item: ADA-1, rel: relates, target: ADA-3 }\n```\n';
    const bob = await s.t.bearer('bob');
    const file = async () => (await s.t.json('/api/v1/items', { method: 'PUT', headers: { ...bob.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ kind: 'PROP', title: 'Relate the cache work', owner: 'ada@example.com', body: relate }) })).body['key'] as string;
    // Ada makes the change by hand: the proposal is withdrawn in the same write and leaves her Desk.
    const first = await file();
    expect(ids(await s.desk('/inbox'))).toContain(`item:${first}`);
    expect(((await link(false)).body['line'] as string)).toContain(`${first} withdrawn, every change it makes is already so`);
    expect(ids(await s.desk('/inbox'))).not.toContain(`item:${first}`);
    // The link it reads moves after the next one is made: it is stale, and the card approves it as it reads now.
    const second = await file();
    await link(true);
    const st = (await s.stage(`item:${second}`))!;
    if (st.form !== 'proposal') throw new Error('not a proposal');
    expect(st.stale).toEqual(['ADA-1']);
    const approve = st.acts.find((a) => a.ticks)!;
    expect(approve.label).toBe('Approve as it reads now');
    expect((await s.send(approve, '', ['c1'], 1)).status).toBe(200);
    expect(((await s.t.json(`/api/v1/items/${second}`, { headers: s.ada.headers })).body['card'] as { state: string }).state).toBe('accepted');
    expect(((await link(false)).body['line'] as string)).toContain('unchanged');
  });

  test('stops an agent from the Floor', async () => {
    const s = await seeded();
    // The card's Stop posts to the run's own route.
    const r = await s.t.json('/api/v1/runs/run-1/stop', { method: 'POST', headers: s.browser });
    expect(r.status).toBe(200);
    const after = await s.desk('/inbox');
    expect(after.floor.working).toEqual([]);
    expect(after.floor.stopped).toMatchObject([{ id: 'run-1', state: 'stopped', claimed: false }]);
  });

  test('says nothing waits when nothing does', async () => {
    const s = await seeded();
    const quiet = await s.t.bearer('cy');
    const own = ((await s.t.json('/api/v1/workspaces', { headers: quiet.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await s.t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: quiet.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) })).status).toBe(201);
    const home = await s.desk('/inbox', quiet.headers);
    expect(home.desk.counts.all).toBe(0);
    expect(home.stage).toEqual({ empty: true, gone: false });
  });

  test('says how an item got here: the run that acted on it, its steps, time, and spend', async () => {
    const s = await seeded();
    await s.call(s.run, 'POST', '/items/ADA-3/release', { run: { summary: 'Read through the cache.', proof: ['commit 4242abc'], seconds: 600, cost: { amount: 1.25, currency: 'USD' } } });
    const id = (await s.t.ctx.db.query<{ id: string }>("select id from items where key = 'ADA-3'"))[0]!.id;
    const h = (await runHistory(s.t.ctx, s.ada.principal, id))!;
    expect(h).toMatchObject({ id: 'run-1', spend: { amount: 1.25, currency: 'USD' } });
    expect(h.steps).toBe(h.events.length);
    expect(h.events.map((e) => e.type)).toEqual(['claimed', 'moved', 'ran', 'released']);
    // A thing no agent run touched says nothing of a run.
    const asked = (await s.t.ctx.db.query<{ id: string }>("select id from items where key = 'ADA-1'"))[0]!.id;
    expect(await runHistory(s.t.ctx, s.ada.principal, asked)).toBeNull();
  });

  test('dismisses an insight only with a reason, which the stage asks for', async () => {
    const s = await seeded();
    const ws = ((await s.t.json('/api/v1/workspaces', { headers: s.ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await s.call(s.ada.headers, 'POST', `/workspaces/${ws.slug}/documents`, { yaml: 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n' });
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SI', title: 'The cache misses half its reads', owner: 'ada@example.com' });
    expect(ids(await s.desk('/inbox'))).toContain('check:ADA-5');
    const st = (await s.stage('check:ADA-5'))!;
    expect(st.form).toBe('insight');
    const [dismiss] = st.acts;
    expect(dismiss).toMatchObject({ api: '/api/v1/items/ADA-5/move', body: { to: 'dismissed' }, note: 'note', needsNote: true });
    expect(noteLabel(st)?.label).toBe('Why it is fine');
    expect((await s.send(dismiss!)).status).toBe(409);
    expect((await s.send(dismiss!, 'The misses are the warm-up after a deploy.')).status).toBe(200);
    expect(((await s.t.json('/api/v1/items/ADA-5', { headers: s.ada.headers })).body['card'] as { state: string }).state).toBe('dismissed');
  });

  test('an insight about an item shows that item, in plain words, and following up in it ends the insight as acted on', async () => {
    const s = await seeded();
    const ws = ((await s.t.json('/api/v1/workspaces', { headers: s.ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await s.call(s.ada.headers, 'POST', `/workspaces/${ws.slug}/documents`, { yaml: 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n' });
    const body = 'It was marked done, then opened again.\n\n## Evidence\n\n- reopened on 2026-12-01 (`ADA-3#history`)\n\n## Facts\n\n- item: ADA-3\n';
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SI', title: 'ADA-3 was reopened after it was done', owner: 'ada@example.com', labels: { subject: 'ADA-3' }, body });
    const st = (await s.stage('check:ADA-5'))!;
    if (st.form !== 'insight') throw new Error('not an insight');
    expect(st.lead).toBe('It was marked done, then opened again.');
    expect(st.about?.title).toBe('Read through the cache');
    expect(st.seen).toEqual(['reopened on 2026-12-01']);
    expect(JSON.stringify(st)).not.toContain('item: ADA-3');
    const [follow, dismiss] = st.acts;
    expect(follow).toMatchObject({ api: '/api/v1/items/ADA-3/links', body: { rel: 'came-from', target: 'ADA-5' } });
    expect(dismiss).toMatchObject({ body: { to: 'dismissed' }, needsNote: true });
    expect((await s.send(follow!)).status).toBe(200);
    expect(((await s.t.json('/api/v1/items/ADA-5', { headers: s.ada.headers })).body['card'] as { state: string }).state).toBe('acted');
  });

  test('says a row that stopped waiting no longer waits', async () => {
    const s = await seeded();
    expect((await s.desk('/inbox?open=item%3ASW-99')).stage).toEqual({ empty: true, gone: true });
  });
});
