/** Routines, budgets, and undo (VAN-3054): who makes a routine, what fires it and what the broker hears, budgets in the queue, and a run taken back in one act. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { queue, queueText } from './queue.ts';
import { link, move, put } from './write.ts';
import { claim, finish } from './work.ts';
import { GRANT_NOTE_MAX, grantStanding } from './standing-write.ts';
import { actOnRoutine, makeRoutine, ROUTINE_NAME_MAX, ROUTINE_NOTE_MAX } from './routine-write.ts';
import { rebuildRoutine } from './routine.ts';
import { fireRoutines, fireScheduled } from './routine-fire.ts';
import { undoRun } from './undo.ts';
import { append, HUB, stateById } from './store.ts';
import { itemTransaction } from './feed.ts';
import { read } from '../text/read.ts';
import { patch, write } from '../text/change.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
const OPTS = { surface: 'mcp' as const };

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.ctx.db.query("insert into workspace_grants (workspace_id, subject_kind, subject_id, role) select $1, 'user', $2, 'author' on conflict do nothing", [wsId, bob.principal.userId]).catch(() => undefined);
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com'), scope('checkout', 'payments')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'checkout');
  const row = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
  const s = await grantStanding(t.ctx, ada.principal, { agent: row.id, scope: 'payments', policy: ['file', 'link', 'status'], ends: nextYear });
  return { ada, bob, ws, agentId: row.id, delegation: s.number };
}, { env: { BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) } });

async function seeded() {
  const t = await shop();
  const { ada, agentId } = t.made;
  /** The agent working a run a routine fired, under the run id the event named. */
  const runner = (run: string): Principal => ({ ...ada.principal, agent: { id: agentId, label: 'runner on box-1' }, surface: 'mcp', run, background: { kind: 'routine', ref: '1' } });
  const fires = () => t.ctx.db.query<{ run: string; items: string[]; held: string | null }>('select run, items, held from routine_fires order by at, id');
  const broker = () => t.ctx.db.query<{ type: string; subject: string; data: Record<string, unknown>; extensions: Record<string, unknown> }>("select type, subject, data, extensions from event_outbox where type like 'vantage.routine.%' order by created_at, id");
  return { t, ...t.made, runner, fires, broker };
}

