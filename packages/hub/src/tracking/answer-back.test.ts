/** An answer goes back to whoever asked, so a question an agent asked never ends with nobody reading the answer (VAN-3146). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { answerQuestion, ask } from './questions.ts';
import { put, release } from './write.ts';
import { claim } from './work.ts';
import { wakePass } from './wake.ts';
import { queue, queueText } from './queue.ts';
import { retirePersonLines } from './person-lines.ts';
import { outcomeOf } from '../desk/other-end.ts';


const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

/** A person, an agent of theirs, two runs of it, and an item the person owns that nobody delegated and nobody started. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'runner', client: 'runner', host: 'box-1' });
  return { ada, agent };
});

async function seeded() {
  const t = await base();
  const { ada, agent } = t.made;
  const run = (id: string): Principal => ({ ...ada.principal, agent: { id: agent.id, label: 'runner on box-1' }, surface: 'mcp', run: id });
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  const offered = async (p: Principal) => (await queue(t.ctx, p)).cards.map((c) => c.key);
  return { t, ada, agentId: agent.id, run, item, offered };
}

describe('an answer goes back to whoever asked', () => {
  test('an agent asks and its session ends: the answer wakes it, and once nothing resumes it, the item waits first in its queue', async () => {
    const w = await seeded();
    const first = w.run('run-1');
    await claim(w.t.ctx, first, 'ADA-1', 60, 'c1');
    await ask(w.t.ctx, first, 'ADA-1', 'Should the cache live a week?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    await release(w.t.ctx, first, 'ADA-1', undefined, 'r1');
    // Before the answer, the card says where it goes: the session that asked.
    const said = await outcomeOf(w.t.ctx, await findItem(w.t.ctx, w.ada.principal, 'ADA-1'), { type: 'answered' }, 'answer');
    expect(said.reach).toBe('run');
    expect(said.before).toBe("Your answer wakes the session of your agent that asked, and it goes on with ADA-1. If that session cannot resume, ADA-1 waits first in your agent's queue.");
    await answerQuestion(w.t.ctx, w.ada.principal, 'ADA-1', { text: 'A week.' }, 'ans1');
    expect((await w.item()).answer).toMatchObject({ agentId: w.agentId, userId: w.ada.principal.userId });
    // The session that asked is woken first, and the item is held for it.
    expect((await w.item()).resume).toMatchObject({ run: 'run-1', woke: true });
    expect(await wakePass(w.t.ctx)).toBe(0);
    const next = w.run('run-2');
    expect(await w.offered(next)).toEqual([]);
    // Nothing resumed it: the item is the next session's, first, with the answer to read.
    await w.t.ctx.db.query("update runs set seen_at = now() - interval '1 hour', last_at = now() - interval '1 hour' where id = 'run-1'");
    await w.t.ctx.db.query("update item_rows set resume_until = now() - interval '1 minute' where key = 'ADA-1'");
    const q = await queue(w.t.ctx, next);
    expect(q.cards.map((c) => [c.key, c.answered])).toEqual([['ADA-1', true]]);
    expect(queueText(q)).toContain('answered: a person answered the question asked on it; read the answer in ADA-1#history, and go on');
    // The claim reads it, and it is no longer offered for the answer.
    await claim(w.t.ctx, next, 'ADA-1', 60, 'c2');
    expect((await w.item()).answer).toBeNull();
    await release(w.t.ctx, next, 'ADA-1', undefined, 'r2');
    expect(await w.offered(w.run('run-3'))).toEqual([]);
  });

  test("the hub asked, as when a person line retired: the answer goes to the owner's agents", async () => {
    const w = await seeded();
    await w.t.ctx.db.query("insert into item_bodies (id, item_id, text) select 'legacy', id, $1 from item_rows where key = 'ADA-1'", ['## Done when\n\n- (person) The owner picks how long the cache lives.\n']);
    await w.t.ctx.db.query("update item_rows set body_id = 'legacy' where key = 'ADA-1'");
    expect(await retirePersonLines(w.t.ctx.db)).toBe(1);
    const said = await outcomeOf(w.t.ctx, await findItem(w.t.ctx, w.ada.principal, 'ADA-1'), { type: 'answered' }, 'answer');
    expect(said).toMatchObject({ reach: 'queue', before: 'Your answer goes to the agents that work for the owner of ADA-1. They read it the next time one starts, and take up ADA-1 first.' });
    expect(await w.offered(w.run('run-1'))).toEqual([]);
    await answerQuestion(w.t.ctx, w.ada.principal, 'ADA-1', { text: 'A week.' }, 'ans1');
    expect(await w.offered(w.run('run-1'))).toEqual(['ADA-1']);
  });

  test('a person asked: the answer tells them, and no agent is offered the item', async () => {
    const w = await seeded();
    await ask(w.t.ctx, w.ada.principal, 'ADA-1', 'Is a week long enough?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    await answerQuestion(w.t.ctx, w.ada.principal, 'ADA-1', { text: 'Yes.' }, 'ans1');
    expect((await w.item()).answer).toBeNull();
    expect(await w.offered(w.run('run-1'))).toEqual([]);
  });
});
