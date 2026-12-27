/** Started work nothing can start says so, with the fix (VANW-2145, VAN-3211); the item's page leads with it. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { listsFor } from './projects.ts';
import { beat } from './liveness.ts';
import { put } from './write.ts';
import { listenerBeat } from './wake.ts';
import { startItem } from './start.ts';
import { goReach } from './go-reach.ts';
import { goLeadOf } from '../web/item-go.ts';

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };

const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: SEAT.machine });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  const goal = (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title: 'Cache the prices', owner: 'me' }, 'g1')).key;
  return { ada, p, own, session, goal };
});

async function seeded() {
  const t = await desk();
  const { p } = t.made;
  const item = async (key: string) => (await findItem(t.ctx, p, key)).item;
  /** Starts the goal as `by`, in their words, and answers the reach of its go. */
  const start = async (by: Principal) => {
    await startItem(t.ctx, by, t.made.goal, true, 's1', 'Ship the price cache');
    const s = await item(t.made.goal);
    return { s, reach: (n?: { who: string; whose: string }) => goReach(t.ctx.db, { orgId: p.orgId, scope: s.scope, go: s.go! }, n) };
  };
  /** Lets people name their own machines as hosts, as an admin does in Sprout's settings. */
  const hostsOn = async () => {
    const as = { ...t.made.ada.headers, origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    expect((await t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) })).status).toBe(200);
    return as;
  };
  return { t, ...t.made, item, start, hostsOn };
}

describe('started work nothing can start', () => {
  test('a start in a browser for a machine no host or standing conversation reaches says why, and the fix', async () => {
    const w = await seeded();
    const { s, reach } = await w.start(w.p);
    expect(s.go).toMatchObject({ by: w.p.userId, words: 'Ship the price cache' });
    expect((await reach())?.why).toBe('No agent of yours is connected on a machine that can run it. No machine is set up to run work, and no conversation runs its program.');
    // Where the estate lets nobody name a host, the one fix is a standing conversation.
    expect((await reach())?.fixes).toEqual(['In the conversation that runs its program on that machine, say it stands for its program. Work you start then wakes it, and it opens the worker.']);
    // Named for another person, the words name them.
    expect((await reach({ who: 'Ada', whose: "Ada's" }))?.why).toContain("No agent of Ada's is connected");
  });

  test('a host on the machine, or a go on a template, reaches; where hosts are allowed the fix names `vantage host on` first', async () => {
    const w = await seeded();
    const as = await w.hostsOn();
    const { s, reach } = await w.start(w.p);
    expect((await reach())?.fixes[0]).toContain('run `vantage host on`');
    expect((await w.t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'PUT', headers: as })).status).toBe(200);
    expect(await reach()).toBeUndefined();
    await w.t.json(`/api/v1/hosts/${SEAT.machine}`, { method: 'DELETE', headers: as });
    expect(await goReach(w.t.ctx.db, { orgId: w.p.orgId, scope: s.scope, go: { ...s.go!, seat: 'builder' } })).toBeUndefined();
  });

  test('a start from a session reaches only while a listener on its machine can wake it', async () => {
    const w = await seeded();
    const { reach } = await w.start(w.session);
    expect((await reach())?.why).toContain('The conversation that started it cannot be reached: nothing on laptop-1 is listening for the hub');
    await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: SEAT.machine, apps: ['t3'] });
    expect(await reach()).toBeUndefined();
  });
});

describe("the go an item's page leads with", () => {
  test('a started item leads with who started it, their words, and why nothing can start it; an item nobody started has none', async () => {
    const w = await seeded();
    expect(await goLeadOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, w.goal))).toBeUndefined();
    await w.start(w.p);
    const lead = await goLeadOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, w.goal));
    expect(lead).toMatchObject({ by: 'you', words: 'Ship the price cache' });
    expect(lead?.above).toBeUndefined();
    expect(lead?.says).toStartWith('No agent of yours is connected');
  });
});
