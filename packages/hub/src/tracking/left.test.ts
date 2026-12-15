/** What is left of a run's hand-out (VAN-3131): a run works all it was handed, and stops only where the turn is a person's. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { move, put } from './write.ts';
import { claim } from './work.ts';
import { ask } from './questions.ts';
import { leftOf } from './left.ts';
import { runsThing } from './runs-text.ts';

const KINDS = [
  'title: Shop roadmap\nkind: { prefix: SR, name: Shop roadmap, base: roadmap-item, parts: [SR, SW] }\nviews: []\n',
  'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n',
];

/** A kind whose shipping state only proof moves on: a production deployment carries it to done. */
const SHIPPED = `title: Shipped work
kind: { prefix: SP, name: Shipped work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How shipped work ships
    states:
      - { id: open, text: Open, class: not-started }
      - { id: building, text: Building, class: in-progress }
      - { id: shipping, text: Shipping, class: in-progress }
      - { id: done, text: Done, class: done, evidence: [{ deployment: production }] }
    moves:
      - { from: open, to: building, who: [author] }
      - { from: building, to: shipping, who: [author] }
      - { from: shipping, to: done, who: [proof] }
`;

/**
 * An outcome with four parts, and an outcome it waits on. One part waits
 * on another, one is another person's, and one asks its person a question.
 */
const base = world(async (t) => {
  const me = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...me.headers }, body: JSON.stringify(body) });
  for (const yaml of KINDS) expect((await send('POST', `/workspaces/${ws.slug}/documents`, { yaml })).status).toBe(201);
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob', org_id, id, 'user', $1, 'author' from workspaces where slug = $2", [bob.principal.userId, ws.slug]);
  await put(t.ctx, me.principal, { kind: 'SR', title: 'Open the shop', owner: 'me' }, 'r1');
  await put(t.ctx, me.principal, { kind: 'SR', title: 'Lease the store', owner: 'me' }, 'r2');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Stock the shelves', owner: 'me', parent: 'ADA-1' }, 'w1');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Price the stock', owner: 'me', parent: 'ADA-1' }, 'w2');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Paint the sign', owner: 'bob@example.com', parent: 'ADA-1' }, 'w3');
  await put(t.ctx, me.principal, { kind: 'SW', title: 'Pick the opening day', owner: 'me', parent: 'ADA-1' }, 'w4');
  expect((await send('POST', '/items/ADA-4/links', { rel: 'waits-on', target: 'ADA-3' })).status).toBe(200);
  expect((await send('POST', '/items/ADA-1/links', { rel: 'waits-on', target: 'ADA-2' })).status).toBe(200);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  return { agent, bob, me };
});

async function seeded() {
  const t = await base();
  const { agent, bob, me } = t.made;
  const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...me.headers }, body: JSON.stringify(body) });
  const session = (run: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run });
  return { t, me, bob, a: session('run-aaaa1111'), b: session('run-bbbb2222') };
}

const keys = (xs: readonly { key: string }[]): string[] => xs.map((x) => x.key);

