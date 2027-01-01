/** Who is on the other end of a card, and what an act on it will cause (VAN-5039): each case from the hub's own facts. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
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

/** A space with a work kind and an agentic kind under checkout, a scope ada stewards, and ada's runner agent. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, AGENTIC]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [scope('payments', undefined, 'ada@example.com'), scope('checkout', 'payments')]);
  await setWorkspaceScope(t.ctx.db, ada.principal.orgId, wsId, 'checkout');
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
  return { ada: ada.principal, agentId: agent.id };
});

/** A fresh copy of the shop, with the runner as a principal and two reads the tests share. */
async function seeded() {
  const t = await shop();
  const { ada, agentId } = t.made;
  const runner: Principal = { ...ada, agent: { id: agentId, label: 'runner on box-1' }, surface: 'mcp', run: 'run-1' };
  const found = (key: string) => findItem(t.ctx, ada, key);
  const end = async (key: string, asker: Parameters<typeof otherEndOf>[2] = null) => otherEndOf(t.ctx, await found(key), asker, (ids) => people(t.ctx, ids));
  return { t, ada: { principal: ada }, agentId, runner, found, end };
}

describe('what an act on a card will cause', () => {
  test('a note reaches nobody on an item no one holds, the queue on an owned one in progress, and the run of the agent that holds it, which stops when it lets go', async () => {
    const s = await seeded();
    const note = async (key: string) => (await outcomeOf(s.t.ctx, await s.found(key), { type: 'noted' }, 'note')).reach;
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    expect((await s.end('ADA-1')).where).toBe('nobody');
    expect(await note('ADA-1')).toBe('nobody');

    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Price the till', owner: 'me' }, 'p2');
    await move(s.t.ctx, s.ada.principal, 'ADA-2', { to: 'doing' }, 'm2');
    expect(await note('ADA-2')).toBe('queue');

    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Light the lantern', owner: 'me' }, 'p3');
    await claim(s.t.ctx, s.runner, 'ADA-3', 60, 'c3');
    await move(s.t.ctx, s.runner, 'ADA-3', { to: 'doing' }, 'm3');
    expect(await s.end('ADA-3')).toMatchObject({ where: 'running', run: expect.stringContaining('run-1') });
    expect(await note('ADA-3')).toBe('run');
    // The agent asks and lets go: the card says it stopped, never that it waits.
    await ask(s.t.ctx, s.runner, 'ADA-3', 'Should the cache live a week?', 'a3', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    await release(s.t.ctx, s.runner, 'ADA-3', undefined, 'r3');
    expect((await s.end('ADA-3', { kind: 'agent', name: 'runner on box-1', live: false })).where).toBe('stopped');
  });

  test('a routine: a move a delegation job in force fires on names the delegation job and the agent it hands the item to', async () => {
    const s = await seeded();
    const st = await grantStanding(s.t.ctx, s.ada.principal, { agent: s.agentId, scope: 'payments', policy: ['file', 'link', 'status'], ends: nextYear });
    await makeRoutine(s.t.ctx, s.ada.principal, { delegation: st.number, name: 'Start building', on: 'moved', kind: 'SW', to: 'doing' });
    await put(s.t.ctx, s.ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    const f = await s.found('ADA-1');
    expect((await outcomeOf(s.t.ctx, f, { type: 'moved', to: 'doing' }, 'answer')).reach).toBe('routine');
    // A move the routine does not name starts nothing.
    expect((await outcomeOf(s.t.ctx, f, { type: 'moved', to: 'done' }, 'move')).reach).not.toBe('routine');
  });

  test("a check's acts each say what the item becomes, who works next, and whether it comes back to the reader (VANR-392)", async () => {
    const s = await seeded();
    // A space whose built work a person checks (VAN-3135): by default proof does, and no person acts at the check.
    await s.t.ctx.db.query(`update workspaces set settings = settings || '{"steps":{"check":"person"}}'::jsonb where id = (select workspace_id from item_kinds where id = (select kind_id from key_codes where code = 'SB'))`);
    await put(s.t.ctx, s.ada.principal, { kind: 'SB', title: 'Settle the pile', owner: 'me' }, 'p1');
    const f = await s.found('ADA-1');
    const line = async (to: string) => (await outcomeOf(s.t.ctx, f, { type: 'moved', to }, 'note')).before;
    // Pass: it ships on proof, and nothing more comes to the owner.
    expect(await line('shipping')).toBe('It goes to Shipping. It moves on by itself once it is released. Nothing more comes to you.');
    // Fail: the agents build it again, and it comes back for the check.
    expect(await line('building')).toBe("ADA-1 goes to Building. Your note is kept on ADA-1. Your agents read it when one picks it up. None starts now. It comes back to you at Verifying, to pass.");
    // Fail the design: its plan waits on the owner's approval before any build.
    expect(await line('shaping')).toBe('ADA-1 goes to Shaping. Your note is kept on ADA-1. No agent will read it: none is set to pick this up. Then ADA-1 waits on you, at Shaping, to approve.');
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
