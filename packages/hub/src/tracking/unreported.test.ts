/** Shipped work nobody reported done is a fact the hub works out (VAN-3071), and letting go of it says how to report it. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { find } from './read.ts';
import { claim, finish } from './work.ts';
import { hold, move, put, release } from './write.ts';

const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item }
views: []
`;
const WORK = `title: Shop work
kind: { prefix: SHOPW, name: Shop work, base: work-item }
views: []
`;
const REPO = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);
const commit = (c: string, at: string, work: string[], release?: { tag: string; at: string }) => ({ sha: sha(c), at, title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, ...(release ? { release } : {}) });
const V1 = { tag: 'v1.0.0', at: '2026-11-02T12:00:00Z' };

async function seeded() {
  const t = await testApp();
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [PLAN, WORK]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const sourceId = created.body['id'] as string;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const p = me.principal;
  const unreported = async (): Promise<string[]> => (await find(t.ctx, p, { kinds: ['PLAN'], fact: 'unreported' })).rows.map((r) => r.key).sort();
  return { t, p, push, unreported, headers: me.headers };
}

describe('released, not reported done', () => {
  test('holds for building work whose every commit a release carries and nobody holds; reporting it done ships it and clears it', async () => {
    const { t, p, push, unreported } = await seeded();
    for (const [i, title] of ['Prices answer from a cache', 'Orders retry a failed payment', 'Baskets keep their items'].entries()) await put(t.ctx, p, { kind: 'PLAN', title }, `r${i}`);
    // PLAN-1: every commit released. PLAN-2: one commit not yet released. PLAN-3: released, but someone holds it.
    await push([commit('a', '2026-11-01T10:00:00Z', ['PLAN-1'], V1), commit('b', '2026-11-01T11:00:00Z', ['PLAN-2'], V1), commit('c', '2026-11-02T13:00:00Z', ['PLAN-2']), commit('d', '2026-11-01T12:00:00Z', ['PLAN-3'], V1)]);
    await hold(t.ctx, p, 'PLAN-3', 'me', 'h3');
    expect(await unreported()).toEqual(['PLAN-1']);

    // Letting go of PLAN-3 now that it is released says how to report it.
    const answer = await release(t.ctx, p, 'PLAN-3', 'me', 'x3');
    expect(answer.line).toContain('PLAN-3 is released by you; PLAN-3 stays where it is: a release carries every commit that names it, but nobody reported it done');
    expect(answer.line).toContain('Fixes PLAN-3');
    expect(await unreported()).toEqual(['PLAN-1', 'PLAN-3']);

    // Reported done, the release it already has ships it, and the fact clears.
    await move(t.ctx, p, 'PLAN-1', { to: 'reported', note: 'the cache answers' }, 'm1');
    expect(await unreported()).toEqual(['PLAN-3']);
  });

  test('letting go of work not yet released, or finishing a run with the move that reports it, says nothing more', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Orders retry a failed payment' }, 'r2');
    await push([commit('a', '2026-11-01T10:00:00Z', ['PLAN-1']), commit('b', '2026-11-01T11:00:00Z', ['PLAN-2'], V1)]);
    await hold(t.ctx, p, 'PLAN-1', 'me', 'h1');
    expect((await release(t.ctx, p, 'PLAN-1', 'me', 'x1')).line).toBe('PLAN-1 is released by you');
    await claim(t.ctx, p, 'PLAN-2', undefined, 'c2');
    const done = await finish(t.ctx, p, 'PLAN-2', { run: { summary: 'Payments retry', proof: [] }, move: 'reported' }, 'f2');
    expect(done.line).not.toContain('nobody reported it done');
  });

  test('its owner closes shipped work nobody holds, and says why (VAN-3117)', async () => {
    const { t, p, push, headers } = await seeded();
    await put(t.ctx, p, { kind: 'SHOPW', title: 'Alert on a price change', owner: 'me' }, 'w1');
    await move(t.ctx, p, 'SHOPW-1', { to: 'doing' }, 'w2');
    await push([commit('e', '2026-11-01T10:00:00Z', ['SHOPW-1'], V1)]);
    expect((await find(t.ctx, p, { kinds: ['SHOPW'], fact: 'unreported' })).rows.map((r) => r.key)).toEqual(['SHOPW-1']);
    const moves = (await t.json('/api/v1/items/SHOPW-1/moves', { headers })).body['moves'] as { to: string; needs: string[] }[];
    expect(moves.find((m) => m.to === 'done')?.needs).toEqual(['note']);
    expect((await move(t.ctx, p, 'SHOPW-1', { to: 'done' }, 'w3').then(() => 'moved', (e: Error) => e.message))).toContain('needs a note that says why it is done');
    expect((await move(t.ctx, p, 'SHOPW-1', { to: 'done', note: 'The alert is live and fired once.' }, 'w4')).line).toContain('SHOPW-1 moved doing → done (finish), done, attested');
  });
});
