/** The Desk is home: each row opens its stage, and each act on the stage or the Floor writes through the hub's own API (VAN-5017). */
import { describe, expect, test } from 'bun:test';
import { SAMPLE_YAML, testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createToken } from '../auth/tokens.ts';
import { runHistory } from '../desk/history.ts';
import { historyHtml } from './desk-stage.ts';

const KINDS = [
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
  'title: Shop proposals\nkind: { prefix: PROP, name: Shop proposals, base: proposal }\nviews: []\n',
];

const PROPOSAL = 'Split the cache work.\n\n```proposal\nreason: The cache work is too large for one pass.\nevidence: [SW-1#history]\nchanges:\n  - { id: c1, do: create, kind: SW, title: Warm the cache }\n  - { id: c2, do: create, kind: SW, title: Expire the cache }\n```\n';

interface Act {
  readonly api: string;
  readonly body: Record<string, unknown>;
  readonly note?: string;
  readonly needsNote?: boolean;
  readonly ticks?: string;
}

/** The stage's acts, as the Desk's script reads them. */
const actsOf = (html: string): Act[] => [...html.matchAll(/data-desk-act="([^"]+)"/g)].map((m) => JSON.parse(m[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&')) as Act);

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
  await call(bob.headers, 'POST', '/items/SW-1/hold', { person: 'me' });
  await call(bob.headers, 'POST', '/items/SW-1/move', { to: 'doing' });
  await call(bob.headers, 'POST', '/items/SW-1/move', { ask: 'Should the cache live a week?' });
  await call(bob.headers, 'PUT', '/items', { kind: 'PROP', title: 'Split the cache work', owner: 'ada@example.com', body: PROPOSAL });
  await call(ada.headers, 'POST', `/workspaces/${ws.slug}/registries`, { prefix: 'SHOP', name: 'Shop decisions' });
  await call(bob.headers, 'POST', '/registries/SHOP/decisions', { title: 'Prices are cached', status: 'proposed', category: 3, decidedOn: '2026-11-20', context: 'Why.', decision: 'Prices are cached for a day.', consequences: 'What follows.', position: { line: 'Prices are cached for a day', binding: 'must', binds: ['systems'] } });
  // An agent of Ada's at work on an item of hers.
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Read through the cache', owner: 'ada@example.com' });
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  const { plaintext } = await createToken(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, kind: 'personal', name: 'vantage on laptop-1', agentId: agent.id });
  const run = { authorization: `Bearer ${plaintext}`, 'x-vantage-run': 'run-1' };
  await call(run, 'POST', '/items/SW-2/hold', { claim: 60 });
  await call(run, 'POST', '/items/SW-2/move', { to: 'doing' });
  await call(run, 'POST', '/runs/beat', {});
  const page = async (path: string) => (await t.app.request(path, { headers: browser })).text();
  const stage = async (row: string) => page(`/desk/stage?row=${encodeURIComponent(row)}`);
  /** Sends an act as the script does: its body, the note in its field, and the ticked parts. */
  const send = async (a: Act, note?: string, ticked?: true | string[]) => {
    const body: Record<string, unknown> = { ...a.body };
    if (a.note && note) body[a.note] = note;
    if (a.ticks && ticked) body[a.ticks] = ticked;
    return t.json(a.api, { method: 'POST', headers: { ...browser, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify(body) });
  };
  return { t, ada, browser, page, stage, send, run, call };
}

