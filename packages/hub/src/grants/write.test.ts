/** An act granted once (grants/): it widens what agents may do, so who grants, whom it covers, and that each use is written down are guarded here. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { HttpError } from '../http.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { makeRoutine } from '../tracking/routine-write.ts';
import { undoRun } from '../tracking/undo.ts';
import { grantAct, revokeGrant } from './write.ts';
import { grantByNumber, grantUses, rebuildGrant } from './store.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'payments', name: 'payments', kind: 'team', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'payments');
  const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const desk = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'vantage', host: 'desk-1' });
  const standing = await grantStanding(t.ctx, ada.principal, { agent: laptop.id, scope: 'payments', policy: ['file'], ends: nextYear });
  return { ada, bob, laptop: laptop.id, desk: desk.id, standing: standing.number };
});

async function seeded() {
  const t = await base();
  const { ada, bob, laptop, desk, standing } = t.made;
  // Ada by her own hand, signed in; her agents in a session; Bob's agent.
  const hand: Principal = { ...ada.principal, via: 'session', surface: 'browser' };
  const agentOf = (id: string, who = ada.principal): Principal => ({ ...who, agent: { id, label: 'vantage' }, surface: 'mcp', run: `run-${id}` });
  const routine = (p: Principal, key: string) => makeRoutine(t.ctx, p, { delegation: standing, name: `Start building ${key}`, on: 'moved', kind: 'SW', to: 'doing' });
  return { t, ada, bob, hand, laptop: agentOf(laptop), desk: agentOf(desk), bobs: agentOf(laptop, bob.principal), laptopId: laptop, routine };
}

describe('an act granted once', () => {
  test('an agent is refused the act with no grant, and told how its person grants it or takes it as a step', async () => {
    const { t, laptop, routine } = await seeded();
    const e = await refusal(routine(laptop, 'a'));
    expect(e.status).toBe(403);
    expect(e.message).toContain('grant their agents this act once');
    expect(e.message).toContain('act: job');
    // Every gate of an act asks the grant, the item tool's undo of a run as well as the Desk's.
    expect((await refusal(undoRun(t.ctx, laptop, 'run-1', { preview: true }, undefined))).message).toContain('act: undo-run');
  });

  test('granted, every agent of the person takes it, and each time is written down with its agent and run', async () => {
    const { t, ada, hand, laptop, desk, laptopId, routine } = await seeded();
    const { grant, changed } = await grantAct(t.ctx, hand, { act: 'job' });
    expect(changed).toBe(true);
    await routine(laptop, 'a');
    await routine(desk, 'b');
    const after = (await grantByNumber(t.ctx.db, ada.principal.orgId, grant.number))!;
    expect(after.uses).toBe(2);
    const uses = await grantUses(t.ctx.db, grant.id);
    expect(uses.map((u) => u.what)).toEqual(['made routines/2', 'made routines/1']);
    expect(uses[1]).toMatchObject({ agentId: laptopId, run: `run-${laptopId}` });
    const { folded, stored } = await rebuildGrant(t.ctx.db, grant.id);
    expect(folded).toEqual(stored!);
  });

  test("a grant covers only its person's agents, one it names, and no job agent", async () => {
    const { t, hand, laptop, desk, bobs, laptopId, routine } = await seeded();
    await grantAct(t.ctx, hand, { act: 'job', agent: laptopId });
    await routine(laptop, 'a');
    expect((await refusal(routine(desk, 'b'))).status).toBe(403);
    expect((await refusal(routine(bobs, 'c'))).status).toBe(403);
    const job: Principal = { ...laptop, token: { id: 'tok-job', kind: 'automation', scope: { reach: 'installs', workspaceIds: [] } } };
    expect((await refusal(routine(job, 'd'))).status).toBe(403);
  });

  test('only the person grants or revokes, by their own hand: never an agent, a token, or someone else', async () => {
    const { t, ada, bob, hand, laptop, routine } = await seeded();
    expect((await refusal(grantAct(t.ctx, laptop, { act: 'job' }))).status).toBe(403);
    // A personal token is not a hand: an agent holding one never grants itself an act.
    expect((await t.json('/api/v1/grants', { method: 'POST', headers: ada.headers, body: JSON.stringify({ act: 'job' }) })).status).toBe(403);
    expect((await refusal(grantAct(t.ctx, hand, { act: 'approve' }))).status).toBe(400);
    const { grant } = await grantAct(t.ctx, hand, { act: 'job' });
    expect((await refusal(revokeGrant(t.ctx, { ...bob.principal, via: 'session', surface: 'browser' }, grant.number))).status).toBe(404);
    expect((await revokeGrant(t.ctx, hand, grant.number)).changed).toBe(true);
    expect((await refusal(routine(laptop, 'a'))).status).toBe(403);
  });
});
