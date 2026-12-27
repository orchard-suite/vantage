/** The Desk is home: each row opens its stage, and each act on the stage or the Floor writes through the hub's own API (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { pageModel, world, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { runHistory } from '../desk/history.ts';
import { lookOf, type DeskModel } from './desk-model.ts';
import { actBody, noteLabel, type Act, type StageView } from './desk-stage-model.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
  'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n',
];

const PROPOSAL = 'Split the cache work.\n\n```proposal\nreason: The cache work is too large for one pass.\nevidence: [ADA-1#history]\nchanges:\n  - { id: c1, do: create, kind: SW, title: Warm the cache }\n  - { id: c2, do: create, kind: SW, title: Expire the cache }\n```\n';

/** The rows a Desk lists, in order. */
const ids = (d: DeskModel): string[] => d.desk.rows.map((r) => r.id);

const BROWSER = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test' };

/** Ada's Desk with one of each ask on it: Grace's question on ADA-1, her proposal ADA-2, her record SHOP-3001, and Ada's agent at work on ADA-3. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const grace = await t.bearer('grace');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, grace.principal.userId]);
  const call = caller(t);
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Cache the prices', owner: 'ada@example.com' });
  await call(grace.headers, 'POST', '/items/ADA-1/hold', { person: 'me' });
  await call(grace.headers, 'POST', '/items/ADA-1/move', { to: 'doing' });
  await call(grace.headers, 'POST', '/items/ADA-1/move', { ask: 'Should the cache live a week?', header: 'A question', why: 'The work waits on it.', words: true });
  await call(grace.headers, 'PUT', '/items', { kind: 'PROP', title: 'Split the cache work', owner: 'ada@example.com', body: PROPOSAL });
  await call(ada.headers, 'POST', `/workspaces/${ws.slug}/registries`, { prefix: 'SHOP', name: 'Shop decisions' });
  await call(grace.headers, 'POST', '/registries/SHOP/decisions', { title: 'Prices are cached', status: 'proposed', category: 3, decidedOn: '2026-11-20', context: 'Why.', decision: 'Prices are cached for a day.', consequences: 'What follows.', position: { line: 'Prices are cached for a day', binding: 'must', binds: ['systems'] } });
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Read through the cache', owner: 'ada@example.com' });
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'vantage on laptop-1', agentId: agent.id });
  const run = { authorization: `Bearer ${plaintext}`, 'x-vantage-run': 'run-1' };
  await call(run, 'POST', '/items/ADA-3/hold', { claim: 240 });
  await call(run, 'POST', '/items/ADA-3/move', { to: 'doing' });
  return { ada, grace, run };
});

/** Writes through the hub's API, and throws on a refusal. */
function caller(t: Pick<TestApp, 'json'>) {
  return async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<Record<string, unknown>> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
}

