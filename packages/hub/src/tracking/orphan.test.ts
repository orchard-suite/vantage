/** Shipped work with no next turn is an orphan, a fact the hub works out (VAN-3129), and letting go of it says how to give it one. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { cardOf, find } from './read.ts';
import { findItem } from './access.ts';
import { queue } from './queue.ts';
import { runQuery } from './query-read.ts';
import { createAgent } from '../auth/agents.ts';
import { claim, finish } from './work.ts';
import { hold, move, put, release } from './write.ts';
import { ask } from './questions.ts';
import { ORPHAN_HEAD } from './hub-questions.ts';
import { mendMovers } from './mover-mend.ts';
import { readDesk } from '../desk/read.ts';
import { clearUpkeep, upkeepBatches } from '../desk/upkeep.ts';

const PLAN = `title: Platform roadmap
# These tests hold several items at once; an initiative's start limit is tested beside initiatives.ts.
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, start_limit: 0, parts: [shop-work] }
views: []
`;
const WORK = `title: Shop work
kind: { prefix: SHOPW, name: Shop work, base: work-item }
views: []
`;
const GOALS = `title: Shop goals
kind: { prefix: SHOPG, name: Shop goals, base: goal }
views: []
`;
const REPO = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);
const commit = (c: string, at: string, work: string[], release?: { tag: string; at: string }) => ({ sha: sha(c), at, title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, ...(release ? { release } : {}) });
const V1 = { tag: 'v1.0.0', at: '2026-11-02T12:00:00Z' };

const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PLAN, GOALS]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const sourceId = created.body['id'] as string;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const p = me.principal;
  return { me, p, sourceId };
});

async function seeded() {
  const t = await base();
  const { me, p, sourceId } = t.made;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const orphan = async (): Promise<string[]> => (await find(t.ctx, p, { kinds: ['PLAN'], fact: 'orphan' })).rows.map((r) => r.key).sort();
  return { t, p, push, orphan, headers: me.headers };
}

describe('an orphan', () => {
  test('holds for started work whose every commit a release carries and nobody holds; reporting it done ships it and clears it', async () => {
    const { t, p, push, orphan } = await seeded();
    for (const [i, title] of ['Prices answer from a cache', 'Orders retry a failed payment', 'Baskets keep their items'].entries()) await put(t.ctx, p, { kind: 'PLAN', title }, `r${i}`);
    // AUTH-1: every commit released. AUTH-2: one commit not yet released. AUTH-3: released, but someone holds it.
    for (const k of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await hold(t.ctx, p, k, 'me', `h-${k}`);
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], V1), commit('b', '2026-11-01T11:00:00Z', ['AUTH-2'], V1), commit('c', '2026-11-02T13:00:00Z', ['AUTH-2']), commit('d', '2026-11-01T12:00:00Z', ['AUTH-3'], V1)]);
    for (const k of ['AUTH-1', 'AUTH-2']) await release(t.ctx, p, k, 'me', `x-${k}`);
    // Work nobody is on rests, and stays started work (VAN-3136, VAN-3164).
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('resting');
    expect(await orphan()).toEqual(['AUTH-1']);

    // Letting go of AUTH-3 now that it is released says how to report it.
    const answer = await release(t.ctx, p, 'AUTH-3', 'me', 'x3');
    expect(answer.line).toContain('AUTH-3 is released by you; by its proof, AUTH-3 moved; AUTH-3 is an orphan: a release carries every commit that names it, and nothing names whose turn it is');
    expect(await orphan()).toEqual(['AUTH-1', 'AUTH-3']);

    // Reported done, the release it already has ships it, and the fact clears.
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'the cache answers' }, 'm1');
    expect(await orphan()).toEqual(['AUTH-3']);
  });

  test('letting go of work not yet released, or finishing a run with the move that reports it, says nothing more', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Orders retry a failed payment' }, 'r2');
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1']), commit('b', '2026-11-01T11:00:00Z', ['AUTH-2'], V1)]);
    await hold(t.ctx, p, 'AUTH-1', 'me', 'h1');
    expect((await release(t.ctx, p, 'AUTH-1', 'me', 'x1')).line).toBe('AUTH-1 is released by you; by its proof, AUTH-1 moved');
    await claim(t.ctx, p, 'AUTH-2', undefined, 'c2');
    const done = await finish(t.ctx, p, 'AUTH-2', { run: { summary: 'Payments retry', proof: [] }, move: 'reported' }, 'f2');
    expect(done.line).not.toContain('orphan');
  });

  test('its owner closes shipped work nobody holds, and says why (VAN-3117)', async () => {
    const { t, p, push, headers } = await seeded();
    await put(t.ctx, p, { kind: 'SHOPW', title: 'Alert on a price change', owner: 'me' }, 'w1');
    await move(t.ctx, p, 'AUTH-1', { to: 'doing' }, 'w2');
    await push([commit('e', '2026-11-01T10:00:00Z', ['AUTH-1'], V1)]);
    await release(t.ctx, p, 'AUTH-1', 'me', 'w-x');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('open');
    expect((await find(t.ctx, p, { kinds: ['SHOPW'], fact: 'orphan' })).rows.map((r) => r.key)).toEqual(['AUTH-1']);
    const moves = (await t.json('/api/v1/items/AUTH-1/moves', { headers })).body['moves'] as { to: string; needs: string[] }[];
    expect(moves.find((m) => m.to === 'done')?.needs).toEqual(['note']);
    expect((await move(t.ctx, p, 'AUTH-1', { to: 'done' }, 'w3').then(() => 'moved', (e: Error) => e.message))).toContain('needs a note that says why it is done');
    expect((await move(t.ctx, p, 'AUTH-1', { to: 'done', note: 'The alert is live and fired once.' }, 'w4')).line).toContain('AUTH-1 moved open → done (finish), done, attested');
  });

  test('one press on the batch closes shipped work with its reason, and a goal a shipped commit names is never shipped work', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'SHOPW', title: 'Alert on a price change', owner: 'me' }, 'b1');
    await put(t.ctx, p, { kind: 'SHOPG', title: 'Prices are right in every shop', owner: 'me' }, 'b2');
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1', 'AUTH-2'], V1)]);
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.links.some((l) => l.target.startsWith('release:'))).toBe(true);
    for (const fact of ['orphan', 'released'] as const) expect((await find(t.ctx, p, { owner: 'me', fact })).rows.map((r) => r.key)).toEqual(['AUTH-1']);
    const batches = async () => upkeepBatches((await readDesk(t.ctx, p, (s) => s, { elsewhere: false })).desk.rows).filter((b) => b.form === 'orphan');
    expect((await batches()).map((b) => [b.act, b.keys])).toEqual([['Close it', ['AUTH-1']]]);
    expect(await clearUpkeep(t.ctx, p, 'orphan', 'b5')).toEqual({ form: 'orphan', done: 1, refused: [] });
    expect((await findItem(t.ctx, p, 'AUTH-1')).item).toMatchObject({ state: 'done', grade: 'attested' });
    expect(await batches()).toEqual([]);
  });

  test('an open line or an open question names its next turn, so released work with one is no orphan; the old word reads the same set', async () => {
    const { t, p, push, orphan, headers } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Orders retry a failed payment', owner: 'me', body: '## Done when\n\n- Payments retry once.\n' }, 'r2');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Baskets keep their items', owner: 'me' }, 'r3');
    for (const k of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await hold(t.ctx, p, k, 'me', `h-${k}`);
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], V1), commit('b', '2026-11-01T11:00:00Z', ['AUTH-2'], V1), commit('c', '2026-11-01T12:00:00Z', ['AUTH-3'], V1)]);
    for (const k of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await release(t.ctx, p, k, 'me', `x-${k}`);
    await ask(t.ctx, p, 'AUTH-2', '**Do payments look right?**', 'a2', { header: 'A question', why: 'The work waits on it.', words: true });
    expect(await orphan()).toEqual(['AUTH-3']);
    const turn = async (key: string): Promise<string | undefined> => (await cardOf(t.ctx, p, await findItem(t.ctx, p, key))).turn;
    expect(await turn('AUTH-1')).toMatch(/^the agents acting for .+, to meet #1$/);
    expect(await turn('AUTH-2')).toContain('to answer its question');
    expect(await turn('AUTH-3')).toContain('nobody: an orphan');
    expect(((await t.json('/api/v1/items?fact=unreported&kind=PLAN', { headers })).body['rows'] as { key: string }[]).map((x) => x.key)).toEqual(['AUTH-3']);
    expect((await runQuery(t.ctx, p, 'kind: PLAN is: unreported')).rows.map((r) => r.key)).toEqual(['AUTH-3']);
  });
});

describe('the hub asks whether shipped work is done', () => {
  test('never while a part of it is open, and it takes the question back once a part or a line says what is left', async () => {
    const { t, p, push, orphan } = await seeded();
    for (const [i, title] of ['Prices answer from a cache', 'Orders retry a failed payment', 'Baskets keep their items'].entries()) await put(t.ctx, p, { kind: 'PLAN', title, owner: 'me' }, `r${i}`);
    await put(t.ctx, p, { kind: 'SHOPW', title: 'Baskets survive a new phone', owner: 'me', parent: 'AUTH-3' }, 'part');
    for (const k of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await hold(t.ctx, p, k, 'me', `h-${k}`);
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], V1), commit('b', '2026-11-01T11:00:00Z', ['AUTH-2'], V1), commit('c', '2026-11-01T12:00:00Z', ['AUTH-3'], V1)]);
    for (const k of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await release(t.ctx, p, k, 'me', `x-${k}`);
    const at = async (key: string) => (await findItem(t.ctx, p, key)).item;
    const asks = async (key: string) => (await at(key)).questions.map((q) => q.header);
    expect(await orphan()).toEqual(['AUTH-1', 'AUTH-2']);
    await mendMovers(t.ctx, p.orgId, [(await at('AUTH-1')).id, (await at('AUTH-2')).id, (await at('AUTH-3')).id]);
    expect([await asks('AUTH-1'), await asks('AUTH-2'), await asks('AUTH-3')]).toEqual([[ORPHAN_HEAD], [ORPHAN_HEAD], []]);
    expect((await cardOf(t.ctx, p, await findItem(t.ctx, p, 'AUTH-3'))).turn).toBe('its open parts: AUTH-4');
    // A part filed under one, and a line written on the other, say what is left.
    await put(t.ctx, p, { kind: 'SHOPW', title: 'The cache empties on a price change', owner: 'me', parent: 'AUTH-1' }, 'late');
    await put(t.ctx, p, { item: 'AUTH-2', body: '## Done when\n\n- Payments retry once.\n' }, 'line');
    await mendMovers(t.ctx, p.orgId, []);
    expect([await asks('AUTH-1'), await asks('AUTH-2')]).toEqual([[], []]);
  });
});

describe("started work in its owner's agents' queue", () => {
  test('a started item with an open line a commit meets is offered to its owner\'s agents with what is left, until the owner holds it back', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n- (live) A price shows in a second.\n' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Orders retry a failed payment', owner: 'me', body: '## Done when\n\n- Payments retry.\n' }, 'r2');
    // Started once, then let go: it rests, still started work (VAN-3136, VAN-3164).
    await hold(t.ctx, p, 'AUTH-1', 'me', 'h1');
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'])]);
    await release(t.ctx, p, 'AUTH-1', 'me', 'x1');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('resting');
    const row = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const agent = { ...p, agent: { id: row.id, label: 'vantage on laptop-1' } };
    const offered = await queue(t.ctx, agent);
    expect(offered.cards.map((c) => [c.key, c.open])).toEqual([['AUTH-1', 2]]);
    await put(t.ctx, p, { item: 'AUTH-1', delegate: false }, 'd1');
    expect((await queue(t.ctx, agent)).cards).toEqual([]);
    expect((await cardOf(t.ctx, p, await findItem(t.ctx, p, 'AUTH-1'))).turn).toMatch(/held back from agents, with #1, #2 open$/);
    await put(t.ctx, p, { item: 'AUTH-1', delegate: true }, 'd2');
    expect((await queue(t.ctx, agent)).cards.map((c) => c.key)).toEqual(['AUTH-1']);
  });
});
