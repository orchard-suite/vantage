/** An approval is a card on its item (VAN-0014 point 11): choices, the hub's three lines, and an answer that is the approval itself. */
import { afterEach, describe, expect, test } from 'bun:test';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { testApp, type TestApp } from '../testing.ts';
import { findItem } from '../tracking/access.ts';
import { SHAPED } from '../tracking/footing-kit.ts';
import { ask } from '../tracking/questions.ts';
import { proveItems } from '../tracking/commits.ts';
import { startAnswer } from '../tracking/start.ts';
import { claim } from '../tracking/work.ts';
import { move, put, release } from '../tracking/write.ts';
import { itemAgents } from '../web/item-runs-data.ts';
import { approvalCards } from './approval-card.ts';
import { openingOf } from '../sprout/about.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KIND = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n';

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: KIND }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Queue the orders', owner: 'me', body: 'Orders go through a queue.' }, 'w1');
  await move(t.ctx, p, 'ADA-1', { to: 'shaping' }, 's1');
  const cards = async () => (await approvalCards(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'))).cards;
  const decide = (body: Record<string, string>, key: string) => t.json('/api/v1/approvals/card/ADA-1', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': key }, body: JSON.stringify(body) });
  return { t, p, cards, decide };
}

describe('an approval card', () => {
  test('a plan that lacks what its approval needs shows no card', async () => {
    const { cards } = await world();
    expect(await cards()).toEqual([]);
  });

  test('a ready plan shows as a card with choices and the three lines, and approving from the card approves the plan', async () => {
    const { t, p, cards, decide } = await world();
    await put(t.ctx, p, { item: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, 'b1');
    const [card, ...more] = await cards();
    expect(more).toEqual([]);
    expect(card).toMatchObject({ kind: 'approval', id: 'move:shaping', header: 'Approve the design?', why: 'Nobody builds it until its design has a yes.', multi: false });
    expect(card!.text).toStartWith('**Is the design for ADA-1 good enough to build?**');
    // The hub's three lines: what led here, what each choice starts, and what stays stuck.
    expect(card!.before).toStartWith('You last acted on ADA-1 today: you ');
    expect(card!.silent).toBe('With no answer, nobody goes on with it, and ADA-1 stays in Shaping.');
    expect(card!.choices.map((c) => [c.label, c.note])).toEqual([['Approve', undefined], ['Decline', 'needed']]);
    for (const c of card!.choices) expect(c.then!.length).toBeGreaterThan(20);
    expect(card!.choices[0]).toMatchObject({ line: 'The design is good to build as it reads.', pick: true, because: 'ada@example.com wrote the design and asks for your yes.' });
    expect(card!.choices[0]!.then).toStartWith('ADA-1 goes to Ready.');
    // The page offers the card's moves on the card alone, and the card leads it.
    const runs = (await itemAgents(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'), true)).runs;
    expect(runs.approvals?.map((c) => c.id)).toEqual(['move:shaping']);
    expect(runs.decides).toEqual(['ready', 'declined']);

    // A no needs the words that say why.
    const bare = await decide({ question: card!.id!, option: 'Decline' }, 'd0');
    expect(bare.status).toBe(400);
    expect(JSON.stringify(bare.body)).toContain('needs a few words');
    // Answering the card is the approval: no second step anywhere.
    const yes = await decide({ question: card!.id!, option: 'Approve' }, 'd1');
    expect(yes.status).toBe(200);
    expect(String(yes.body['line'])).toContain('shaping → ready');
    expect((await findItem(t.ctx, p, 'ADA-1')).item.state).toBe('ready');
    expect(await cards()).toEqual([]);
    // The card it answered no longer waits.
    expect((await decide({ question: 'move:shaping', option: 'Approve' }, 'd2')).status).toBe(409);
  });

  test('work that landed before its design was approved is said on the approval, and a start after the yes checks it first, so nobody builds it again', async () => {
    const { t, p, cards, decide } = await world();
    await put(t.ctx, p, { item: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, 'b1');
    const { id } = (await findItem(t.ctx, p, 'ADA-1')).item;
    const commit = (c: string, release?: { tag: string; at: string }) => ({ repository: 'github.com/acme/shop', sha: c.repeat(40), at: '2026-12-01T10:00:00Z', ...(release ? { release } : {}) });
    await proveItems(t.ctx, p.orgId, new Map([[id, [commit('a', { tag: 'v1.2.0', at: '2026-12-01T12:00:00Z' }), commit('b')]]]));
    const [card] = await cards();
    expect(card!.text).toStartWith('**Is the design for ADA-1 right, now that it is built?**');
    expect(card!.choices[0]!.because).toBe('2 commits for it have landed, and 1 is released, before anyone approved its design.');
    expect((await decide({ question: card!.id!, option: 'Approve' }, 'd1')).status).toBe(200);
    // Approved, a plain start is never refused, and its builder hears what landed before anything else to do.
    const ahead = async () => {
      const a = await startAnswer(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'));
      return [a.warnings.length, a.landed];
    };
    expect(await ahead()).toEqual([0, '2 commits for it have landed, and 1 is released']);
    expect((await openingOf(t.ctx, p, { item: 'ADA-1', start: true })).about.text).toContain('## What has landed already\n2 commits for it have landed, and 1 is released. Before you build anything, check each open line');
    // Once its work began, what landed is that work, and a start again asks nothing.
    await move(t.ctx, p, 'ADA-1', { to: 'building' }, 'm1');
    await move(t.ctx, p, 'ADA-1', { to: 'shaping', note: 'The queue drops orders.' }, 'm2');
    expect(await ahead()).toEqual([0, undefined]);
    expect((await cards())[0]!.text).toStartWith('**Is the design for ADA-1 good enough to build?**');
  });

  test("a person is offered no yes the hub would refuse: while an agent's run holds the item its card and moves are gone, and they come back when it lets go (VAN-3064)", async () => {
    const { t, p, cards, decide } = await world();
    await put(t.ctx, p, { item: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, 'b1');
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const run: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await claim(t.ctx, run, 'ADA-1', undefined, 'c1');
    expect(await cards()).toEqual([]);
    // A page read before the claim still sends its press: it hears why, in a person's words.
    const late = await decide({ question: 'move:shaping', option: 'Approve' }, 'd1');
    expect(late.status).toBe(409);
    expect(late.body['details']).toMatchObject({ say: 'An agent is working on ADA-1 now. You can move it when the agent stops.' });
    await release(t.ctx, run, 'ADA-1', undefined, 'r1');
    expect((await cards()).map((c) => c.id)).toEqual(['move:shaping']);
  });

  test('the approval sits before a question on the same item', async () => {
    const { t, p } = await world();
    await put(t.ctx, p, { item: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, 'b1');
    await ask(t.ctx, p, 'ADA-1', 'Which queue holds the orders?', 'q1', { header: 'Queue', why: 'The build picks its client from it.', words: true });
    const runs = (await itemAgents(t.ctx, p, await findItem(t.ctx, p, 'ADA-1'), true)).runs;
    expect(runs.approvals).toHaveLength(1);
    expect(runs.question?.header).toBe('Queue');
  });
});
