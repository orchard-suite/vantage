import { describe, expect, test } from 'bun:test';
import { world } from '../../testing.ts';
import { createAgent } from '../../auth/agents.ts';
import type { Principal } from '../../auth/principal.ts';
import { put } from '../../tracking/write.ts';
import { claim } from '../../tracking/work.ts';
import { windowOf } from '../read.ts';
import { asksSource } from './asks.ts';
import { runsSource } from './runs.ts';
import { seeded } from '../../jobs/fixture.ts';
import { makeRule } from '../../jobs/rules.ts';
import { liveInstalls } from '../../jobs/install.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const none = { reads: () => undefined };

/** Ada's Shop space, where Bob holds SW-1 and asked her which cache. */
const asked = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const call = async (headers: Record<string, string>, method: string, path: string, body?: unknown): Promise<void> => {
    const r = await t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    if (r.status >= 300) throw new Error(`${method} ${path} answered ${r.status}: ${JSON.stringify(r.body)}`);
  };
  await call(ada.headers, 'POST', '/workspaces', { name: 'Shop' });
  await call(ada.headers, 'POST', '/workspaces/shop/documents', { yaml: WORK });
  await call(ada.headers, 'POST', '/workspaces/shop/grants', { role: 'author', subjectKind: 'user', subjectId: bob.principal.userId });
  await call(ada.headers, 'PUT', '/items', { kind: 'SW', title: 'Cache the prices', owner: 'ada@example.com' });
  await call(bob.headers, 'POST', '/items/SW-1/hold', { person: 'me' });
  await call(bob.headers, 'POST', '/items/SW-1/move', { to: 'doing' });
  await call(bob.headers, 'POST', '/items/SW-1/move', { ask: 'Which cache?', header: 'Cache', why: 'The work waits on it.', words: true });
  return {};
});

describe('the asks and runs sources', () => {
  test("a person's day holds the asks that came to them today, with their lanes, and their agents' runs to now", async () => {
    const t = await asked();
    const ada = await t.bearer('ada');
    const bob = await t.bearer('bob');
    const asks = await asksSource.read(t.ctx, ada.principal, windowOf(), none);
    expect(asks.activity.map((a) => [a.kind, a.key, a.lane, a.href?.startsWith('/inbox')])).toEqual([['asked', 'SW-1', 'answer', true]]);
    expect((await asksSource.read(t.ctx, bob.principal, windowOf(), none)).activity).toEqual([]);

    const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
    const runner: Principal = { ...ada.principal, agent: { id: agent.id, label: 'runner on box-1' }, surface: 'mcp', run: 'run-1' };
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Tidy the cart', owner: 'me' }, 'p1');
    await claim(t.ctx, runner, 'SW-2', 60, 'c1');
    const runs = await runsSource.read(t.ctx, ada.principal, windowOf(), none);
    // The day names a run by the work, never by the agent, and its claim is a moment on it.
    expect(runs.activity.map((a) => [a.kind, a.title, a.run, a.key, a.piece?.moments?.map((x) => x.kind)])).toEqual([['run', 'Tidy the cart', 'working', 'SW-2', ['claimed']]]);
    const r = runs.activity[0]!;
    expect(Date.parse(r.end!)).toBeGreaterThanOrEqual(Date.parse(r.at));
    expect((await runsSource.read(t.ctx, bob.principal, windowOf(), none)).activity).toEqual([]);
  });

  test("a job's run that fired for the person today is on their Agents lane, a mark at its time once it is done", async () => {
    const { t, ada, bob } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ('f-1', $1, $2, $3, 'job-run-1', '{}', now())", [ada.principal.orgId, install.id, bob.principal.userId]);
    const runs = await runsSource.read(t.ctx, bob.principal, windowOf(), none);
    expect(runs.activity.map((a) => [a.kind, a.title, a.id])).toEqual([['run', 'day-brief', 'job:job-run-1']]);
    expect((await runsSource.read(t.ctx, ada.principal, windowOf(), none)).activity).toEqual([]);
  });
});
