/** A release ships what was reported done (VAN-3057), and the forecast leaves out work that waits only on its proof (VAN-3058). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createWorker } from '../worker/loop.ts';
import { computeForecast, flowLogs } from '../forecast/plan.ts';
import { forecastPart } from '../forecast/read.ts';
import { findItem } from './access.ts';
import { get } from './read.ts';
import { hold, link, move, put } from './write.ts';

const PLAN = `title: Platform roadmap
# These tests hold several items at once; an initiative's start limit is tested beside initiatives.ts.
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item, start_limit: 0 }
views: []
`;
const REPO = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);
const commit = (c: string, at: string, work: string[], release?: { tag: string; at: string }) => ({ sha: sha(c), at, title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, ...(release ? { release } : {}) });

const base = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: PLAN }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws.slug}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const sourceId = created.body['id'] as string;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  return { me, sourceId };
});

async function seeded() {
  const t = await base();
  const { me, sourceId } = t.made;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  return { t, p: me.principal, push };
}

describe('a release ships what was reported done', () => {
  test('an item reported done ships when a release carries every commit naming it, placed on the release day; a building one never does', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Orders retry a failed payment' }, 'r2');
    for (const k of ['AUTH-1', 'AUTH-2']) await hold(t.ctx, p, k, 'me', `h-${k}`);
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1']), commit('b', '2026-11-02T10:00:00Z', ['AUTH-1']), commit('c', '2026-11-02T11:00:00Z', ['AUTH-2'])]);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('building');
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'the cache answers' }, 'm1');

    // A release carries the first commit only: the item stays reported done.
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' }), commit('b', '2026-11-02T10:00:00Z', ['AUTH-1']), commit('c', '2026-11-02T11:00:00Z', ['AUTH-2'])]);
    let plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.state).toBe('reported');
    expect(plan.links.filter((l) => l.target.startsWith('release:')).map((l) => l.target)).toEqual([`release:${REPO}@v1.0.0@2026-11-01T12:00:00Z@${sha('a')}`]);
    const [card] = await get(t.ctx, p, ['AUTH-1']);
    if (!card || !('card' in card)) throw new Error('no card');
    expect(card.card.proof).toContain('2 commits landed, 1 released, newest release shop v1.0.0');

    // The next release carries both: it ships, on the day the release was cut. The item still building does not ship.
    const v11 = { tag: 'v1.1.0', at: '2026-11-03T09:00:00Z' };
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' }), commit('b', '2026-11-02T10:00:00Z', ['AUTH-1'], v11), commit('c', '2026-11-02T11:00:00Z', ['AUTH-2'], v11)]);
    plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.state).toBe('shipped');
    expect(plan.stateSince).toBe('2026-11-03T09:00:00.000Z');
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.state).toBe('building');
    // Its card names the newest release that carries its commits, in the words the showcases list uses.
    const [shipped] = await get(t.ctx, p, ['AUTH-1']);
    if (!shipped || !('card' in shipped)) throw new Error('no card');
    expect(shipped.card.proof).toContain('2 commits landed, all released, newest release shop v1.1.0');

    // Flow reads the cycle from the first commit to the release.
    const logs = await flowLogs(t.ctx.db, p.orgId, new Date('2026-11-10T00:00:00Z'));
    const events = logs.find((l) => l.key === 'AUTH-1')!.events.filter((e) => e.type === 'moved');
    expect(events.at(-1)!.at).toBe('2026-11-03T09:00:00.000Z');

    // A shipped item stays shipped when it is worked out again, as the nightly review and any write do.
    const { reworkWorkspace } = await import('./rework-passes.ts');
    await reworkWorkspace(t.ctx, p.orgId, (await findItem(t.ctx, p, 'AUTH-1')).item.workspaceId);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('shipped');
    // A follow-up commit no release carries yet is linked as proof, and never reopens it (VAN-3130); its release is linked too.
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'], { tag: 'v1.0.0', at: '2026-11-01T12:00:00Z' }), commit('b', '2026-11-02T10:00:00Z', ['AUTH-1'], v11), commit('d', '2026-11-04T10:00:00Z', ['AUTH-1'])]);
    plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.state).toBe('shipped');
    expect(plan.links.some((l) => l.target.startsWith(`commit:${REPO}@${sha('d')}`))).toBe(true);
    await push([commit('d', '2026-11-04T10:00:00Z', ['AUTH-1'], { tag: 'v1.2.0', at: '2026-11-05T09:00:00Z' })]);
    plan = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(plan.state).toBe('shipped');
    expect(plan.links.some((l) => l.target.startsWith(`release:${REPO}@v1.2.0@`))).toBe(true);
  });

  test('a release is never named by hand', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await expect(link(t.ctx, p, 'AUTH-1', { rel: 'proof', target: `release:${REPO}@v1.0.0@2026-11-01T12:00:00Z@${sha('a')}` }, 'l1')).rejects.toThrow('never named by hand');
  });
});

describe('the forecast leaves out work that waits only on its proof', () => {
  test('an item reported done is done (VAN-3079): it takes no lane and has no forecast, and the forecast says why', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache' }, 'r1');
    await push([commit('a', '2026-11-01T10:00:00Z', ['AUTH-1'])]);
    await move(t.ctx, p, 'AUTH-1', { to: 'reported', note: 'done' }, 'm1');
    const fc = await computeForecast(t.ctx.db, p.orgId);
    const id = (await findItem(t.ctx, p, 'AUTH-1')).item.id;
    expect(fc.items[id]).toBeUndefined();
    expect(await forecastPart(t.ctx, p, await findItem(t.ctx, p, 'AUTH-1'))).toContain('it is reported');
  });
});
