/** Item events reach the people an item names, through Dispatch, and people watch items (VAN-6001). */
import { describe, expect, test } from 'bun:test';
import { personCheck, world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { DEFAULT_CHANNEL, setChannels } from '../notify/notify.ts';
import { replaceManagers } from '../people/managers.ts';
import { findItem } from './access.ts';
import { addDays } from './due.ts';
import { rebuild } from './store.ts';
import { hold, link, move, note, put, watch } from './write.ts';
import { claim } from './work.ts';
import { answerQuestion, ask } from './questions.ts';
import { duePass } from './notify-items.ts';
import { runsPass } from './liveness.ts';
import { get } from './read.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const carol = await t.bearer('carol');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  for (const [i, who] of [bob, carol].entries()) await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g${i}', $1, $2, 'user', $3, 'author')`, [ada.principal.orgId, wsId, who.principal.userId]);
  return { ada, bob, carol, ws };
});

async function seeded(over?: Parameters<typeof base>[0]) {
  const t = await base(over);
  const { ada, bob, carol, ws } = t.made;
  const told = async (who: { principal: Principal }) => (await t.ctx.db.query<{ kind: string; title: string; body: string }>('select kind, title, body from notifications where user_id = $1 order by created_at, id', [who.principal.userId]));
  const kinds = async (who: { principal: Principal }) => (await told(who)).map((n) => n.kind);
  return { t, ada, bob, carol, ws, told, kinds };
}

describe('item notices', () => {
  test('assigning tells the new owner, never the person who assigned', async () => {
    const { t, ada, bob, kinds, told, ws } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'bob@example.com' }, 'p1');
    expect(await kinds(bob)).toEqual(['assigned']);
    const [n] = await told(bob);
    expect(n!.title).toBe('ada@example.com gave you ADA-1: Cache the prices');
    expect(n!.body).toContain(`/w/${ws.slug}/work/ADA-1`);
    await put(t.ctx, ada.principal, { item: 'ADA-1', owner: 'me' }, 'p2');
    expect(await kinds(ada)).toEqual([]);
  });

  test("an agent's question reaches the owner and the watchers, its answer reaches the agent's person, and the review waits on the owner", async () => {
    const { t, ada, bob, carol, ws, kinds, told } = await seeded();
    // A person makes the review here, the check step (VAN-3152).
    await personCheck(t.ctx.db, ws.slug);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Read through the cache', owner: 'bob@example.com' }, 'p1');
    await watch(t.ctx, carol.principal, 'ADA-1', true, 'w1');
    await hold(t.ctx, ada.principal, 'ADA-1', 'me', 'h1');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    await ask(t.ctx, agent, 'ADA-1', 'Which cache, the old one or the new one?', 'q1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    expect(await kinds(bob)).toEqual(['assigned', 'question']);
    expect((await told(bob))[1]!.title).toBe('claude-code on laptop-1 for ada@example.com asks you on ADA-1: Read through the cache');
    expect(await kinds(carol)).toEqual(['question']);
    await answerQuestion(t.ctx, bob.principal, 'ADA-1', { text: 'The new one.' }, 'a1');
    // The agent asked for ada, and bob answered, so ada hears it; bob made the answer and hears nothing of it.
    expect(await kinds(ada)).toEqual(['answered']);
    expect((await told(ada))[0]!.body).toStartWith('The new one.');
    expect(await kinds(carol)).toEqual(['question', 'answered']);
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'review', note: 'Done, please look.' }, 'r1');
    expect(await kinds(bob)).toEqual(['assigned', 'question', 'waiting']);
    expect((await told(bob))[2]!.title).toBe('ADA-1 needs you: Read through the cache');
  });

  test('a waiting notice asks only what the Inbox shows: never a move that takes work back, and never on a done item (VAN-6007)', async () => {
    const { t, ada, bob, kinds, told, ws } = await seeded();
    const FLOW = `title: Checked work
kind:
  prefix: CW
  name: Checked work
  roles:
    checker: [bob@example.com]
  lifecycle: flow
