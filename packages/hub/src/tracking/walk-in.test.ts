/** A walk-in is an order of its own, under a limit of its own (VAN-3172 points 3 to 5). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { write } from '../text/change.ts';
import { scopeFacts } from '../steering/load.ts';
import { findItem } from './access.ts';
import { move, put, release } from './write.ts';
import { claim } from './work.ts';
import { createWorker } from '../worker/loop.ts';

const WORK = `title: Work
kind: { prefix: WK, name: Work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How work moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start }
      - { from: doing, to: done, label: finish }
`;


/** A department steering one program, three items of it, and an agent's sessions. */
const base = world(async (t) => {
  const head = await t.bearer('head');
  const p = head.principal;
  const ws = ((await t.json('/api/v1/workspaces', { headers: head.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: head.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await replaceScopes(t.ctx.db, p.orgId, 'hub', [
    { id: 'dept', name: 'Department', kind: 'department', steward: 'head@example.com', facets: [], topics: {}, profile: {} },
    { id: 'p1', name: 'P1', kind: 'program', parent: 'dept', steward: 'head@example.com', facets: [], topics: {}, profile: {} },
  ]);
  const item = async (title: string) => (await put(t.ctx, p, { kind: 'WK', title, scope: 'p1', owner: 'me' }, title)).key;
  const cache = await item('Cache the prices');
  const show = await item('Show the prices');
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  return { agent, cache, p, show };
});

async function seeded() {
  const t = await base();
  const { agent, cache, p, show } = t.made;
  const item = async (title: string) => (await put(t.ctx, p, { kind: 'WK', title, scope: 'p1', owner: 'me' }, title)).key;
  const session = (run: string): Principal => ({ ...p, agent: { id: agent.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run });
  const steer = (text: string) => write(t.ctx, p, [{ address: 'steering', text }], undefined, { surface: 'mcp' });
  const orders = () => t.ctx.db.query<{ key: string; state: string; walk: string | null; goals: string[] }>(
    `select o.key, o.state, o.labels ->> 'walk_in' as walk, array(select g.key from item_links l join items g on g.id = l.target where l.item_id = o.id and l.rel = 'waits-on' order by l.ord) as goals
       from items o join item_kinds k on k.id = o.kind_id where coalesce(k.definition ->> 'root', k.definition ->> 'base') = 'order' order by o.created_at`,
  );
  return { t, p, cache, show, session, steer, orders };
}

describe('a walk-in', () => {
  test('a claim outside any order opens a walk-in order with that one item as its goal, given by the person the session acts for', async () => {
    const w = await seeded();
    const said = await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    const [order, ...more] = await w.orders();
    expect(more).toEqual([]);
    expect(order).toMatchObject({ state: 'open', walk: 'yes', goals: [w.cache] });
    expect(said.line).toContain(`it runs as the walk-in order ${order!.key}`);
    expect((await findItem(w.t.ctx, w.p, order!.key)).item.owner).toEqual({ kind: 'user', id: w.p.userId });
    // Renewed, it opens nothing more; a person's own claim and a claim inside an order open none.
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c2');
    await claim(w.t.ctx, w.p, w.show, undefined, 'c3');
    expect((await w.orders()).length).toBe(1);
  });

  test('a session walks in once: its next item outside any order joins its walk-in order', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    const said = await claim(w.t.ctx, w.session('run-aaaa1111'), w.show, undefined, 'c2');
    const [order, ...more] = await w.orders();
    expect(more).toEqual([]);
    expect(order).toMatchObject({ state: 'open', goals: [w.cache, w.show] });
    expect(said.line).toContain(`it runs as the walk-in order ${order!.key}`);
  });

  test('a session that lets go of its walk-in stops it, the worker comes to rest, and the limit has room again', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    await release(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'r1');
    // The check never starts a walk-in's goal for its person, so a pass finds nothing new and the worker drains.
    expect(await createWorker(w.t.ctx).drain()).toBeLessThan(20);
    expect((await w.orders())[0]).toMatchObject({ state: 'stopped', goals: [w.cache] });
    await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c2');
    expect((await w.orders()).map((o) => o.state)).toEqual(['stopped', 'open']);
  });

  test('a walk-in counts against walkins, never the cap', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        cap: 1\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    await move(w.t.ctx, w.session('run-aaaa1111'), w.cache, { to: 'doing' }, 'm1');
    expect((await scopeFacts(w.t.ctx.db, w.p.orgId)).get('p1')?.load ?? 0).toBe(0);
  });

  test('a walk-in past its limit waits and says why; its owner lets it through, and its history says who did', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    const first = (await w.orders())[0]!.key;
    const refused = await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c2').then(() => undefined, (e: unknown) => e as HttpError);
    expect(refused?.status).toBe(409);
    expect(refused?.message).toContain(`${w.show} waits: p1 runs 1 walk-in at once, and ${first} (Walk-in: Cache the prices) is running`);
    const held = (await w.orders())[1]!;
    expect(held).toMatchObject({ state: 'held', walk: 'yes', goals: [w.show] });
    expect(refused?.message).toContain(`Its walk-in order ${held.key} is held`);
    // Asked again, it still waits on the same order.
    const again = await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c3').then(() => undefined, (e: unknown) => e as HttpError);
    expect(again?.message).toContain(held.key);
    expect((await w.orders()).length).toBe(2);
    // The owner lets it through; the claim now holds, inside that order.
    await move(w.t.ctx, w.p, held.key, { to: 'open' }, 'let');
    const by = await w.t.ctx.db.query<{ actor_id: string; to: string }>("select e.actor_id, e.data ->> 'to' as to from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'moved' order by e.position", [held.key]);
    expect(by.at(-1)).toEqual({ actor_id: w.p.userId, to: 'open' });
    await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c4');
    expect((await w.orders()).length).toBe(2);
  });
});