describe('routines', () => {
  test("only the delegation's grantor makes one, never an agent; its row is what its events fold to; pause and end stop it", async () => {
    const { t, ada, bob, delegation, runner, agentId } = await seeded();
    expect((await refusal(makeRoutine(t.ctx, bob.principal, { delegation, name: 'Start building', on: 'moved', kind: 'SW', to: 'doing' }))).status).toBe(404);
    expect((await refusal(makeRoutine(t.ctx, runner('r0'), { delegation, name: 'Start building', on: 'moved', kind: 'SW', to: 'doing' }))).message).toContain("a person's act");
    expect((await refusal(makeRoutine(t.ctx, ada.principal, { delegation, name: 'Start building', on: 'moved', kind: 'SW', to: 'building' }))).message).toContain('ada/shop-work has no state building');
    expect((await refusal(makeRoutine(t.ctx, ada.principal, { delegation, name: 'Weekly', on: 'schedule', cron: 'every monday' }))).message).toContain('cron');
    expect((await refusal(makeRoutine(t.ctx, ada.principal, { delegation, name: 'w'.repeat(ROUTINE_NAME_MAX + 1), on: 'moved', kind: 'SW', to: 'doing' }))).message).toStartWith(`this name is ${ROUTINE_NAME_MAX + 1} characters; a delegation job's name`);
    expect((await refusal(makeRoutine(t.ctx, ada.principal, { delegation, name: 'Start building', note: 'w'.repeat(ROUTINE_NOTE_MAX + 1), on: 'moved', kind: 'SW', to: 'doing' }))).message).toStartWith(`this note is ${ROUTINE_NOTE_MAX + 1} characters; a delegation job's note`);
    expect((await refusal(grantStanding(t.ctx, ada.principal, { agent: agentId, scope: 'payments', policy: ['file'], ends: nextYear, note: 'w'.repeat(GRANT_NOTE_MAX + 1) }))).message).toStartWith(`this note is ${GRANT_NOTE_MAX + 1} characters; a delegation's note`);
    const r = await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Start building', on: 'moved', kind: 'SW', to: 'doing' });
    expect(r).toMatchObject({ number: 1, trigger: { on: 'moved', kind: 'ada/shop-work', to: 'doing' }, handout: 'one', pack: 1 });
    expect((await actOnRoutine(t.ctx, ada.principal, 1, { pause: true })).routine.paused).toBe(true);
    expect((await actOnRoutine(t.ctx, ada.principal, 1, { change: { name: 'Start work', handout: 'pack', pack: 5 } })).routine).toMatchObject({ name: 'Start work', handout: 'pack', pack: 5 });
    await actOnRoutine(t.ctx, ada.principal, 1, { end: true });
    const { folded, stored } = await rebuildRoutine(t.ctx.db, r.id);
    expect(folded).toEqual(stored!);
    expect(stored!.endedAt).not.toBeNull();
    expect((await refusal(actOnRoutine(t.ctx, ada.principal, 1, { resume: true }))).status).toBe(409);
  });

  test('as text: a write makes one, a patch of its header changes and pauses it, and #runs lists what it fired', async () => {
    const { t, ada, delegation } = await seeded();
    const [made] = await write(t.ctx, ada.principal, [{ address: 'routines', text: `---\ndelegation: ${delegation}\nname: Take what moves to doing\non: moved\nkind: SW\nto: doing\n---\nPick up whatever starts.` }], undefined, OPTS);
    expect(made).toMatchObject({ address: 'routines/1', status: 'created' });
    const text = (await readThing(t.ctx, ada.principal, parseAddress('routines/1'))).text;
    expect(text).toContain('on: moved');
    expect(text).toContain('Pick up whatever starts.');
    // Read and written back unchanged, it changes nothing.
    expect((await write(t.ctx, ada.principal, [{ address: 'routines/1', text }], undefined, OPTS))[0]!.status).toBe('unchanged');
    const [paused] = await patch(t.ctx, ada.principal, [{ address: 'routines/1', old: 'state: on', new: 'state: paused' }, { address: 'routines/1', old: 'to: doing', new: 'to: review' }], OPTS);
    expect(paused).toMatchObject({ status: 'saved' });
    expect((await read(t.ctx, ada.principal, ['routines/1'])).text).toContain('to: review');
    expect((await read(t.ctx, ada.principal, ['routines'])).text).toContain('routines/1  paused  Take what moves to doing');
    expect((await read(t.ctx, ada.principal, ['routines/1#runs'])).text).toContain('has not fired yet');
  });

  test('a move into its column fires it: one broker event names the delegation job, its item, and the run; its own agent and a lookalike do not', async () => {
    const { t, ada, delegation, agentId, runner, fires, broker } = await seeded();
    await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Take what starts', on: 'moved', kind: 'SW', to: 'doing' });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Drop the old cart', owner: 'me' }, 'p2');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    await move(t.ctx, ada.principal, 'ADA-2', { to: 'dropped', note: 'not needed' }, 'm2');
    const first = await fireRoutines(t.ctx, ada.principal.orgId);
    expect(first.fired.map((f) => f.items)).toEqual([['ADA-1']]);
    const [ev] = (await broker()).filter((e) => e.type === 'vantage.routine.fired');
    expect(ev).toMatchObject({ type: 'vantage.routine.fired', subject: 'routines/1', data: { routine: 1, delegation, agent: `agent:${agentId}`, items: ['ADA-1'], run: first.fired[0]!.run, runKind: 'routine:1', handout: 'one' } });
    expect(ev!.extensions).toMatchObject({ actor: 'system:hub', effects: ['ADA-1'] });
    // The run works it under the hub's run id, so the routine reads its claims back.
    await claim(t.ctx, runner(first.fired[0]!.run), 'ADA-1', undefined, 'c1');
    await finish(t.ctx, runner(first.fired[0]!.run), 'ADA-1', { run: { summary: 'Cached them.', proof: [], cost: { amount: 0.4, currency: 'USD', tokens: 1200 } } }, 'f1');
    // A move its own agent makes never fires it again; nothing else moved.
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'done' }, 'm3').catch(() => undefined);
    expect((await fireRoutines(t.ctx, ada.principal.orgId)).fired).toEqual([]);
    expect((await fires()).length).toBe(1);
    const runs = (await read(t.ctx, ada.principal, ['routines/1#runs'])).text;
    expect(runs).toContain(`run ${first.fired[0]!.run} on moved of ADA-1: ADA-1`);
    expect(runs).toContain('cost 0.40 USD, 1200 tokens');
  });

  test('an item delegated to its agent by name fires it; a query delegation job fires only on what it matches; a pack hands several items to one run', async () => {
    const { t, ada, delegation, agentId, fires } = await seeded();
    await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Handed to me', on: 'delegated' });
    await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Big new work', on: 'event', events: ['created'], query: 'label: size=large', handout: 'pack', pack: 2 });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Small fix', owner: 'me', labels: { size: 'small' } }, 'p1');
    for (const [i, title] of ['Rewrite checkout', 'Move the ledger', 'Split the cart'].entries()) await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me', labels: { size: 'large' } }, `q${i}`);
    await put(t.ctx, ada.principal, { item: 'ADA-1', delegate: agentId }, 'd1');
    const got = await fireRoutines(t.ctx, ada.principal.orgId);
    expect(got.fired.map((f) => [f.routine, f.items])).toEqual([[1, ['ADA-1']], [2, ['ADA-2', 'ADA-3']], [2, ['ADA-4']]]);
    expect((await fires()).every((f) => f.held === null)).toBe(true);
  });

  test("a run the item waited on ending fires a delegation job on waited, so the owner's agent goes on (VANR-380)", async () => {
    const { t, ada, delegation } = await seeded();
    await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Go on after a run', on: 'event', events: ['waited'], query: 'state: open' });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Put the shop behind the gateway', owner: 'me' }, 'p1');
    await fireRoutines(t.ctx, ada.principal.orgId);
    const id = (await findItem(t.ctx, ada.principal, 'ADA-1')).item.id;
    await itemTransaction(t.ctx.db, async (tx) => {
      const before = (await stateById(tx, id, true))!;
      await append(tx, { orgId: ada.principal.orgId, itemId: id, before, data: { type: 'waited', target: 'run:orrery#r1', state: 'succeeded', well: true }, actor: HUB, key: undefined, answer: 'ended well', named: () => [] });
    });
    expect((await fireRoutines(t.ctx, ada.principal.orgId)).fired.map((f) => f.items)).toEqual([['ADA-1']]);
  });

  test('a schedule fires on its minute, with the open items its query matches, or with none', async () => {
    const { t, ada, delegation, broker } = await seeded();
    const weekly = await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Weekly status', on: 'schedule', cron: '0 9 * * 1' });
    const sweep = await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Sweep open work', on: 'schedule', cron: '0 * * * *', query: 'state: open' });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    expect((await fireScheduled(t.ctx, weekly.id, '2026-12-07T15:00')).map((f) => f.items)).toEqual([[]]);
    expect((await fireScheduled(t.ctx, sweep.id, '2026-12-07T15:00')).map((f) => f.items)).toEqual([['ADA-1']]);
    expect((await broker()).filter((e) => e.type === 'vantage.routine.fired').map((e) => e.extensions['cause'])).toEqual(['schedule:2026-12-07T15:00', 'schedule:2026-12-07T15:00']);
  });
});

