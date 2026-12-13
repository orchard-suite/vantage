/** Agents shows every session (VAN-3167): one with no item, to its own person; the acts of a run as marks; and a hub job apart from a session. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { note, put } from '../tracking/write.ts';
import { link } from '../tracking/link-write.ts';
import { claim } from '../tracking/work.ts';
import { beat, nameRun } from '../tracking/liveness.ts';
import { runWhole } from '../tracking/runs.ts';
import { floorRuns } from './read.ts';
import { runMarks } from './spans.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const HOUR = 3_600_000;

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author');
  const other = await t.bearer('stranger');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const run = (id: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  return { t, me, other, run, wsId, slug: ws.slug };
}

const refusal = (p: Promise<unknown>): Promise<HttpError> => p.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const ids = (runs: readonly { id: string }[]): string[] => runs.map((r) => r.id).sort();

describe('Agents shows every session', () => {
  test('a session that touched no item is its own person\'s to see, by what they first asked, and nobody else\'s', async () => {
    const { t, me, other, run, wsId } = await seeded();
    const s = run('sess-1');
    await beat(t.ctx, s, undefined);
    await nameRun(t.ctx, s, 'sess-1', 'Why is the checkout test flaky?\nSecond line.');
    const mine = await floorRuns(t.ctx, me.principal, { sessions: true });
    expect(mine.map((r) => [r.id, r.name, r.item, r.job, r.live])).toEqual([['sess-1', 'Why is the checkout test flaky?', null, null, true]]);
    // A read that asks for no sessions, and one narrowed to items, list only runs that worked on an item.
    expect(await floorRuns(t.ctx, me.principal)).toEqual([]);
    expect(await floorRuns(t.ctx, me.principal, { sessions: true, workspace: wsId })).toEqual([]);
    expect(await floorRuns(t.ctx, other.principal, { sessions: true })).toEqual([]);
    // Its page opens for its person, with no item on it, and for nobody else.
    const whole = await runWhole(t.ctx, me.principal, 'sess-1');
    expect([whole.id, whole.items.length]).toEqual(['sess-1', 0]);
    expect((await refusal(runWhole(t.ctx, other.principal, 'sess-1'))).status).toBe(404);
  });

  test('a title is its person\'s alone: a reader of the run\'s item sees the run, never what its person asked', async () => {
    const { t, me, run, slug } = await seeded();
    const s = run('sess-2');
    await beat(t.ctx, s, undefined);
    await nameRun(t.ctx, s, 'sess-2', 'A private first line');
    await note(t.ctx, s, 'AUTH-1', 'The cache key leaves out the currency.', 'n1');
    const mate = await t.bearer('mate');
    expect((await t.json(`/api/v1/workspaces/${slug}/members`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ members: [{ who: 'mate@example.com', role: 'author' }] }) })).status).toBe(200);
    const seen = (await floorRuns(t.ctx, mate.principal, { sessions: true })).find((r) => r.id === 'sess-2');
    expect(seen?.name).toBeDefined();
    expect(seen!.name).not.toContain('private');
    expect((await floorRuns(t.ctx, me.principal, { sessions: true }))[0]!.name).toBe('A private first line');
  });

  test('a run that only noted and linked is listed, and each act is a mark; a hold is never one', async () => {
    const { t, me, other, run } = await seeded();
    const a = run('run-a');
    await beat(t.ctx, a, undefined);
    await claim(t.ctx, a, 'AUTH-1', undefined, 'c1');
    const b = run('run-b');
    await note(t.ctx, b, 'AUTH-2', 'The read path skips the cache on a miss.', 'n1');
    await link(t.ctx, b, 'AUTH-2', { rel: 'relates', target: 'AUTH-1' }, 'l1');
    expect(ids(await floorRuns(t.ctx, me.principal, { sessions: true }))).toEqual(['run-a', 'run-b']);
    const [from, to] = [new Date(Date.now() - HOUR), new Date(Date.now() + HOUR)];
    const marks = await runMarks(t.ctx, me.principal, ['run-a', 'run-b'], from, to);
    expect(marks.map((m) => [m.run, m.key])).toEqual([['run-b', 'AUTH-2'], ['run-b', 'AUTH-2']]);
    expect(marks[0]!.what).toContain('The read path skips the cache');
    expect(marks.every((m) => m.what.length > 0)).toBe(true);
    // Outside the day, and to a person who reads none of its items, there is none.
    expect(await runMarks(t.ctx, me.principal, ['run-b'], new Date(Date.now() + HOUR), new Date(Date.now() + 2 * HOUR))).toEqual([]);
    expect(await runMarks(t.ctx, other.principal, ['run-b'], from, to)).toEqual([]);
  });

  test('a run a routine or a delegation started is a job, on every path that first hears of it', async () => {
    const { t, me, run } = await seeded();
    const routine: Principal = { ...run('job-ins_1-01'), background: { kind: 'routine', ref: 'ins_1' } };
    await note(t.ctx, routine, 'AUTH-1', 'Nothing shipped since the last close.', 'n1');
    const delegated: Principal = { ...run('routine-7-02'), background: { kind: 'delegation', ref: '7' } };
    await beat(t.ctx, delegated, undefined);
    await claim(t.ctx, delegated, 'AUTH-2', undefined, 'c2');
    const session = run('sess-3');
    await claim(t.ctx, session, 'AUTH-1', undefined, 'c1');
    const by = new Map((await floorRuns(t.ctx, me.principal, { sessions: true })).map((r) => [r.id, r]));
    expect([by.get('job-ins_1-01')!.job, by.get('routine-7-02')!.job, by.get('sess-3')!.job]).toEqual(['routine', 'delegation', null]);
    // A job is named for its agent when the hub holds no routine by that name.
    expect([by.get('job-ins_1-01')!.name, by.get('routine-7-02')!.name]).toEqual(['shop', 'shop']);
  });
});
