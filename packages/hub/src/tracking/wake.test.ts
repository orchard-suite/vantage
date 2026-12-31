/** A session that waits resumes when its wait ends, and a new one claims only when it is gone (ORC-1021). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { readRun } from '../catalog/runs.ts';
import { findItem } from './access.ts';
import { history } from './read.ts';
import { answerQuestion, ask } from './questions.ts';
import { link, put, release } from './write.ts';
import { claim } from './work.ts';
import { beat, endRun } from './liveness.ts';
import { pauseTurn, setTurn } from './rest.ts';
import { moversOf } from './movers.ts';
import { wakesThing } from './wakes-text.ts';
import { listenerBeat, wakePass } from './wake.ts';
import { wakingOf } from './waking.ts';
import { registerListenerKey } from './listener.ts';
import { hubPolicy, saveHubSettings, settingsOf } from '../hub-settings.ts';
import { LISTENER_KEY_BEARER } from '@vantage/mcp';
import { stateById } from './store.ts';
import { fold, type ItemEvent } from './state.ts';
import { folds } from './wake-outcome.ts';

const ASK = { url: 'https://catalog.example.com/', token: 'catalog-ask' };
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

/** One run r1 in a catalog, standing in `run.state`. */
function catalog() {
  const run = { state: 'awaiting' };
  const fetch = Object.assign(
    async () => new Response(JSON.stringify({ id: 'r1', action: 'Apply', entityTitle: 'shop network', state: run.state, link: 'https://catalog.example.com/actions/runs/r1', canDecide: true, log: [] }), { status: 200, headers: { 'content-type': 'application/json' } }),
    { preconnect: () => undefined },
  );
  return { fetch, run };
}

const ENV = { CATALOG_ASK: JSON.stringify(ASK), BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) };

/** A person, two agents on two laptops, and an item a session of the first waits on a catalog apply for. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Put the shop behind the gateway', owner: 'me', delegate: true }, 'p1');
  const one = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const two = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-2' });
  const run = (agent: { id: string; host: string | null }, id: string): Principal => ({ ...ada.principal, agent: { id: agent.id, label: `vantage on ${agent.host}` }, surface: 'mcp', run: id });
  const a = run(one, 'run-a');
  await beat(t.ctx, a, undefined, SEAT);
  await beat(t.ctx, run(two, 'run-b'), undefined, { machine: 'laptop-2', app: 'claude', session: 'session-2' });
  // The session asks for the apply, links the run it waits on, and lets go (ORC-1019 point 7).
  await claim(t.ctx, a, 'ADA-1', undefined, 'c1');
  await link(t.ctx, a, 'ADA-1', { rel: 'waits-on', target: 'run:orrery#r1' }, 'l1');
  await release(t.ctx, a, 'ADA-1', undefined, 'r1');
  return { ada, one: { id: one.id, host: one.host }, two: { id: two.id, host: two.host } };
}, { env: ENV, fetch: catalog().fetch });

async function seeded() {
  const net = catalog();
  const t = await shop({ fetch: net.fetch });
  const { ada, one, two } = t.made;
  const run = (agent: { id: string; host: string | null }, id: string): Principal => ({ ...ada.principal, agent: { id: agent.id, label: `vantage on ${agent.host}` }, surface: 'mcp', run: id });
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  /** The apply is approved and ends well, and the hub hears it. */
  const approved = async () => {
    net.run.state = 'succeeded';
    return readRun(t.ctx, ada.principal.orgId, 'r1', 'event');
  };
  const quiet = (id: string) => t.ctx.db.query("update runs set seen_at = now() - interval '1 hour', last_at = now() - interval '1 hour' where id = $1", [id]);
  const holdRanOut = () => t.ctx.db.query("update item_rows set resume_until = now() - interval '1 minute' where key = 'ADA-1'");
  return { t, ada, one, two, run, a: run(one, 'run-a'), b: run(two, 'run-b'), item, approved, quiet, holdRanOut };
}

const refusal = (p: Promise<unknown>): Promise<HttpError> => p.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