async function seeded() {
  const t = await shop();
  const { ada, grace, run } = t.made;
  const call = caller(t);
  /** The Desk's model at an address, as the app asks for it. */
  const desk = async (path: string): Promise<DeskModel> => (await pageModel(t, path, BROWSER, 'desk')).view;
  /** A row's stage, or undefined when it no longer waits. */
  const stage = async (row: string): Promise<StageView | undefined> => {
    const at = (await desk(`/inbox?open=${encodeURIComponent(row)}`)).stage;
    return 'stage' in at ? at.stage : undefined;
  };
  /** Sends an act as the stage does: its body, the note in its field, and the ticked parts. */
  const send = async (a: Act, note = '', ticked: readonly string[] = [], all = 0) => t.json(a.api, { method: 'POST', headers: { ...BROWSER, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(actBody(a, note, ticked, all)) });
  const state = async (key: string): Promise<string> => ((await call(ada.headers, 'GET', `/items/${key}`))['card'] as { state: string }).state;
  return { t, ada, grace, run, call, desk, stage, send, state };
}

describe('the Inbox', () => {
  test('lists every ask that waits on the reader in lane order, lands an old address, and stops an agent from the Floor', async () => {
    const s = await seeded();
    const home = await s.desk('/inbox');
    // Approve, then Answer, then Decide (VAN-5024); the first row is open on the stage.
    expect(ids(home)).toEqual(['item:ADA-2', 'item:ADA-1', 'record:SHOP-3001']);
    expect([home.desk.counts.all, home.desk.rows[0]!.lane, home.open]).toEqual([3, 'approve', 'item:ADA-2']);
    expect((await s.desk('/inbox?tab=answer')).desk.rows.filter((r) => r.lane === 'answer').map((r) => r.id)).toEqual(['item:ADA-1']);
    for (const [from, to] of [['/work', '/orchestrate?look=list'], ['/?show=mentions', '/inbox?tab=mentioned'], ['/?tab=answer&open=item%3AADA-1', '/inbox?tab=answer&open=item%3AADA-1']] as const) {
      const r = await s.t.app.request(from, { headers: BROWSER });
      expect([from, r.status, r.headers.get('location')]).toEqual([from, 301, to]);
    }
    expect(home.floor.working).toMatchObject([{ id: 'run-1', claimed: true, agent: { name: 'vantage', host: 'laptop-1' }, item: { key: 'ADA-3' } }]);
    expect((await s.t.json('/api/v1/runs/run-1/stop', { method: 'POST', headers: BROWSER })).status).toBe(200);
    const after = await s.desk('/inbox');
    expect(after.floor.working).toEqual([]);
    expect(after.floor.stopped).toMatchObject([{ id: 'run-1', state: 'stopped', claimed: false }]);
  });

  test('an agent that asked and let go reads as stopped, ahead of a lighter question, with what answering frees and what its run spent', async () => {
    const s = await seeded();
    // The agent asks on ADA-3, then lets go (its claim opened the walk-in order ADA-4); ADA-5 waits on ADA-3.
    await s.call(s.run, 'POST', '/items/ADA-3/move', { ask: 'The mail tools failed. Should I try again?', asks: 'yours', header: 'A question', why: 'The work waits on it.', words: true });
    await s.call(s.run, 'POST', '/items/ADA-3/notes', { text: 'What is left: save the draft.' });
    await s.call(s.run, 'POST', '/items/ADA-3/release', { run: { summary: 'Read through the cache.', proof: ['commit 4242abc'], seconds: 600, cost: { amount: 1.25, currency: 'USD' } } });
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Send the reply', owner: 'ada@example.com' });
    await s.call(s.ada.headers, 'POST', '/items/ADA-5/links', { rel: 'waits-on', target: 'ADA-3' });
    const answers = (await s.desk('/inbox?tab=answer')).desk.rows.filter((r) => r.lane === 'answer');
    expect(answers.map((r) => r.id)).toEqual(['item:ADA-3', 'item:ADA-1']);
    const row = answers[0]!;
    expect(lookOf(row)).toMatchObject({ tone: 'red', word: 'Stopped' });
    expect(row.who).toMatchObject({ kind: 'agent', name: 'vantage on laptop-1' });
    expect(row.weight.frees).toBe(1);
    const st = await s.stage('item:ADA-3');
    if (st?.form !== 'question') throw new Error('not a question');
    expect(st.row.agent).toBe('stopped');
    expect(st.note?.prose.html).toContain('What is left: save the draft.');
    expect(st.row.weight.freed.map((f) => f.title)).toEqual(['Send the reply']);
    // How the item got here: the run that acted on it, its steps, and its spend. A thing no run touched says nothing of one.
    const id = async (key: string): Promise<string> => (await s.t.ctx.db.query<{ id: string }>('select id from items where key = $1', [key]))[0]!.id;
    const h = (await runHistory(s.t.ctx, s.ada.principal, await id('ADA-3')))!;
    expect(h).toMatchObject({ id: 'run-1', spend: { amount: 1.25, currency: 'USD' } });
    expect(h.steps).toBe(h.events.length);
    expect(h.events.map((e) => e.type)).toContain('ran');
    expect(await runHistory(s.t.ctx, s.ada.principal, await id('ADA-1'))).toBeNull();
  });

  test('each act a stage offers is one the API takes: a record ruled, a question answered in place (VAN-3137), the ticked parts of a proposal made', async () => {
    const s = await seeded();
    const record = (await s.stage('record:SHOP-3001'))!.acts;
    expect(record.map((a) => [a.api, a.note, a.needsNote ?? false])).toEqual([['/api/v1/decisions/SHOP-3001/rule', 'note', false], ['/api/v1/decisions/SHOP-3001/rule', 'decline', true]]);
    expect((await s.send(record[0]!)).status).toBe(200);
    expect(((await s.call(s.ada.headers, 'GET', '/decisions/SHOP-3001'))['decision'] as { status: string }).status).toBe('accepted');

    // The stage hands the chat's question card the question as it was asked, and where its answer goes (VAN-3142).
    const question = (await s.stage('item:ADA-1'))!;
    if (question.form !== 'question') throw new Error('not a question');
    expect(question.card).toMatchObject({ text: 'Should the cache live a week?', api: '/api/v1/items/ADA-1/answer' });
    expect((await s.t.json(question.card.api, { method: 'POST', headers: { ...BROWSER, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ question: question.card.id, text: 'A day is enough.' }) })).status).toBe(200);
    expect(await s.state('ADA-1')).toBe('doing');

    const proposal = (await s.stage('item:ADA-2'))!;
    if (proposal.form !== 'proposal') throw new Error('not a proposal');
    expect(proposal.cards.map((c) => c.id)).toEqual(['c1', 'c2']);
    const approve = proposal.acts.find((a) => a.ticks)!;
    expect(approve).toMatchObject({ api: '/api/v1/items/ADA-2/move', ticks: 'accept' });
    expect((await s.send(approve, '', ['c1'], 2)).status).toBe(200);
    const made = ((await s.call(s.ada.headers, 'GET', '/items?kind=SW'))['rows'] as { title: string }[]).map((r) => r.title);
    expect(made).toContain('Warm the cache');
    expect(made).not.toContain('Expire the cache');
    // Each ask left the Inbox once it was acted on.
    for (const row of ['item:ADA-1', 'item:ADA-2', 'record:SHOP-3001']) expect(ids(await s.desk('/inbox'))).not.toContain(row);
  });

  test('a plan change already true leaves the Inbox on its own, and a stale one is approved as it reads now (VAN-3177)', async () => {
    const s = await seeded();
    const link = async (remove: boolean): Promise<string> => (await s.call(s.ada.headers, 'POST', '/items/ADA-1/links', { rel: 'relates', target: 'ADA-3', ...(remove ? { remove } : {}) }))['line'] as string;
    const relate = 'Relate them.\n\n```proposal\nreason: They share the cache.\nevidence: []\nchanges:\n  - { id: c1, do: link, item: ADA-1, rel: relates, target: ADA-3 }\n```\n';
    const file = async (): Promise<string> => (await s.call(s.grace.headers, 'PUT', '/items', { kind: 'PROP', title: 'Relate the cache work', owner: 'ada@example.com', body: relate }))['key'] as string;
    // Ada makes the change by hand: the proposal is withdrawn in the same write and leaves her Desk.
    const first = await file();
    expect(ids(await s.desk('/inbox'))).toContain(`item:${first}`);
    expect(await link(false)).toContain(`${first} withdrawn, every change it makes is already so`);
    expect(ids(await s.desk('/inbox'))).not.toContain(`item:${first}`);
    // The link it reads moves after the next one is made: it is stale, and the card approves it as it reads now.
    const second = await file();
    await link(true);
    const st = (await s.stage(`item:${second}`))!;
    if (st.form !== 'proposal') throw new Error('not a proposal');
    expect(st.stale).toEqual(['ADA-1']);
    expect((await s.send(st.acts.find((a) => a.ticks)!, '', ['c1'], 1)).status).toBe(200);
    expect(await s.state(second)).toBe('accepted');
    expect(await link(false)).toContain('unchanged');
  });

  test('an insight is dismissed only with a reason, which the stage asks for', async () => {
    const s = await seeded();
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SI', title: 'The cache misses half its reads', owner: 'ada@example.com' });
    const st = (await s.stage('check:ADA-5'))!;
    const [dismiss] = st.acts;
    expect(dismiss).toMatchObject({ api: '/api/v1/items/ADA-5/move', body: { to: 'dismissed' }, note: 'note', needsNote: true });
    expect(noteLabel(st)?.label).toBe('Why it is fine');
    expect((await s.send(dismiss!)).status).toBe(409);
    expect((await s.send(dismiss!, 'The misses are the warm-up after a deploy.')).status).toBe(200);
    expect(await s.state('ADA-5')).toBe('dismissed');
    expect(ids(await s.desk('/inbox'))).not.toContain('check:ADA-5');
  });

  test('an insight about an item shows that item in plain words, and following up in it ends the insight as acted on', async () => {
    const s = await seeded();
    const body = 'It was marked done, then opened again.\n\n## Evidence\n\n- reopened on 2026-12-01 (`ADA-3#history`)\n\n## Facts\n\n- item: ADA-3\n';
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SI', title: 'ADA-3 was reopened after it was done', owner: 'ada@example.com', labels: { subject: 'ADA-3' }, body });
    const st = (await s.stage('check:ADA-5'))!;
    if (st.form !== 'insight') throw new Error('not an insight');
    // The item it is about shows in plain words, never as the fact line an agent wrote.
    expect([st.lead, st.about?.title, st.seen]).toEqual(['It was marked done, then opened again.', 'Read through the cache', ['reopened on 2026-12-01']]);
    expect(JSON.stringify(st)).not.toContain('item: ADA-3');
    const [follow] = st.acts;
    expect(follow).toMatchObject({ api: '/api/v1/items/ADA-3/links', body: { rel: 'came-from', target: 'ADA-5' } });
    expect((await s.send(follow!)).status).toBe(200);
    expect(await s.state('ADA-5')).toBe('acted');
  });
});
