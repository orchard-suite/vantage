/** Agents lists a session once it claims an item (VAN-3169): a conversation has no lane; the acts of a run are marks; and a hub job is apart from a session, listed where it acted. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { note, put } from '../tracking/write.ts';
import { link } from '../tracking/link-write.ts';
import { claim } from '../tracking/work.ts';
import { beat, nameRun } from '../tracking/liveness.ts';
import { runWhole } from '../tracking/runs.ts';
import { floorDays, floorRuns } from './read.ts';
import { runOnFloor } from './agents.ts';
import { runMarks } from './spans.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const HOUR = 3_600_000;

/** An author with two items and an agent on a laptop, and a stranger who reads none of it. */
const floor = world(async (t) => {
  const me = await t.bearer('author');
  const other = await t.bearer('stranger');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  return { me, other, agentId: agent.id, wsId, slug: ws.slug };
});

async function seeded() {
  const t = await floor();
  const { me, other, agentId, wsId, slug } = t.made;
  const run = (id: string): Principal => ({ ...me.principal, agent: { id: agentId, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
  return { t, me, other, run, wsId, slug };
}

const refusal = (p: Promise<unknown>): Promise<HttpError> => p.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const ids = (runs: readonly { id: string }[]): string[] => runs.map((r) => r.id).sort();

describe('Agents lists the sessions that claimed an item', () => {
  test('a session that claimed nothing is a conversation: no lane for its person or anyone, and a lane once it claims', async () => {
    const { t, me, other, run, wsId } = await seeded();
    const quiet = run('sess-1');
    await beat(t.ctx, quiet, undefined);
    await nameRun(t.ctx, quiet, 'sess-1', 'Why is the checkout test flaky?\nSecond line.');
    // One that noted, linked, and filed an item planned and talked; it took no work.
    const talk = run('sess-talk');
    await beat(t.ctx, talk, undefined);
    await note(t.ctx, talk, 'AUTH-1', 'The cache key leaves out the currency.', 'n1');
    await link(t.ctx, talk, 'AUTH-2', { rel: 'relates', target: 'AUTH-1' }, 'l1');
    await put(t.ctx, talk, { kind: 'SW', title: 'Key the cache by currency', owner: 'me' }, 'p9');
    expect(await floorRuns(t.ctx, me.principal)).toEqual([]);
    expect(await floorRuns(t.ctx, me.principal, { workspace: wsId })).toEqual([]);
    expect(await floorRuns(t.ctx, other.principal)).toEqual([]);
    expect(await floorDays(t.ctx, me.principal)).toEqual([]);
    // The hub keeps each as a run: its own page opens for its person, and for nobody else.
    expect([(await runOnFloor(t.ctx, me.principal, 'sess-1'))?.name, (await runOnFloor(t.ctx, me.principal, 'sess-talk'))?.items]).toEqual(['Why is the checkout test flaky?', 3]);
    expect(await runOnFloor(t.ctx, other.principal, 'sess-1')).toBeUndefined();
    const whole = await runWhole(t.ctx, me.principal, 'sess-1');
    expect([whole.id, whole.items.length]).toEqual(['sess-1', 0]);
    expect((await refusal(runWhole(t.ctx, other.principal, 'sess-1'))).status).toBe(404);
    // Its first claim makes it a run, whole: what it did before draws on its lane as marks.
    await claim(t.ctx, talk, 'AUTH-2', undefined, 'c1');
    expect((await floorRuns(t.ctx, me.principal)).map((r) => [r.id, r.item?.key, r.claimed])).toEqual([['sess-talk', 'AUTH-2', true]]);
    expect(await floorDays(t.ctx, me.principal)).toHaveLength(1);
  });

  test('a title is its person\'s alone: a reader of the run\'s item sees the run, never what its person asked', async () => {
    const { t, me, run, slug } = await seeded();
    const s = run('sess-2');
    await beat(t.ctx, s, undefined);
    await nameRun(t.ctx, s, 'sess-2', 'A private first line');
    await claim(t.ctx, s, 'AUTH-1', undefined, 'c1');
    const mate = await t.bearer('mate');
    expect((await t.json(`/api/v1/workspaces/${slug}/members`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ members: [{ who: 'mate@example.com', role: 'author' }] }) })).status).toBe(200);
    const seen = (await floorRuns(t.ctx, mate.principal)).find((r) => r.id === 'sess-2');
    expect(seen?.name).toBeDefined();
    expect(seen!.name).not.toContain('private');
    expect((await floorRuns(t.ctx, me.principal))[0]!.name).toBe('A private first line');
  });

  test('a run is listed where it claimed, and each other act is a mark; a hold is never one', async () => {
    const { t, me, other, run } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    await note(t.ctx, a, 'AUTH-2', 'The read path skips the cache on a miss.', 'n1');
    await link(t.ctx, a, 'AUTH-2', { rel: 'relates', target: 'AUTH-1' }, 'l1');
    expect(ids(await floorRuns(t.ctx, me.principal))).toEqual(['run-a']);
    // Narrowed to an item, it is that item's run only where it claimed it.
    const item = async (key: string): Promise<string> => (await t.ctx.db.query<{ id: string }>('select id from items where key = $1', [key]))[0]!.id;
    expect(ids(await floorRuns(t.ctx, me.principal, { item: await item('AUTH-1') }))).toEqual(['run-a']);
    expect(await floorRuns(t.ctx, me.principal, { item: await item('AUTH-2') })).toEqual([]);
    const [from, to] = [new Date(Date.now() - HOUR), new Date(Date.now() + HOUR)];
    const marks = await runMarks(t.ctx, me.principal, ['run-a'], from, to);
    expect(marks.map((m) => [m.run, m.key])).toEqual([['run-a', 'AUTH-2'], ['run-a', 'AUTH-2']]);
    expect(marks[0]!.what).toContain('The read path skips the cache');
    expect(marks.every((m) => m.what.length > 0)).toBe(true);
    // Outside the day, and to a person who reads none of its items, there is none.
    expect(await runMarks(t.ctx, me.principal, ['run-a'], new Date(Date.now() + HOUR), new Date(Date.now() + 2 * HOUR))).toEqual([]);
    expect(await runMarks(t.ctx, other.principal, ['run-a'], from, to)).toEqual([]);
  });

  test('a run a delegation job or a delegation started is a job, on every path that first hears of it', async () => {
    const { t, me, run } = await seeded();
    const routine: Principal = { ...run('job-ins_1-01'), background: { kind: 'routine', ref: 'ins_1' } };
    await note(t.ctx, routine, 'AUTH-1', 'Nothing shipped since the last close.', 'n1');
    const delegated: Principal = { ...run('routine-7-02'), background: { kind: 'delegation', ref: '7' } };
    await beat(t.ctx, delegated, undefined);
    await claim(t.ctx, delegated, 'AUTH-2', undefined, 'c2');
    const session = run('sess-3');
    await claim(t.ctx, session, 'AUTH-1', undefined, 'c1');
    const by = new Map((await floorRuns(t.ctx, me.principal)).map((r) => [r.id, r]));
    expect([by.get('job-ins_1-01')!.job, by.get('routine-7-02')!.job, by.get('sess-3')!.job]).toEqual(['routine', 'delegation', null]);
    // A job is named for its agent when the hub holds no routine by that name.
    expect([by.get('job-ins_1-01')!.name, by.get('routine-7-02')!.name]).toEqual(['shop', 'shop']);
  });
});
