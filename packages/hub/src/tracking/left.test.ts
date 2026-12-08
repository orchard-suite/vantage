/** What is left of a run's hand-out (VAN-3131): a run works all it was handed, and stops only where the turn is a person's. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { move, put } from './write.ts';
import { claim } from './work.ts';
import { ask } from './questions.ts';
import { leftOf } from './left.ts';

const KINDS = [
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SR, SW] }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
];

/**
 * An outcome with four parts, and an outcome it waits on. One part waits
 * on another, one is another person's, and one asks its person a question.
 */
async function world() {
  const t = await testApp();
  const me = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...me.headers }, body: JSON.stringify(body) });
  for (const yaml of KINDS) expect((await send('POST', `/workspaces/${ws.slug}/documents`, { yaml })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [bob.principal.userId, ws.slug]);
  await put(t.ctx, me.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'r1');
  await put(t.ctx, me.principal, { kind: 'SR', title: 'Lease the store', owner: 'me' }, 'r2');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Stock the shelves', owner: 'me', parent: 'SR-1' }, 'w1');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Price the stock', owner: 'me', parent: 'SR-1' }, 'w2');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Paint the sign', owner: 'bob@example.com', parent: 'SR-1' }, 'w3');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Pick the opening day', owner: 'me', parent: 'SR-1' }, 'w4');
  expect((await send('POST', '/items/SW-2/links', { rel: 'waits-on', target: 'SW-1' })).status).toBe(200);
  expect((await send('POST', '/items/SR-1/links', { rel: 'waits-on', target: 'SR-2' })).status).toBe(200);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const session = (run: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run });
  return { t, me, bob, a: session('run-aaaa1111'), b: session('run-bbbb2222') };
}

const keys = (xs: readonly { key: string }[]): string[] => xs.map((x) => x.key);

describe("what is left of a run's hand-out", () => {
  test('an outcome handed out brings its parts and the work it waits on; each piece stands as next, after, or a person’s', async () => {
    const { t, me, a } = await world();
    await claim(t.ctx, a, 'SW-1', undefined, 'c1', { name: 'Open the shop', words: 'go: build all of SR-1', items: ['SR-1'] });
    await claim(t.ctx, me.principal, 'SW-4', undefined, 'c4');
    await move(t.ctx, me.principal, 'SW-4', { to: 'doing' }, 'm4');
    await ask(t.ctx, me.principal, 'SW-4', 'Which day do we open?', 'q4');
    const left = await leftOf(t.ctx, me.principal, 'run-aaaa1111');
    expect(left.handout).toBe('Open the shop');
    // SR-1 is carried by its parts; SW-3 is Bob's and stays out.
    expect(keys(left.next)).toEqual(['SW-1', 'SR-2']);
    expect(keys(left.after)).toEqual(['SW-2']);
    expect(keys(left.person)).toEqual(['SW-4']);
    expect(left.person[0]!.why).toContain('to answer its question');
    expect(left.next[0]!.url).toContain('/work/SW-1');
  });

  test('a piece another run holds is not this run’s; a run with no hand-out, or another person’s, has nothing left', async () => {
    const { t, me, bob, a, b } = await world();
    await claim(t.ctx, a, 'SW-1', undefined, 'c1', { words: 'all of SR-1', items: ['SR-1'] });
    await claim(t.ctx, b, 'SR-2', undefined, 'c2', { words: 'SR-2 alone', items: ['SR-2'] });
    const left = await leftOf(t.ctx, me.principal, 'run-aaaa1111');
    expect(keys(left.person)).toContain('SR-2');
    expect(left.person.find((x) => x.key === 'SR-2')!.why).toBe('another run holds it');
    expect(keys((await leftOf(t.ctx, me.principal, 'run-bbbb2222')).next)).toEqual(['SR-2']);
    expect(await leftOf(t.ctx, me.principal, 'run-none')).toEqual({ next: [], after: [], person: [], more: 0 });
    expect((await leftOf(t.ctx, bob.principal, 'run-aaaa1111')).next).toEqual([]);
  });

  test('GET /runs/<run>/left answers the same', async () => {
    const { t, me, a } = await world();
    await claim(t.ctx, a, 'SW-1', undefined, 'c1', { words: 'all of SR-1', items: ['SR-1'] });
    const r = await t.json('/api/v1/runs/run-aaaa1111/left', { headers: me.headers });
    expect(r.status).toBe(200);
    expect(keys(r.body['next'] as { key: string }[])).toEqual(['SW-1', 'SR-2', 'SW-4']);
  });
});
