/** Who is on the other end of a card, and what an act on it will cause (VAN-5039): each case from the hub's own facts. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { replaceScopes, setWorkspaceScope } from '../scopes/repo.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { people } from '../tracking/read.ts';
import { move, put, release } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { ask } from '../tracking/questions.ts';
import { grantStanding } from '../tracking/standing-write.ts';
import { makeRoutine } from '../tracking/routine-write.ts';
import { membersOf } from '../tracking/gate.ts';
import { groundOf } from '../tracking/ground.ts';
import { closedMoves, otherEndOf, outcomeOf } from './other-end.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';
const scope = (id: string, parent?: string, steward?: string) => ({ id, name: id, kind: 'team', ...(parent ? { parent } : {}), ...(steward ? { steward } : {}), facets: [], profile: {}, topics: {} });
const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, AGENTIC]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com'), scope('checkout', 'payments')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'checkout');
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
  const runner: Principal = { ...ada.principal, agent: { id: agent.id, label: 'runner on box-1' }, surface: 'mcp', run: 'run-1' };
  const found = (key: string) => findItem(t.ctx, ada.principal, key);
  const end = async (key: string, asker: Parameters<typeof otherEndOf>[2] = null) => otherEndOf(t.ctx, await found(key), asker, (ids) => people(t.ctx, ids));
  return { t, ada, agentId: agent.id, runner, found, end };
}

describe('what an act on a card will cause', () => {
  test('nobody: an item no one owns or holds keeps the note, and the card says what would start a run', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    expect(await s.end('ADA-1')).toEqual({ where: 'nobody', line: 'No one holds ADA-1.' });
    const o = await outcomeOf(s.t.ctx, await s.found('ADA-1'), { type: 'noted' }, 'note');
    expect(o.reach).toBe('nobody');
    expect(o.before).toBe('Your note is kept on ADA-1, and no agent will read it. Nothing starts a run. To start one, take it yourself, delegate it to your agents, or turn on a routine.');
  });

  test("the queue: an owned item in progress waits for the owner's agents' next session", async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await move(s.t.ctx, s.ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    const o = await outcomeOf(s.t.ctx, await s.found('ADA-1'), { type: 'noted' }, 'note');
    expect(o).toMatchObject({ reach: 'queue', after: "Kept on ADA-1. It waits for your agents' next session." });
  });

  test('a run: an agent that holds the item reads the answer now, and the card links its run', async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await claim(s.t.ctx, s.runner, 'ADA-1', 60, 'c1');
    await move(s.t.ctx, s.runner, 'ADA-1', { to: 'doing' }, 'm1');
    expect(await s.end('ADA-1')).toMatchObject({ where: 'running', line: 'runner on box-1 holds ADA-1 and works on it now.', run: expect.stringContaining('run-1') });
    expect(await outcomeOf(s.t.ctx, await s.found('ADA-1'), { type: 'noted' }, 'note')).toMatchObject({ reach: 'run', before: 'Your note goes to the run that holds ADA-1, and it goes on.' });

    // The agent asks and lets go: the card says it stopped, never that it waits.
    await ask(s.t.ctx, s.runner, 'ADA-1', 'Should the cache live a week?', 'a1');
    await release(s.t.ctx, s.runner, 'ADA-1', undefined, 'r1');
    expect(await s.end('ADA-1', { kind: 'agent', name: 'runner on box-1', live: false })).toEqual({ where: 'stopped', line: 'runner on box-1 asked this, then let go of ADA-1. No session holds it.' });
  });

  test('a routine: a move a routine in force fires on names the routine and the agent it hands the item to', async () => {
    const s = await seeded();
    const st = await grantStanding(s.t.ctx, s.ada.principal, { agent: s.agentId, scope: 'payments', policy: ['file', 'link', 'status'], ends: nextYear });
    await makeRoutine(s.t.ctx, s.ada.principal, { delegation: st.number, name: 'Start building', on: 'moved', kind: 'SW', to: 'doing' });
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    const f = await s.found('ADA-1');
    expect(await outcomeOf(s.t.ctx, f, { type: 'moved', to: 'doing' }, 'answer')).toMatchObject({ reach: 'routine', before: 'ADA-1 goes to Doing. Your answer starts a run: routine 1 (Start building) hands ADA-1 to runner on box-1. It comes back to you at In review, to approve.' });
    // A move the routine does not name starts nothing.
    expect((await outcomeOf(s.t.ctx, f, { type: 'moved', to: 'done' }, 'move')).before).toBe('This moves ADA-1 to Done, and no run starts.');
  });

  test("a check's acts each say what the item becomes, who works next, and whether it comes back to the reader (VANR-392)", async () => {
    const s = await seeded();
    // A space whose built work a person checks (VAN-3135): by default proof does, and no person acts at the check.
    await s.t.ctx.db.query(`update workspaces set settings = settings || '{"steps":{"check":"person"}}'::jsonb where id = (select workspace_id from item_kinds where id = (select kind_id from key_codes where code = 'SB'))`);
    await put(s.t.ctx, s.ada.principal, { kind: 'SB', title: 'Settle the pile', owner: 'me' }, 'p1');
    const f = await s.found('ADA-1');
    const line = async (to: string) => (await outcomeOf(s.t.ctx, f, { type: 'moved', to }, 'note')).before;
    // Pass: it ships on proof, and nothing more comes to the owner.
    expect(await line('shipping')).toBe('ADA-1 goes to Shipping. Its release moves it on, on proof: nothing more comes to you.');
    // Fail: the agents build it again, and it comes back for the check.
    expect(await line('building')).toBe("ADA-1 goes to Building. Your note is kept on ADA-1, and it waits in your agents' queue. No run starts now; the next agent session that takes ADA-1 reads it. It comes back to you at Verifying, to pass.");
    // Fail the design: its plan waits on the owner's approval before any build.
    expect(await line('shaping')).toBe('ADA-1 goes to Shaping. Your note is kept on ADA-1, and no agent will read it. Nothing starts a run. To start one, take it yourself, delegate it to your agents, or turn on a routine. Then ADA-1 waits on you, at Shaping, to approve.');
  });

  test("a card names each move the reader's role draws and the gate closes, with the gate's reason", async () => {
    const s = await seeded();
    await put(s.t.ctx, s.ada.principal, { kind: 'SB', title: 'Scaffold the repository', owner: 'me' }, 'p1');
    await move(s.t.ctx, s.ada.principal, 'ADA-1', { to: 'shaping' }, 'm1');
    const f = await s.found('ADA-1');
    const closed = closedMoves(f.kind.definition, f.item, f.caller, await membersOf(s.t.ctx.dbRead, s.ada.principal.orgId, f.kind.definition), await groundOf(s.t.ctx, f.item));
    // Approve is the owner's and allows self approval, yet the item lacks what approval needs: the card says so, never "your turn" with no reason.
    expect(closed.map((c) => c.label)).toEqual(['approve']);
    expect(closed[0]!.why).toContain('needs a Done when list first');
    expect(closed[0]!.why).toContain('label size set first');
    expect(closed[0]!.why).not.toContain('Open to you');
  });
});