describe('a wake names the session that waited', () => {
  test('the wait keeps the run that linked it, and the wake names that run, its session, and its seat', async () => {
    const w = await seeded();
    expect((await w.item()).waiter).toMatchObject({ run: 'run-a', agentId: w.one.id, userId: w.ada.principal.userId });
    await w.approved();
    const s = await w.item();
    expect(s.waiter).toBeNull();
    expect(s.resume).toMatchObject({ run: 'run-a', woke: true });
    const woke = await w.t.ctx.db.query<{ data: Record<string, unknown> }>("select data from event_outbox where type = 'vantage.item.woke'");
    expect(woke).toHaveLength(1);
    expect(woke[0]!.data).toMatchObject({ item: 'ADA-1', run: 'run-a', session: 'session-1', seat: SEAT });
    // A second pass wakes nothing again.
    expect(await wakePass(w.t.ctx)).toBe(0);
  });

  test('a second session is refused while the waiting one may still resume, and the waiting one resumes it', async () => {
    const w = await seeded();
    await w.approved();
    const refused = await refusal(claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c2'));
    expect(refused.status).toBe(409);
    expect(refused.message).toContain('is held for the session of vantage on laptop-1 that waited on it to resume');
    // The same conversation, resumed in a new process with a new run, is the same session by its thread.
    const again = w.run(w.one, 'run-a2');
    await beat(w.t.ctx, again, undefined, { ...SEAT, session: 'session-1b' });
    await claim(w.t.ctx, again, 'ADA-1', undefined, 'c3');
    const lines = (await history(w.t.ctx, await findItem(w.t.ctx, w.ada.principal, 'ADA-1'))).lines.join('\n');
    expect(lines).toContain('woke the session that waited on it on laptop-1');
    expect(lines).toContain('as the session that waited on it');
  });

  test('a new session takes it only once the waiting one is gone and nothing resumed it in the hold, and the history says so', async () => {
    const w = await seeded();
    await w.approved();
    // Gone, but the hold has not run out.
    await w.quiet('run-a');
    expect((await refusal(claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c2'))).status).toBe(409);
    await w.holdRanOut();
    await claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c3');
    const claimed = await w.t.ctx.db.query<{ data: Record<string, unknown> }>("select e.data from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' and e.type = 'claimed' order by e.position desc limit 1");
    expect(claimed[0]!.data).toMatchObject({ run: 'run-b', after: { run: 'run-a', how: 'taken' } });
    expect((await history(w.t.ctx, await findItem(w.t.ctx, w.ada.principal, 'ADA-1'))).lines.join('\n')).toContain('as a new session: the one that waited on it was gone');
  });

  test('a run that still beats holds the item past the set time', async () => {
    const w = await seeded();
    await w.approved();
    await w.holdRanOut();
    expect((await refusal(claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c2'))).status).toBe(409);
  });

  test("the answer itself wakes the session that asked, and the item says an agent is on its way until that wake cannot land", async () => {
    const w = await seeded();
    const key = (await put(w.t.ctx, w.ada.principal, { kind: 'SW', title: 'Pick the cache size', owner: 'me', delegate: true }, 'p2')).key;
    await claim(w.t.ctx, w.a, key, undefined, 'c4');
    await ask(w.t.ctx, w.a, key, '**How large is the cache?**', 'a1', { asks: 'choice', choices: [{ pick: true, because: 'It is the safer path.', label: 'Small', line: 'Fits the shop today.' }, { label: 'Large', line: 'Room for the sale.' }], header: 'A question', why: 'The work waits on it.' });
    await release(w.t.ctx, w.a, key, undefined, 'r2');
    expect((await findItem(w.t.ctx, w.ada.principal, key)).item.waiter).toMatchObject({ run: 'run-a' });
    expect(await wakePass(w.t.ctx)).toBe(0);
    const p = w.ada.principal;
    await listenerBeat(w.t.ctx.db, { orgId: p.orgId, userId: p.userId, machine: 'laptop-1', apps: ['t3'] });
    const waking = async () => wakingOf(w.t.ctx, (await findItem(w.t.ctx, p, key)).item);
    expect(await waking()).toBeUndefined();
    await answerQuestion(w.t.ctx, p, key, { option: 'Large' }, 'q1');
    expect((await findItem(w.t.ctx, p, key)).item.resume).toMatchObject({ run: 'run-a', woke: true });
    expect(await wakePass(w.t.ctx)).toBe(0);
    expect(await waking()).toEqual({ answeredBy: p.userId });
    // Its machine sleeps past the hold: the wake is still to come. One that failed is not, so a person may start it again.
    await w.t.ctx.db.query("update item_rows set resume_until = now() - interval '1 minute' where key = $1", [key]);
    expect(await waking()).toEqual({ answeredBy: p.userId });
    await w.t.ctx.db.query("update wake_outcomes set outcome = 'failed', outcome_at = now() where run = 'run-a'");
    expect(await waking()).toBeUndefined();
  });

  test('a session that closes while it waits and comes back takes nothing back: its turn names the wait, and the wait ending still wakes it', async () => {
    const w = await seeded();
    const key = (await put(w.t.ctx, w.ada.principal, { kind: 'SW', title: 'Open the gateway port', owner: 'me', delegate: true }, 'p4')).key;
    await claim(w.t.ctx, w.a, key, undefined, 'c5');
    await link(w.t.ctx, w.a, key, { rel: 'waits-on', target: 'run:orrery#r1' }, 'l4');
    const id = (await w.item()).orgId;
    const whose = async () => (await moversOf(w.t.ctx, id, [(await findItem(w.t.ctx, w.ada.principal, key)).item.id]))[0]!.turn.whose;
    expect(await whose()).toBe('waits');
    await endRun(w.t.ctx, w.a);
    expect((await beat(w.t.ctx, w.a, undefined, SEAT)).back).toEqual([]);
    const s = (await findItem(w.t.ctx, w.ada.principal, key)).item;
    expect(s.claim).toBeNull();
    expect(s.waiter).toMatchObject({ run: 'run-a' });
    await w.approved();
    expect((await findItem(w.t.ctx, w.ada.principal, key)).item.resume).toMatchObject({ run: 'run-a', woke: true });
  });

  test('an open session that ends its turn while its item waits lets go of it, and the wait ending wakes it', async () => {
    const w = await seeded();
    const key = (await put(w.t.ctx, w.ada.principal, { kind: 'SW', title: 'Open the gateway port', owner: 'me', delegate: true }, 'p5')).key;
    const item = async () => (await findItem(w.t.ctx, w.ada.principal, key)).item;
    await claim(w.t.ctx, w.a, key, undefined, 'c6');
    // A turn that ends with nothing to wait for keeps its claim.
    await setTurn(w.t.ctx, w.a, 'run-a', 'person');
    expect((await item()).claim).toMatchObject({ run: 'run-a' });
    await link(w.t.ctx, w.a, key, { rel: 'waits-on', target: 'run:orrery#r1' }, 'l5');
    await setTurn(w.t.ctx, w.a, 'run-a', 'person');
    expect((await item()).claim).toBeNull();
    // Its process stays open and beats on, and takes nothing back.
    expect((await beat(w.t.ctx, w.a, undefined, SEAT)).back).toEqual([]);
    await w.approved();
    expect((await item()).resume).toMatchObject({ run: 'run-a', woke: true });
  });

  test('a wait that ends while the turn still runs wakes the session as that turn ends', async () => {
    const w = await seeded();
    const key = (await put(w.t.ctx, w.ada.principal, { kind: 'SW', title: 'Open the gateway port', owner: 'me', delegate: true }, 'p6')).key;
    await claim(w.t.ctx, w.a, key, undefined, 'c7');
    await link(w.t.ctx, w.a, key, { rel: 'waits-on', target: 'run:orrery#r1' }, 'l6');
    await w.approved();
    const item = async () => (await findItem(w.t.ctx, w.ada.principal, key)).item;
    expect((await item()).resume).toBeNull();
    // A turn that leaves work of its own running ends its hold the same way.
    await setTurn(w.t.ctx, w.a, 'run-a', 'agent');
    expect(await pauseTurn(w.t.ctx, w.a, 'run-a')).toEqual({ turn: 'agent' });
    expect((await item()).resume).toMatchObject({ run: 'run-a', woke: true });
  });

  test('a run that only plans an item, holding no claim, waits on nothing, and its wait ending wakes no session', async () => {
    const w = await seeded();
    await put(w.t.ctx, w.ada.principal, { kind: 'SW', title: 'Show the gateway on the map', owner: 'me' }, 'p3');
    await link(w.t.ctx, w.b, 'ADA-2', { rel: 'waits-on', target: 'run:orrery#r1' }, 'l2');
    await ask(w.t.ctx, w.b, 'ADA-2', '**Which map shows it?**', 'a2', { asks: 'choice', choices: [{ pick: true, because: 'It is the one people open.', label: 'The shop map', line: 'Where the gateway sits.' }, { label: 'A new map', line: 'One for the network.' }], header: 'A question', why: 'The plan names it.' });
    expect((await findItem(w.t.ctx, w.ada.principal, 'ADA-2')).item.waiter).toBeNull();
    await answerQuestion(w.t.ctx, w.ada.principal, 'ADA-2', { option: 'The shop map' }, 'q2');
    await w.approved();
    await wakePass(w.t.ctx);
    const s = (await findItem(w.t.ctx, w.ada.principal, 'ADA-2')).item;
    expect(s.resume).toBeNull();
    const woke = await w.t.ctx.db.query<{ data: Record<string, unknown> }>("select data from event_outbox where type = 'vantage.item.woke' and data ->> 'item' = 'ADA-2'");
    expect(woke).toHaveLength(0);
  });

  test('the fold keeps the run an old wait event names only when that run held the item', async () => {
    const w = await seeded();
    await put(w.t.ctx, w.ada.principal, { kind: 'SW', title: 'Name the gateway', owner: 'me' }, 'p3');
    const before = (await stateById(w.t.ctx.db, (await findItem(w.t.ctx, w.ada.principal, 'ADA-2')).item.id))!;
    const old: ItemEvent = { position: before.events + 1, id: 'old-wait', itemId: before.id, at: new Date().toISOString(), data: { type: 'linked', rel: 'waits-on', target: 'run:orrery#r1', by: { run: 'run-b', agentId: w.two.id, userId: w.ada.principal.userId } } };
    expect(fold(before, old, before.orgId).waiter).toBeNull();
    const held = { ...before, claim: { userId: w.ada.principal.userId, agentId: w.two.id, run: 'run-b', until: new Date(Date.now() + 3_600_000).toISOString() } };
    expect(fold(held, old, before.orgId).waiter).toMatchObject({ run: 'run-b' });
  });
});

describe('a listener on a person machine', () => {
  test('hears only the wakes of sessions started on its own machine', async () => {
    const w = await seeded();
    await w.approved();
    const p = w.ada.principal;
    expect(await listenerBeat(w.t.ctx.db, { orgId: p.orgId, userId: p.userId, machine: 'laptop-2', apps: ['claude'] })).toEqual([]);
    expect(await listenerBeat(w.t.ctx.db, { orgId: p.orgId, userId: p.userId, machine: 'laptop-1', apps: ['t3'] })).toMatchObject([{ item: 'ADA-1', run: 'run-a', seat: SEAT }]);
  });

  test('its machine key opens the beat alone, a shell reads the wake in plain lines, and only an admin quiets it', async () => {
    const w = await seeded();
    await w.approved();
    const p = w.ada.principal;
    const key = 'k'.repeat(64);
    await registerListenerKey(w.t.ctx.db, p, key);
    const as = { authorization: `Bearer ${LISTENER_KEY_BEARER}${key}` };
    const beatAs = (headers: Record<string, string>) => w.t.json('/api/v1/listeners/beat', { method: 'POST', headers: { ...headers, accept: 'text/plain' }, body: JSON.stringify({ machine: 'laptop-1', apps: ['t3'] }) });
    const [head, wake, more] = String((await beatAs(as)).body['raw']).split('\n');
    expect(head).toBe('on 15');
    expect(wake?.split('\t')).toEqual(['wake', expect.stringMatching(/^ADA-1:run-a:/), 't3', 'thread-1', '/work/shop', 'ADA-1', 'Vantage: the wait on ADA-1 (Put the shop behind the gateway) ended. Run r1 in orrery ended well. https://catalog.example.com/actions/runs/r1 Claim ADA-1 again, read where it stands, and go on where you stopped.']);
    expect(more).toBe('');
    // The key is no sign-in anywhere else, and a key the hub never kept opens nothing.
    expect((await w.t.json('/api/v1/workspaces', { headers: as })).status).toBe(401);
    expect((await beatAs({ authorization: `Bearer ${LISTENER_KEY_BEARER}${'x'.repeat(64)}` })).status).toBe(401);
    // An admin turns this person's listener off: it hears no wake, and the machine no longer holds an item while it sleeps.
    const admin = await w.t.bearer('root', { system: 'platform' });
    const turn = (on: boolean) => w.t.json(`/api/v1/admin/users/${p.userId}`, { method: 'PATCH', headers: admin.headers, body: JSON.stringify({ listener: on }) });
    expect((await turn(false)).status).toBe(200);
    expect((await beatAs(as)).body['raw']).toBe('off 300\n');
    expect(await w.t.ctx.db.query('select 1 from listeners where user_id = $1', [p.userId])).toEqual([]);
    // On again for the person, then off for the whole hub.
    await turn(true);
    expect(String((await beatAs(as)).body['raw'])).toStartWith('on 15\nwake\t');
    await saveHubSettings(w.t.ctx, p.orgId, { ...settingsOf(await hubPolicy(w.t.ctx, p.orgId)), listeners: { on: false } });
    expect((await beatAs(w.ada.headers)).body).toMatchObject({ raw: 'off 300\n' });
  });

  test('the hub keeps how each wake ended: no listener when made, picked by a beat, landed by the listener, and a turn on its thread, which a late report never undoes; news before that turn folds into the wake', async () => {
    const w = await seeded();
    const p = w.ada.principal;
    await w.approved();
    const outcome = async () => (await w.t.ctx.db.query<{ id: string; outcome: string | null; reason: string | null }>('select id, outcome, reason from wake_outcomes'))[0]!;
    expect(await outcome()).toMatchObject({ outcome: 'no-listener', reason: 'nothing on laptop-1 is listening for the hub' });
    expect((await wakesThing(w.t.ctx, p)).text).toContain('- ADA-1 on laptop-1, t3, ');
    const key = 'k'.repeat(64);
    await registerListenerKey(w.t.ctx.db, p, key);
    const as = { authorization: `Bearer ${LISTENER_KEY_BEARER}${key}` };
    await w.t.json('/api/v1/listeners/beat', { method: 'POST', headers: { ...as, accept: 'text/plain' }, body: JSON.stringify({ machine: 'laptop-1', apps: ['t3'] }) });
    const { id } = await outcome();
    expect(await outcome()).toMatchObject({ outcome: null });
    const report = (o: string) => w.t.json('/api/v1/listeners/wakes', { method: 'POST', headers: as, body: JSON.stringify({ id, outcome: o }) });
    expect((await report('landed')).body).toEqual({ kept: true });
    // News that comes before the landed wake's turn folds into it; once a turn ran, the next news wakes the session again.
    const same = { orgId: p.orgId, itemId: (await w.t.ctx.db.query<{ item_id: string }>('select item_id from wake_outcomes'))[0]!.item_id, run: 'run-a' };
    expect(await folds(w.t.ctx.db, same)).toBe(true);
    // The conversation resumed in a new process on the same thread starts its turn.
    const again = w.run(w.one, 'run-a2');
    await beat(w.t.ctx, again, undefined, { ...SEAT, session: 'session-1b' });
    await setTurn(w.t.ctx, again, 'run-a2', 'agent');
    await report('failed');
    expect(await outcome()).toMatchObject({ outcome: 'turn' });
    expect(await folds(w.t.ctx.db, same)).toBe(false);
    const read = (await wakesThing(w.t.ctx, p)).text;
    expect(read).toContain('1 of 1 started a turn (100%)');
    expect(read).toContain('## Failed or never landed\n\nNone.');
  });

  test('while its machine sleeps, the item waits for that session; once it wakes, it has a hold to resume it', async () => {
    const w = await seeded();
    const p = w.ada.principal;
    await listenerBeat(w.t.ctx.db, { orgId: p.orgId, userId: p.userId, machine: 'laptop-1', apps: ['t3'] });
    // The laptop sleeps: its session and its listener go quiet, and the wake comes meanwhile.
    await w.quiet('run-a');
    await w.t.ctx.db.query("update listeners set seen_at = now() - interval '3 hours'");
    await w.approved();
    await w.holdRanOut();
    expect((await refusal(claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c2'))).status).toBe(409);
    // It wakes: its listener hears the wake, and the hold lasts a while longer from now.
    expect(await listenerBeat(w.t.ctx.db, { orgId: p.orgId, userId: p.userId, machine: 'laptop-1', apps: ['t3'] })).toMatchObject([{ item: 'ADA-1' }]);
    expect((await refusal(claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c3'))).status).toBe(409);
    // Awake past the hold and nothing resumed it: a new session may take it.
    await w.t.ctx.db.query("update listeners set awake_since = now() - interval '1 hour'");
    await claim(w.t.ctx, w.b, 'ADA-1', undefined, 'c4');
  });
});
