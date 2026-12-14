/** The Desk's side panel (VAN-3135 point 8): what shipped lately, and what the reader and their agents did. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { move, note, put } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { createWorker } from '../worker/loop.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { shippedLately, shippedState, timelineOf } from './panel.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const EXPEDITED = 'title: Shop roadmap\nkind: { prefix: SHOP, name: Shop roadmap, base: delivery-expedited }\nviews: []\n';
const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, AGENTIC, EXPEDITED]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
  const runner: Principal = { ...ada.principal, agent: { id: agent.id, label: 'runner on box-1' }, surface: 'mcp', run: 'run-1' };
  return { t, ada, runner, ws };
}

describe("the Inbox's side panel", () => {
  test('a state counts as shipped when it is done, or entered only by a move the hub makes on proof', async () => {
    const s = await seeded();
    const def = (await kindNamed(s.t.ctx.db, s.ada.principal.orgId, 'SB'))!.definition;
    expect(['building', 'verifying', 'shipping', 'releasing', 'done'].map((st) => shippedState(def, st))).toEqual([false, false, false, true, true]);
    // Proof that only starts the work ships nothing: a roadmap item building on its first commit is under way.
    const road = (await kindNamed(s.t.ctx.db, s.ada.principal.orgId, 'SHOP'))!.definition;
    expect(['planned', 'building', 'shipped'].map((st) => shippedState(road, st))).toEqual([false, false, true]);
  });

  test("shipped lists the reader's items that shipped, with their pictures and their live link, and never one still under way", async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Show the sale price', owner: 'me' }, 'p1');
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p2');
    await move(s.t.ctx, s.ada.principal, 'ADA-2', { to: 'doing' }, 'm0');
    const sent = await s.t.app.request('/api/v1/items/ADA-1/files?name=price.png', { method: 'POST', headers: { ...s.ada.headers, 'content-type': 'image/png', 'idempotency-key': 'f1' }, body: 'png' });
    expect(sent.status).toBe(200);
    await s.t.app.request('/api/v1/items/ADA-1/files?name=notes.txt', { method: 'POST', headers: { ...s.ada.headers, 'content-type': 'text/plain', 'idempotency-key': 'f2' }, body: 'words' });
    await move(s.t.ctx, s.ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    await move(s.t.ctx, s.ada.principal, 'ADA-1', { to: 'done', note: 'It shows on the shop.' }, 'm2');
    const shipped = await shippedLately(s.t.ctx, s.ada.principal);
    expect(shipped.map((x) => x.key)).toEqual(['ADA-1']);
    expect(shipped[0]).toMatchObject({ title: 'Show the sale price', state: 'Done', live: null, href: `/w/${s.ws.slug}/work/ADA-1` });
    expect(shipped[0]!.pictures.map((p) => p.name)).toEqual(['price.png']);
  });

  test('the timeline holds what the reader and their agents did, newest first, each with who did it and what kind it is', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await claim(s.t.ctx, s.runner, 'ADA-1', 60, 'c1');
    await move(s.t.ctx, s.runner, 'ADA-1', { to: 'doing' }, 'm1');
    await note(s.t.ctx, s.ada.principal, 'ADA-1', 'Keep it a week.', 'n1');
    const list = await timelineOf(s.t.ctx, s.ada.principal, { runs: [], acts: [], delivered: [] });
    expect(list.map((e) => [e.kind, e.who.kind])).toEqual([
      ['change', 'you'],
      ['move', 'agent'],
      // The walk-in order the runner's claim opened is the reader's: filed, then given its goal.
      ['change', 'you'],
      ['change', 'you'],
      ['run', 'agent'],
      ['change', 'you'],
    ]);
    expect(list[1]!.who.label).toBe('runner on box-1');
    expect(list[1]!.text).toBe('ADA-1 (Cache the prices): moved it from open to doing');
    expect(list[0]!.space?.slug).toBe(s.ws.slug);
  });

  test('a shipped item links the live thing: the address of the deployment that carried its commits', async () => {
    const s = await seeded();
    const admin = await s.t.bearer('ana', { admin: true });
    const created = await s.t.json(`/api/v1/workspaces/${s.ws.slug}/connectors`, { method: 'POST', headers: admin.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
    const source = created.body['id'] as string;
    const batch = async (body: Record<string, unknown>): Promise<void> => {
      expect((await s.t.json(`/api/v1/connector/${source}/batches`, { method: 'POST', headers: await s.t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], ...body }) })).status).toBe(202);
      await createWorker(s.t.ctx).drain();
    };
    const day = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
    const sha = 'a'.repeat(40);
    await put(s.t.ctx, s.ada.principal, { kind: 'SHOP', title: 'Prices answer from a cache', owner: 'me' }, 'r1');
    await batch({ deployments: [{ id: 'd1', repository: 'github.com/acme/shop', environment: 'production', sha, at: day(1), url: 'https://shop.example.com' }] });
    await batch({ changes: [{ repository: 'github.com/acme/shop', branch: 'main', head: sha, commits: [{ sha, at: day(2), title: 'cache the prices', files: [{ path: 'src/a.ts' }], work: ['ADA-1'], closes: ['ADA-1'], deployed: [{ environment: 'production', at: day(1), revision: sha }] }] }] });
    const [shipped] = await shippedLately(s.t.ctx, s.ada.principal);
    expect(shipped).toMatchObject({ key: 'ADA-1', live: 'https://shop.example.com' });
  });
});
