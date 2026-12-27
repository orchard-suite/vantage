/** A walk-in is a go a session's own claim gives, under a limit of its own (VAN-3172 points 3 to 5). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { write } from '../text/change.ts';
import { scopeFacts } from '../steering/load.ts';
import { move, put, release } from './write.ts';
import { startItem } from './start.ts';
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
  /** The walk-in gos, first given first: each item, the session it came from, whether it waits, and who it was given as. */
  const walks = async () =>
    (await t.ctx.db.query<{ key: string; from: string; held: boolean; by: string }>(
      "select i.key, i.go ->> 'from' as from, i.go ? 'held' as held, i.go ->> 'by' as by from items i where coalesce((i.go ->> 'walkIn')::boolean, false) order by i.go ->> 'at', i.key",
    )).map((r) => ({ key: r.key, from: r.from, held: r.held, by: r.by }));
  return { t, p, cache, show, session, steer, walks };
}

describe('a walk-in', () => {
  test('a claim on work no go holds gives that one item a walk-in go, as the person the session acts for', async () => {
    const w = await seeded();
    const said = await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    const [walk, ...more] = await w.walks();
    expect(more).toEqual([]);
    expect(walk).toMatchObject({ key: w.cache, held: false, by: w.p.userId });
    expect(said.line).toContain('it runs as a walk-in');
    // Renewed, it gives nothing more; a person's own claim gives none.
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c2');
    await claim(w.t.ctx, w.p, w.show, undefined, 'c3');
    expect((await w.walks()).length).toBe(1);
  });

  test('a session walks in once: its next item no go holds joins its walk-in', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    const said = await claim(w.t.ctx, w.session('run-aaaa1111'), w.show, undefined, 'c2');
    const walks = await w.walks();
    expect(walks.map((x) => [x.key, x.held])).toEqual([[w.cache, false], [w.show, false]]);
    expect(new Set(walks.map((x) => x.from)).size).toBe(1);
    expect(said.line).toContain('it runs as a walk-in');
  });

  test('a session that lets go of its walk-in ends it, the worker comes to rest, and the limit has room again', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    await release(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'r1');
    // The check never starts a walk-in's item for its person, so a pass finds nothing new and the worker drains.
    expect(await createWorker(w.t.ctx).drain()).toBeLessThan(20);
    expect(await w.walks()).toEqual([]);
    await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c2');
    expect((await w.walks()).map((x) => [x.key, x.held])).toEqual([[w.show, false]]);
  });

  test('a walk-in counts against walkins, never the cap', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        cap: 1\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    await move(w.t.ctx, w.session('run-aaaa1111'), w.cache, { to: 'doing' }, 'm1');
    expect((await scopeFacts(w.t.ctx.db, w.p.orgId)).get('p1')?.load ?? 0).toBe(0);
  });

  test('a walk-in past its limit waits and says why; its owner lets it through with Start, and its history says who did', async () => {
    const w = await seeded();
    await w.steer('scopes:\n  dept:\n    programs:\n      p1:\n        walkins: 1\n');
    await claim(w.t.ctx, w.session('run-aaaa1111'), w.cache, undefined, 'c1');
    const refused = await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c2').then(() => undefined, (e: unknown) => e as HttpError);
    expect(refused?.status).toBe(409);
    expect(refused?.message).toContain(`${w.show} waits: p1 runs 1 walk-in at once, and ${w.cache} (Cache the prices) is running`);
    expect((await w.walks()).map((x) => [x.key, x.held])).toEqual([[w.cache, false], [w.show, true]]);
    // Asked again, it still waits.
    const again = await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c3').then(() => undefined, (e: unknown) => e as HttpError);
    expect(again?.message).toContain(`${w.show} waits`);
    // The owner lets it through by pressing Start: a go of their own, kept in its history; the claim now holds.
    await startItem(w.t.ctx, w.p, w.show, true, 'let');
    const by = await w.t.ctx.db.query<{ actor_id: string }>("select e.actor_id from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'go' order by e.position", [w.show]);
    expect(by.at(-1)).toEqual({ actor_id: w.p.userId });
    await claim(w.t.ctx, w.session('run-bbbb2222'), w.show, undefined, 'c4');
    expect((await w.walks()).map((x) => x.key)).toEqual([w.cache]);
  });
});
