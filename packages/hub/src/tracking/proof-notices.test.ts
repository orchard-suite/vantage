/** A move the hub makes on an item's proof tells the people the item names, like any move (VAN-6001, VAN-3009). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { hold, move, put, release, watch } from './write.ts';
import { linkCommits } from './commits.ts';
import { findItem } from './access.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;
const PLAN = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, parts: [SW] }
views: []
`;

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const carol = await t.bearer('carol');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, PLAN]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  for (const [i, who] of [bob, carol].entries()) await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g${i}', $1, $2, 'user', $3, 'author')`, [ada.principal.orgId, wsId, who.principal.userId]);
  return { ada, bob, carol };
});

async function seeded() {
  const t = await base();
  const { ada, bob, carol } = t.made;
  const told = async (who: { principal: Principal }) => t.ctx.db.query<{ kind: string; title: string; body: string }>("select kind, title, body from notifications where user_id = $1 and kind = 'proof' order by created_at, id", [who.principal.userId]);
  return { t, ada, bob, carol, told };
}

describe('proof moves tell the people an item names', () => {
  test('a roadmap item its parts ship tells its owner and watchers, and a part reopened after never moves it back', async () => {
    const { t, ada, bob, carol, told } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'bob@example.com' }, 'r1');
    await watch(t.ctx, carol.principal, 'ADA-1', true, 'w0');
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the price list', parent: 'ADA-1' }, 'w1');
    await move(t.ctx, ada.principal, 'ADA-2', { to: 'doing' }, 'm1');
    expect((await told(bob)).map((n) => n.title)).toEqual(['ADA-1 moved to Building: Prices answer from a cache']);
    await hold(t.ctx, ada.principal, 'ADA-2', 'me', 'h1');
    await move(t.ctx, ada.principal, 'ADA-2', { to: 'done' }, 'm2');
    const shipped = (await told(bob))[1]!;
    expect(shipped.title).toBe('ADA-1 shipped: Prices answer from a cache');
    expect(shipped.body).toContain('Vantage moved it from Building to Shipped. Based on: 1 item, 0 boxes.');
    expect((await told(carol)).map((n) => n.title)).toEqual(['ADA-1 moved to Building: Prices answer from a cache', 'ADA-1 shipped: Prices answer from a cache']);
    // Proof moves an item forward, never back (VAN-3130): a person reopens the roadmap item, if it is open again.
    await move(t.ctx, ada.principal, 'ADA-2', { to: 'doing', note: 'The cache misses on a cold start.' }, 'm3');
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.state).toBe('shipped');
    expect(await told(bob)).toHaveLength(2);
    // The person who moved the part hears nothing of the move the proof made: it is the item's news, not theirs.
    expect(await told(ada)).toEqual([]);
  });

  test('a commit on work nobody holds rests it and tells nothing; work someone takes tells the owner, and work that stops rests quietly (VAN-3136, VAN-3164)', async () => {
    const { t, ada, bob, told } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'bob@example.com' }, 'r1');
    const linked = await linkCommits(t.ctx, ada.principal.orgId, [{ repository: 'github.com/acme/shop', branch: 'main', head: 'a1b2c3d4e5f6', commits: [{ sha: 'a1b2c3d4e5f6', title: 'feat: cache', work: ['ADA-1'], at: '2026-11-20T10:00:00Z', files: [] }] }], '2026-11-20T10:05:00Z');
    expect(linked.moved).toEqual(['ADA-1']);
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.state).toBe('resting');
    expect(await told(bob)).toEqual([]);
    await hold(t.ctx, ada.principal, 'ADA-1', 'me', 'h1');
    expect((await told(bob)).map((n) => n.title)).toEqual(['ADA-1 moved to Building: Prices answer from a cache']);
    await release(t.ctx, ada.principal, 'ADA-1', 'me', 'x1');
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.state).toBe('resting');
    expect(await told(bob)).toHaveLength(1);
  });
});