describe("what is left of a run's order", () => {
  test('an initiative handed out brings its parts and the work it waits on; each piece stands as next, after, or a person’s', async () => {
    const { t, me, a } = await seeded();
    await claim(t.ctx, a, 'ADA-3', undefined, 'c1', { name: 'Open the shop', words: 'go: build all of ADA-1', items: ['ADA-1'] });
    await claim(t.ctx, me.principal, 'ADA-6', undefined, 'c4');
    await move(t.ctx, me.principal, 'ADA-6', { to: 'doing' }, 'm4');
    await ask(t.ctx, me.principal, 'ADA-6', 'Which day do we open?', 'q4', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    const left = await leftOf(t.ctx, me.principal, 'run-aaaa1111');
    expect(left.handout).toBe('Open the shop');
    // ADA-1 is carried by its parts; ADA-5 is Bob's and stays out. The run takes them in the program's one order: the stream it started first.
    expect(keys(left.next)).toEqual(['ADA-3', 'ADA-2']);
    expect(keys(left.after)).toEqual(['ADA-4']);
    expect(keys(left.person)).toEqual(['ADA-6']);
    expect(left.person[0]!.why).toContain('to answer its question');
    expect(left.next[0]!.url).toContain('/work/ADA-3');
  });

  test('a session reads what is left of its own run as text, before it replies, without knowing the run’s name', async () => {
    const { t, me, a, b } = await seeded();
    await claim(t.ctx, a, 'ADA-3', undefined, 'c1', { name: 'Open the shop', words: 'go: build all of ADA-1', items: ['ADA-1'] });
    const text = await runsThing(t.ctx, a, 'this', 'left');
    expect(text).toContain('runs/this#left: what is left of "Open the shop"');
    expect(text).toContain('Yours now (3): work these before your closing reply.');
    expect(text).toMatch(/- \[ADA-3 \(Stock the shelves\)\]\(\S+\/work\/ADA-3\): /);
    expect(text).toContain('Yours after those (1):');
    expect(text).not.toContain('Write your closing reply');
    // By its name it reads the same pieces.
    expect(await runsThing(t.ctx, me.principal, 'run-aaaa1111', 'left')).toBe(text.replace('runs/this#left', 'runs/run-aaaa1111#left'));
    // A run with no hand-out, and a session that has not acted yet, hold nothing open.
    await claim(t.ctx, b, 'ADA-2', undefined, 'c2');
    expect(await runsThing(t.ctx, b, 'this', 'left')).toContain('keeps no order, so nothing holds its turn open');
    const fresh = { ...a, run: 'run-cccc3333' };
    expect(await runsThing(t.ctx, fresh, 'this', 'left')).toContain('keeps no order');
    expect(await runsThing(t.ctx, fresh, 'this', undefined)).toContain('has acted on no item yet');
  });

  test('once nothing is the run’s, the text says to close, and names what waits on a person', async () => {
    const { t, me, a } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Order the till', owner: 'me' }, 'w9');
    await claim(t.ctx, a, 'ADA-7', undefined, 'c1', { words: 'ADA-7 alone', items: ['ADA-7'] });
    await ask(t.ctx, a, 'ADA-7', 'Which till?', 'q1', { header: 'A question', why: 'The order waits on it.', words: true, asks: 'yours' });
    const text = await runsThing(t.ctx, a, 'this', 'left');
    expect(text).toContain('Waits on a person or another run (1): name these in your closing reply.');
    expect(text).toContain('Nothing left is yours now. Write your closing reply once.');
    expect(text).not.toContain('Yours now');
  });

  test('a piece another run holds is not this run’s; a run with no order, or another person’s, has nothing left', async () => {
    const { t, me, bob, a, b } = await seeded();
    await claim(t.ctx, a, 'ADA-3', undefined, 'c1', { words: 'all of ADA-1', items: ['ADA-1'] });
    await claim(t.ctx, b, 'ADA-2', undefined, 'c2', { words: 'ADA-2 alone', items: ['ADA-2'] });
    const left = await leftOf(t.ctx, me.principal, 'run-aaaa1111');
    expect(keys(left.person)).toContain('ADA-2');
    expect(left.person.find((x) => x.key === 'ADA-2')!.why).toBe('another run holds it');
    expect(keys((await leftOf(t.ctx, me.principal, 'run-bbbb2222')).next)).toEqual(['ADA-2']);
    expect(await leftOf(t.ctx, me.principal, 'run-none')).toEqual({ next: [], after: [], person: [], more: 0, mark: '' });
    expect((await leftOf(t.ctx, bob.principal, 'run-aaaa1111')).next).toEqual([]);
  });

  test('a piece whose state only proof moves on waits on that proof, never on the run', async () => {
    const { t, me, a } = await seeded();
    const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...me.headers }, body: JSON.stringify({ yaml: SHIPPED }) })).status).toBe(201);
    await put(t.ctx, me.principal, { kind: 'SP', title: 'Cache the prices', owner: 'me' }, 's1');
    await claim(t.ctx, a, 'ADA-7', undefined, 'c1', { words: 'build ADA-7', items: ['ADA-7'] });
    await move(t.ctx, me.principal, 'ADA-7', { to: 'building' }, 'm1');
    expect(keys((await leftOf(t.ctx, me.principal, 'run-aaaa1111')).next)).toEqual(['ADA-7']);
    await move(t.ctx, me.principal, 'ADA-7', { to: 'shipping' }, 'm2');
    const left = await leftOf(t.ctx, me.principal, 'run-aaaa1111');
    expect(left.next).toEqual([]);
    expect(keys(left.person)).toEqual(['ADA-7']);
    expect(left.person[0]!.why).toContain('its proof');
  });

  test('GET /runs/<run>/left answers the same', async () => {
    const { t, me, a } = await seeded();
    await claim(t.ctx, a, 'ADA-3', undefined, 'c1', { words: 'all of ADA-1', items: ['ADA-1'] });
    const r = await t.json('/api/v1/runs/run-aaaa1111/left', { headers: me.headers });
    expect(r.status).toBe(200);
    expect(keys(r.body['next'] as { key: string }[])).toEqual(['ADA-3', 'ADA-6', 'ADA-2']);
  });
});
