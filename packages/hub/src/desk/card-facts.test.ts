/** The hub writes three lines on every question card from its own facts (VAN-0014 point 2): what led here since the reader last acted, what each answer starts, and what stays stuck with no answer. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { orphanQuestion } from '../tracking/hub-questions.ts';
import { ask, hubAsksOf } from '../tracking/questions.ts';
import { stateById } from '../tracking/store.ts';
import { claim } from '../tracking/work.ts';
import { link, note, put } from '../tracking/write.ts';
import { questionOf } from './stage.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const CHOICES = [
  { label: 'A day', line: 'Prices stay fresh; twice the calls.', pick: true, because: 'Prices change daily during a sale.' },
  { label: 'A week', line: 'The fewest calls; a price can be six days old.' },
  { label: 'A month', line: 'Almost no calls; prices go stale.' },
];

async function seeded() {
  const t = await testApp();
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Show the cached prices', owner: 'me' }, 'p2');
  await link(t.ctx, ada.principal, 'ADA-2', { rel: 'waits-on', target: 'ADA-1' }, 'l1');
  const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
  const card = async (p: Principal = ada.principal) => (await questionOf(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'))).card;
  return { t, ada, bob, agent, card };
}

describe('the lines the hub writes on a question card', () => {
  test("the lead-up starts at the reader's own last act and says what moved since", async () => {
    const { t, ada, agent, card } = await seeded();
    await claim(t.ctx, agent, 'ADA-1', undefined, 'c1');
    await note(t.ctx, agent, 'ADA-1', 'The supplier allows 100 calls a day.', 'n1');
    await ask(t.ctx, agent, 'ADA-1', '**How long should a price live?**', 'a1', { header: 'Cache life', why: 'The deploy waits on it.', asks: 'choice', choices: CHOICES });
    const c = await card();
    expect(c.before).toBe('You last acted on ADA-1 today: you filed it. Since then an agent worked on it once and a note was added.');
    // Each choice says what picking it starts: the hub's own read of where the answer goes.
    expect(c.choices).toHaveLength(3);
    for (const x of c.choices) expect(x.then).toBe('Your answer goes to the agent working on ADA-1.');
    expect(c.then).toBe(c.choices[0]!.then);
    // No answer: the run that asked keeps waiting, the item stays where it is, and what waits on it is named: the first with its title, the rest counted (the agent's own walk-in waits on it too).
    expect(c.silent).toBe('With no answer, claude-code on laptop-1 keeps waiting, and ADA-1 stays in Open. ADA-2 (Show the cached prices) and 1 more wait on it.');
    void ada;
  });

  test('a reader who never acted on the item reads who filed it', async () => {
    const { t, ada, bob, agent, card } = await seeded();
    const wsId = (await findItem(t.ctx, ada.principal, 'ADA-1')).item.workspaceId;
    await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g1', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
    await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', { header: 'Region', why: 'The deploy waits on it.', words: true, asks: 'yours' });
    const c = await card(bob.principal);
    expect(c.before).toBe('ada@example.com filed ADA-1 today, and you have not acted on it. Nothing else happened on it before this question.');
    expect(c.silent).toStartWith('With no answer, the question stays open, and ADA-1 stays in Open.');
    expect(c.then).toBeTruthy();
  });

  test("a question the hub wrote keeps the hub's own lines", async () => {
    const { t, ada, card } = await seeded();
    const { item, kind } = await findItem(t.ctx, ada.principal, 'ADA-1');
    const q = orphanQuestion('ADA-1');
    await itemTransaction(t.ctx.db, async (tx) => {
      const s = (await stateById(tx, item.id, true))!;
      const members = await membersOf(tx, s.orgId, kind.definition);
      await hubAsksOf(tx, s.orgId, s, [s.owner!], q, (x) => namedBy(kind.definition, x, members));
    });
    const c = await card();
    expect(c.before).toBe(q.shape.before);
    expect(c.silent).toBe(q.shape.silent);
    expect(c.choices.map((x) => x.then)).toEqual(q.shape.choices!.map((x) => x.then));
  });
});