describe('budgets', () => {
  test('an agent at its budget gets nothing from the queue, claims nothing new, holds its delegation job back, and its person is told once', async () => {
    const { t, ada, delegation, agentId, runner, fires } = await seeded();
    await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Take what starts', on: 'moved', kind: 'SW', to: 'doing' });
    expect((await write(t.ctx, ada.principal, [{ address: 'budgets', text: `- agent runner on box-1 (${agentId}): 1 USD a day` }], undefined, OPTS))[0]).toMatchObject({ status: 'saved' });
    expect((await read(t.ctx, ada.principal, ['budgets'])).text).toContain(`- agent runner on box-1 (${agentId}): 1 USD a day; 0 USD is used`);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me', delegate: true }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Price the cart', owner: 'me', delegate: true }, 'p2');
    const bot = runner('run-1');
    expect((await queue(t.ctx, bot)).cards.length).toBe(2);
    await claim(t.ctx, bot, 'ADA-1', undefined, 'c1');
    await finish(t.ctx, bot, 'ADA-1', { move: 'dropped', run: { summary: 'Done.', proof: [], cost: { amount: 1.2, currency: 'USD' } } }, 'f1');
    const q = await queue(t.ctx, bot);
    expect(q.cards).toEqual([]);
    expect(queueText(q)).toContain('you reached your budget of 1 USD today, and 1.20 USD is used');
    expect((await refusal(claim(t.ctx, bot, 'ADA-2', undefined, 'c2'))).message).toContain('ADA-2 not claimed: you reached your budget');
    await move(t.ctx, ada.principal, 'ADA-2', { to: 'doing' }, 'm1');
    expect((await fireRoutines(t.ctx, ada.principal.orgId)).fired[0]!.held).toBe('runner on box-1 is at its budget');
    expect((await fires())[0]!.held).not.toBeNull();
    const told = await t.ctx.db.query<{ title: string }>("select title from notifications where user_id = $1 and kind = 'refused'", [ada.principal.userId]);
    expect(told.map((n) => n.title)).toEqual(['runner on box-1 used up its budget']);
    // Lifting the line lifts the budget.
    expect((await write(t.ctx, ada.principal, [{ address: 'budgets', text: '# Budgets\n' }], undefined, OPTS))[0]).toMatchObject({ status: 'saved' });
    expect((await queue(t.ctx, bot)).cards.map((c) => c.key)).toEqual(['ADA-2']);
  });

  test("only the agent's person or an admin sets its budget; a delegation job's is set by its delegation's grantor", async () => {
    const { t, ada, bob, delegation, agentId } = await seeded();
    await makeRoutine(t.ctx, ada.principal, { delegation, name: 'Take what starts', on: 'moved', kind: 'SW', to: 'doing' });
    expect((await write(t.ctx, bob.principal, [{ address: 'budgets', text: `- agent x (${agentId}): 5 runs a day` }], undefined, OPTS))[0]!.status).toBe('refused');
    expect((await write(t.ctx, ada.principal, [{ address: 'budgets', text: '- routine 1: 3 runs a week\n- routine 1: 9 runs a day' }], undefined, OPTS))[0]!.message).toContain('one budget a measure');
    expect((await write(t.ctx, ada.principal, [{ address: 'budgets', text: '- routine 1: 3 runs a week' }], undefined, OPTS))[0]).toMatchObject({ status: 'saved' });
    expect((await read(t.ctx, ada.principal, ['routines/1'])).text).toContain('- 3 runs a week; 0 runs are used');
  });
});