views:
  - id: flow
    kind: lifecycle
    title: How checked work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: check, text: Checking, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start, who: [author] }
      - { from: doing, to: check, label: ask for a check, who: [holder] }
      - { from: doing, to: open, label: send back, who: [checker] }
      - { from: check, to: done, label: pass, who: [checker] }
      - { from: check, to: doing, label: fail, who: [checker] }
      - { from: done, to: doing, label: reopen, who: [author, checker] }
`;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: FLOW }) })).status).toBe(201);
    await put(t.ctx, ada.principal, { kind: 'CW', title: 'Tune the search' }, 'p1');
    await hold(t.ctx, ada.principal, 'ADA-1', 'me', 'h1');
    // In Doing, bob may only send it back, which asks nothing of him.
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    expect(await kinds(bob)).toEqual([]);
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'check' }, 'm2');
    expect(await kinds(bob)).toEqual(['waiting']);
    expect((await told(bob))[0]!.body).toStartWith('It needs you to pass.');
    // Done waits on nobody, though bob may reopen it.
    await move(t.ctx, bob.principal, 'ADA-1', { to: 'done' }, 'm3');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing', note: 'One more case.' }, 'm4');
    expect(await kinds(bob)).toEqual(['waiting']);
  });

  test("a request's asker hears it resolved, and what shipped, when the work it became is done", async () => {
    const { t, ada, bob, told, ws } = await seeded();
    const TASKS = `title: Shop tasks