describe('the Desk', () => {
  test('is home: the queue by what the reader must do, the first row on the stage, the Floor beside it', async () => {
    const s = await seeded();
    const home = await s.page('/');
    expect(home).toContain('<div class="desk" data-tab="all">');
    expect(home).toContain('3 wait on you');
    for (const row of ['record:SHOP-3001', 'item:PROP-1', 'item:SW-1']) expect(home).toContain(`data-row="${row}"`);
    // Approve, then Answer, then Decide (VAN-5024).
    expect(home.indexOf('data-row="item:PROP-1"')).toBeLessThan(home.indexOf('data-row="item:SW-1"'));
    expect(home.indexOf('data-row="item:SW-1"')).toBeLessThan(home.indexOf('data-row="record:SHOP-3001"'));
    // The first row is open on the stage, drawn on what it changes.
    expect(home).toContain('<li class="dq-row" data-row="item:PROP-1" data-lane="approve" aria-current="true">');
    expect(home).toContain('Warm the cache');
    // The Floor shows the agent at work, with Steer and Stop.
    expect(home).toContain('<article class="fcard" data-run="run-1" aria-label="vantage · laptop-1 on SW-2">');
    expect(home).toContain('data-run-act="stop"');
    // A tab narrows the queue; an old address lands on the Desk.
    const answer = await s.page('/?tab=answer');
    expect(answer).toContain('data-row="item:SW-1"');
    expect(answer).not.toContain('data-row="record:SHOP-3001"');
    for (const [from, to] of [['/work', '/'], ['/?show=mentions', '/?tab=mentioned']] as const) {
      const r = await s.t.app.request(from, { headers: s.browser });
      expect(r.status).toBe(301);
      expect(r.headers.get('location')).toBe(to);
    }
  });

  test('names the agent that asked and let go as stopped, and says what answering frees', async () => {
    const s = await seeded();
    // The agent asks on SW-2, then lets go; SW-3 waits on SW-2.
    await s.call(s.run, 'POST', '/items/SW-2/move', { ask: 'The mail tools failed. Should I try again?' });
    await s.call(s.run, 'POST', '/items/SW-2/notes', { text: 'What is left: save the draft.' });
    await s.call(s.run, 'POST', '/items/SW-2/release', {});
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Send the reply', owner: 'ada@example.com' });
    await s.call(s.ada.headers, 'POST', '/items/SW-3/links', { rel: 'waits-on', target: 'SW-2' });
    const home = await s.page('/?tab=answer');
    const start = home.indexOf('<li class="dq-row" data-row="item:SW-2"');
    const row = home.slice(start, home.indexOf('</li>', start));
    expect(row).toContain('<span class="dq-st t-red">Stopped</span>');
    expect(row).toContain('<b>vantage on laptop-1</b>');
    expect(row).toContain('The mail tools failed.');
    expect(row).toContain('Frees 1');
    // The heavier question comes first in its lane.
    expect(start).toBeLessThan(home.indexOf('<li class="dq-row" data-row="item:SW-1"'));
    const html = await s.stage('item:SW-2');
    expect(html).toContain('The agent stopped and waits on you.');
    expect(html).toContain('What is left: save the draft.');
    expect(html).toContain('Why it is here');
    expect(html).toContain('Send the reply');
  });

  test('accepts a record from its stage', async () => {
    const s = await seeded();
    const acts = actsOf(await s.stage('record:SHOP-3001'));
    expect(acts.map((a) => [a.api, a.note, a.needsNote ?? false])).toEqual([['/api/v1/decisions/SHOP-3001/rule', 'note', false], ['/api/v1/decisions/SHOP-3001/rule', 'decline', true]]);
    expect((await s.send(acts[0]!)).status).toBe(200);
    expect(((await s.t.json('/api/v1/decisions/SHOP-3001', { headers: s.ada.headers })).body['decision'] as { status: string }).status).toBe('accepted');
    expect(await s.page('/')).not.toContain('data-row="record:SHOP-3001"');
  });

  test('answers a question, and the item goes back to its asker', async () => {
    const s = await seeded();
    const html = await s.stage('item:SW-1');
    expect(html).toContain('Should the cache live a week?');
    const [answer] = actsOf(html);
    expect(answer).toMatchObject({ api: '/api/v1/items/SW-1/move', note: 'note', needsNote: true });
    expect((await s.send(answer!, 'A day is enough.')).status).toBe(200);
    const item = (await s.t.json('/api/v1/items/SW-1', { headers: s.ada.headers })).body['card'] as { state: string };
    expect(item.state).toBe('doing');
    expect(await s.page('/')).not.toContain('data-row="item:SW-1"');
  });

  test('accepts the ticked parts of a proposal', async () => {
    const s = await seeded();
    const html = await s.stage('item:PROP-1');
    expect(html).toContain('Warm the cache');
    expect(html).toContain('data-tick value="c2"');
    const approve = actsOf(html).find((a) => a.ticks)!;
    expect(approve).toMatchObject({ api: '/api/v1/items/PROP-1/move', ticks: 'accept' });
    expect((await s.send(approve, undefined, ['c1'])).status).toBe(200);
    const made = (await s.t.json('/api/v1/items?kind=SW', { headers: s.ada.headers })).body['rows'] as { title: string }[];
    expect(made.map((r) => r.title)).toContain('Warm the cache');
    expect(made.map((r) => r.title)).not.toContain('Expire the cache');
  });

  test('stops an agent from the Floor', async () => {
    const s = await seeded();
    // The card's Stop posts to the run's own route.
    const r = await s.t.json('/api/v1/runs/run-1/stop', { method: 'POST', headers: s.browser });
    expect(r.status).toBe(200);
    const after = await s.page('/');
    expect(after).toContain('<article class="fcard stopped" data-run="run-1"');
    expect(after).not.toContain('data-run-act="stop"');
  });

  test('says nothing waits when nothing does, with the Library a rail place beside it', async () => {
    const s = await seeded();
    const quiet = await s.t.bearer('cy');
    const own = ((await s.t.json('/api/v1/workspaces', { headers: quiet.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await s.t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: quiet.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) })).status).toBe(201);
    const home = await (await s.t.app.request('/', { headers: quiet.headers })).text();
    expect(home).toContain('Nothing waits on you');
    expect(home).toContain('All clear.');
    expect(home).toContain('href="/library"');
  });

  test('says how an item got here: the run that acted on it, its steps, time, and spend', async () => {
    const s = await seeded();
    await s.call(s.run, 'POST', '/items/SW-2/release', { run: { summary: 'Read through the cache.', proof: ['commit 4242abc'], seconds: 600, cost: { amount: 1.25, currency: 'USD' } } });
    const id = (await s.t.ctx.db.query<{ id: string }>("select id from items where key = 'SW-2'"))[0]!.id;
    const h = (await runHistory(s.t.ctx, s.ada.principal, id))!;
    expect(h).toMatchObject({ id: 'run-1', spend: { amount: 1.25, currency: 'USD' } });
    expect(h.steps).toBe(h.events.length);
    expect(h.events.map((e) => e.type)).toEqual(['claimed', 'moved', 'ran', 'released']);
    const html = historyHtml(h);
    expect(html).toContain('<b>How it got here</b><span>4 steps</span>');
    expect(html).toContain('<span>$1.25 spent</span>');
    expect(html).toContain('href="/runs/run-1"');
    // A thing no agent run touched says nothing of a run.
    const asked = (await s.t.ctx.db.query<{ id: string }>("select id from items where key = 'SW-1'"))[0]!.id;
    expect(await runHistory(s.t.ctx, s.ada.principal, asked)).toBeNull();
  });

  test('dismisses an insight only with a reason, which the stage asks for', async () => {
    const s = await seeded();
    const ws = ((await s.t.json('/api/v1/workspaces', { headers: s.ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await s.call(s.ada.headers, 'POST', `/workspaces/${ws.slug}/documents`, { yaml: 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n' });
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SI', title: 'The cache misses half its reads', owner: 'ada@example.com' });
    expect(await s.page('/')).toContain('data-row="check:SI-1"');
    const html = await s.stage('check:SI-1');
    expect(html).toContain('noticed something');
    const [dismiss] = actsOf(html);
    expect(dismiss).toMatchObject({ api: '/api/v1/items/SI-1/move', body: { to: 'dismissed' }, note: 'note', needsNote: true });
    expect(html).toContain('Why it is fine');
    expect((await s.send(dismiss!)).status).toBe(409);
    expect((await s.send(dismiss!, 'The misses are the warm-up after a deploy.')).status).toBe(200);
    expect(((await s.t.json('/api/v1/items/SI-1', { headers: s.ada.headers })).body['card'] as { state: string }).state).toBe('dismissed');
  });

  test('an insight about an item shows that item, in plain words, and following up in it ends the insight as acted on', async () => {
    const s = await seeded();
    const ws = ((await s.t.json('/api/v1/workspaces', { headers: s.ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    await s.call(s.ada.headers, 'POST', `/workspaces/${ws.slug}/documents`, { yaml: 'title: Shop insights\nkind: { prefix: SI, name: Shop insights, base: insight }\nviews: []\n' });
    const body = 'It was marked done, then opened again.\n\n## Evidence\n\n- reopened on 2026-12-01 (`SW-2#history`)\n\n## Facts\n\n- item: SW-2\n';
    await s.call(s.ada.headers, 'PUT', '/items', { kind: 'SI', title: 'SW-2 was reopened after it was done', owner: 'ada@example.com', labels: { subject: 'SW-2' }, body });
    const html = await s.stage('check:SI-1');
    expect(html).toContain('<p class="sg-lead">It was marked done, then opened again.</p>');
    expect(html).toContain('What it is about');
    expect(html).toContain('Read through the cache');
    expect(html).toContain('<li>reopened on 2026-12-01</li>');
    expect(html).not.toContain('item: SW-2');
    const [follow, dismiss] = actsOf(html);
    expect(follow).toMatchObject({ api: '/api/v1/items/SW-2/links', body: { rel: 'came-from', target: 'SI-1' } });
    expect(dismiss).toMatchObject({ body: { to: 'dismissed' }, needsNote: true });
    expect((await s.send(follow!)).status).toBe(200);
    expect(((await s.t.json('/api/v1/items/SI-1', { headers: s.ada.headers })).body['card'] as { state: string }).state).toBe('acted');
  });

  test('says a row that stopped waiting no longer waits', async () => {
    const s = await seeded();
    expect(await s.stage('item:SW-99')).toContain('This no longer waits on you.');
  });
});