describe('undo a run', () => {
  test('reverses every change the run made as new events, leaves one a person changed since unless named, and never undoes twice', async () => {
    const { t, ada, bob, agentId } = await seeded();
    const run = 'run-undo-1';
    const bot: Principal = { ...ada.principal, agent: { id: agentId, label: 'runner on box-1' }, surface: 'mcp', run };
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Price the cart', owner: 'me' }, 'p2');
    await put(t.ctx, bot, { item: 'ADA-1', title: 'Cache every price', labels: { size: 'large' } }, 'b1');
    await link(t.ctx, bot, 'ADA-1', { rel: 'relates', target: 'ADA-2' }, 'b2');
    await put(t.ctx, bot, { item: 'ADA-2', title: 'Price the whole cart' }, 'b3');
    await move(t.ctx, bot, 'ADA-2', { to: 'doing' }, 'b4');
    // A person changes ADA-2's title after the run did.
    await put(t.ctx, ada.principal, { item: 'ADA-2', title: 'Price the cart, taxes too' }, 'a1');
    expect((await refusal(undoRun(t.ctx, bob.principal, run, {}, 'u0'))).status).toBe(403);
    expect((await refusal(undoRun(t.ctx, bot, run, {}, 'u0'))).message).toContain("a person's act");
    const preview = (await undoRun(t.ctx, ada.principal, run, { preview: true }, 'u1')).line;
    expect(preview).toContain('would undo 2 changes');
    expect(preview).toContain('linked relates ADA-2');
    expect(preview).toContain('left 1 someone changed since');
    expect(preview).toContain('cannot be undone: ADA-2@');
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.title).toBe('Cache every price');
    const done = await undoRun(t.ctx, ada.principal, run, {}, 'u2');
    expect(done.line).toContain('undid 2 changes');
    const one = (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
    expect(one.title).toBe('Cache the prices');
    expect(one.labels['size']).toBeUndefined();
    expect(one.links).toEqual([]);
    expect((await findItem(t.ctx, ada.principal, 'ADA-2')).item.title).toBe('Price the cart, taxes too');
    expect((await read(t.ctx, ada.principal, ['ADA-1#notes'])).text).toContain(`Undid 2 changes run ${run} made here.`);
    // Undone once, the same changes are never undone again; the one left is undone when named.
    expect((await undoRun(t.ctx, ada.principal, run, {}, 'u3')).line).toContain('nothing to undo');
    const left = /ADA-2@(\d+) changed title/.exec(preview)![1]!;
    expect((await undoRun(t.ctx, ada.principal, run, { positions: [Number(left)] }, 'u4')).line).toContain('undid 1 change');
    expect((await findItem(t.ctx, ada.principal, 'ADA-2')).item.title).toBe('Price the cart');
  });
});