kind: { prefix: ST, name: Shop tasks, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a task moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: done, label: finish, who: [author] }
`;
    for (const yaml of ['title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n', TASKS]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    // Into ada's own space only their manager files a request (VAN-3155 point 19).
    await replaceManagers(t.ctx.db, ada.principal.orgId, [{ person: ['ada@example.com'], manager: ['bob@example.com'] }]);
    const asked = (await put(t.ctx, bob.principal, { kind: 'REQ', title: 'Show the sale price' }, 'p1')).key;
    const work = (await put(t.ctx, ada.principal, { kind: 'ST', title: 'Strike the list price' }, 'p2')).key;
    await link(t.ctx, ada.principal, work, { rel: 'came-from', target: asked }, 'l1');
    await move(t.ctx, ada.principal, asked, { to: 'accepted' }, 'm1');
    const before = (await told(bob)).length;
    await move(t.ctx, ada.principal, work, { to: 'done' }, 'm2');
    const heard = (await told(bob)).slice(before);
    // Its proof resolves the request (VAN-3155), and the asker reads what shipped.
    expect(heard.map((n) => [n.kind, n.title])).toEqual([['request', `${asked} is resolved: Show the sale price`]]);
    expect(heard[0]!.body).toContain(`/w/${ws.slug}/work/${asked}`);
    // The work is in ada's own space, so its asker hears that it is done and never what it is.
    expect(heard[0]!.body).toContain('What it became is done: work in a space of its own.');
    expect(heard[0]!.body).not.toContain('Strike the list price');
  });

  test('a note that names a person who may read the space tells them', async () => {
    const { t, ada, bob, kinds, told } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Price the basket' }, 'p1');
    await note(t.ctx, ada.principal, 'ADA-1', 'Asking @bob@example.com and <@nobody@example.com> to look.', 'n1');
    expect(await kinds(bob)).toEqual(['mention']);
    expect((await told(bob))[0]!.title).toBe('ada@example.com mentioned you on ADA-1: Price the basket');
  });

  test('due soon and overdue go once per item and date: on a change to due, and from the daily pass', async () => {
    const { t, ada, bob, carol, kinds } = await seeded();
    const today = dayOf();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Ship the fix', owner: 'bob@example.com', labels: { due: addDays(today, 1) } }, 'p1');
    // One write tells bob two things at once, so they come in either order.
    expect((await kinds(bob)).sort()).toEqual(['assigned', 'due-soon']);
    await watch(t.ctx, carol.principal, 'ADA-1', true, 'w1');
    await put(t.ctx, ada.principal, { item: 'ADA-1', labels: { due: addDays(today, 1), size: 'small' } }, 'p2');
    expect((await kinds(bob)).sort()).toEqual(['assigned', 'due-soon']);
    // The daily pass finds it due soon again, the same date: it was told once already.
    expect(await duePass(t.ctx, ada.principal.orgId, addDays(today, -5), addDays(today, -1))).toBe(1);
    expect((await kinds(bob)).sort()).toEqual(['assigned', 'due-soon']);
    expect(await kinds(carol)).toEqual(['due-soon']);
    // A day after it is due, the pass finds it overdue, and a second run of the same day tells nobody again.
    expect(await duePass(t.ctx, ada.principal.orgId, addDays(today, 1), addDays(today, 2))).toBe(1);
    expect(await duePass(t.ctx, ada.principal.orgId, addDays(today, 1), addDays(today, 2))).toBe(1);
    expect((await kinds(bob)).sort()).toEqual(['assigned', 'due-soon', 'overdue']);
    expect(await kinds(ada)).toEqual([]);
  });

  test('a run whose claim lapsed before it finished tells its person and the owner, once', async () => {
    const { t, ada, bob, kinds, told } = await seeded();
    await put(t.ctx, bob.principal, { kind: 'SW', title: 'Retire the reports', owner: 'me', delegate: true }, 'p1');
    const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
    await put(t.ctx, bob.principal, { item: 'ADA-1', owner: 'ada@example.com' }, 'p2');
    await put(t.ctx, ada.principal, { item: 'ADA-1', delegate: true }, 'd1');
    await claim(t.ctx, agent, 'ADA-1', 20, 'c1');
    await t.ctx.db.query("update items set claim_until = now() - interval '1 minute' where key = 'ADA-1'");
    // The pass ends the lapsed claim with an event and tells of it once; a second pass finds nothing left to end.
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 1 });
    expect(await runsPass(t.ctx)).toEqual({ lost: 0, lapsed: 0 });
    expect((await kinds(ada)).filter((k) => k === 'lapsed')).toEqual(['lapsed']);
    expect((await told(ada)).find((n) => n.kind === 'lapsed')!.body).toContain('claude-code on laptop-1 stopped at');
    // Bob made the item and gave it away; he no longer answers for it and hears nothing of the lapse.
    expect(await kinds(bob)).toEqual([]);
  });

  test('email starts only for a request someone follows and what an admin must handle; the rest starts in the inbox, drift starts off, and a change to the default is all that is stored', async () => {
    const { t, bob } = await seeded();
    const read = async (): Promise<Record<string, string>> => (await t.json('/api/v1/me/notifications', { headers: bob.headers })).body['channels'] as Record<string, string>;
    expect(await read()).toEqual(DEFAULT_CHANNEL);
    expect(Object.entries(DEFAULT_CHANNEL).filter(([, c]) => c === 'email').map(([k]) => k).sort()).toEqual(['bundle-ask', 'publication-failed', 'request', 'security', 'tools']);
    expect((await t.json('/api/v1/me/notifications', { method: 'PUT', headers: bob.headers, body: JSON.stringify({ channels: { assigned: 'email', insight: 'off' } }) })).body['channels']).toMatchObject({ assigned: 'email', insight: 'off', question: 'inbox' });
    expect((await t.ctx.db.query<{ notify: unknown }>('select notify from users where id = $1', [bob.principal.userId]))[0]!.notify).toEqual({ assigned: 'email', insight: 'off' });
    // Moving every kind back to its default is no pick at all, so a default changed later reaches them.
    await t.json('/api/v1/me/notifications', { method: 'PUT', headers: bob.headers, body: JSON.stringify({ channels: { assigned: 'inbox', insight: 'inbox' } }) });
    expect((await t.ctx.db.query<{ notify: unknown }>('select notify from users where id = $1', [bob.principal.userId]))[0]!.notify).toBeNull();
    expect((await t.json('/api/v1/me/notifications', { method: 'PUT', headers: bob.headers, body: JSON.stringify({ channels: { assigned: 'loud' } }) })).status).toBe(400);
  });

  test('a kind a person turned off is neither stored nor sent', async () => {
    const { t, ada, bob, kinds } = await seeded();
    await setChannels(t.ctx, bob.principal.userId, { assigned: 'off' });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'bob@example.com' }, 'p1');
    expect(await kinds(bob)).toEqual([]);
  });

  test("an agent's own moves never notify its person, unless it asks them to act", async () => {
    const { t, ada, kinds } = await seeded();
    const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    await put(t.ctx, agent, { kind: 'SW', title: 'Cache the prices', owner: 'ada@example.com' }, 'p1');
    await put(t.ctx, agent, { item: 'ADA-1', delegate: true }, 'd1');
    await note(t.ctx, agent, 'ADA-1', 'Left a note for @ada@example.com.', 'n1');
    expect(await kinds(ada)).toEqual([]);
    await hold(t.ctx, agent, 'ADA-1', 'me', 'h1');
    await move(t.ctx, agent, 'ADA-1', { to: 'doing' }, 'm1');
    await ask(t.ctx, agent, 'ADA-1', 'Which cache?', 'q1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    expect(await kinds(ada)).toEqual(['question']);
  });

  test('a notice goes to Dispatch addressed to its one person, with the link and the item, only for a kind they turned up to email', async () => {
    const calls: { url: string; body: string | undefined }[] = [];
    let called: () => void = () => undefined;
    const first = new Promise<void>((r) => { called = r; });
    const fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), body: typeof init?.body === 'string' ? init.body : undefined });
      called();
      return new Response(JSON.stringify({ queued: 1, messages: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
    }, { preconnect: () => undefined });
    const { t, ada, bob, ws } = await seeded({ fetch, env: { DISPATCH_URL: 'https://dispatch.example.com', DISPATCH_TOKEN: 'tok' } });
    // Being given an item and a mention start in the inbox (VAN-6007); bob turns mentions up to email.
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'bob@example.com' }, 'p1');
    await note(t.ctx, ada.principal, 'ADA-1', 'Have a look, @bob@example.com.', 'n0');
    await setChannels(t.ctx, bob.principal.userId, { mention: 'email' });
    await note(t.ctx, ada.principal, 'ADA-1', 'Over to you, @bob@example.com.', 'n1');
    await first;
    const sent = calls.filter((c) => c.url.endsWith('/v1/events')).map((c) => JSON.parse(c.body!) as Record<string, unknown>);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'vantage.mention', to: [{ person: 'bob@example.com' }], labels: { workspace: ws.slug, item: 'ADA-1' }, links: [{ title: 'Open in Vantage', url: expect.stringContaining('/work/ADA-1') }] });
    expect(String(sent[0]!['text']).length).toBeLessThanOrEqual(280);
  });

  test('a watch is an event the rebuild folds the same, made and ended through hold and release', async () => {
    const { t, ada, carol } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    expect((await t.json('/api/v1/items/ADA-1/hold', { method: 'POST', headers: { ...carol.headers, 'idempotency-key': 'w1' }, body: JSON.stringify({ watch: true }) })).body['line']).toBe('you watch ADA-1; you hear what the people it names hear');
    const [c] = await get(t.ctx, carol.principal, ['ADA-1']);
    expect(c && 'card' in c && c.card).toMatchObject({ watchers: ['carol@example.com'], watching: true, holders: [] });
    const id = (await findItem(t.ctx, ada.principal, 'ADA-1')).item.id;
    const { folded, stored } = await rebuild(t.ctx.db, id);
    expect(folded).toEqual(stored);
    expect((await t.json('/api/v1/items/ADA-1/release', { method: 'POST', headers: { ...carol.headers, 'idempotency-key': 'w2' }, body: JSON.stringify({ watch: true }) })).body['line']).toBe('you no longer watch ADA-1');
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.watchers).toEqual([]);
  });
});
