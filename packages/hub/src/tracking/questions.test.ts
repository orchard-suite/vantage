/** A question is a fact on an item, never a state (VAN-3137): asked in any state, it moves nothing, and the answer clears it. */
import { describe, expect, test } from 'bun:test';
import { headVersionOf, world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { roadmapOf } from './roadmap-view.ts';
import type { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { hasFact } from './facts.ts';
import { cardOf, find } from './read.ts';
import { move, put } from './write.ts';
import { answerQuestion, ask, askedOf, withdrawQuestion } from './questions.ts';
import { read as readText } from '../text/read.ts';
import { timelineOf } from '../web/item-timeline.ts';
import { retirePersonLines } from './person-lines.ts';
import { answerCard } from '../sprout/start-card.ts';
import type { KindDef } from './kinds.ts';

/** Choices of the chat's question shape, each with a line (VAN-3142). */
const choose = (...labels: string[]) => ({ header: 'A question', why: 'The work waits on it.', asks: 'choice' as const, choices: labels.map((label, i) => ({ label, line: `Pick ${label}.`, ...(i === 0 ? { pick: true, because: 'It is the safer path.' } : {}) })) });


const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const PLAN = 'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item }\nviews: []\n';

/** A kind of its own that parks a question in a state, as kinds did before VAN-3137. */
const PARKED = `title: Shop jobs
kind: { prefix: SJ, name: Shop jobs, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a shop job moves
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: waiting, text: Waiting, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start, who: [author] }
      - { from: doing, to: waiting, label: ask, who: [author], needs: [note] }
      - { from: waiting, to: doing, label: answer, who: [author] }
      - { from: doing, to: done, label: finish, who: [author] }
`;

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A space that holds one kind, seeded once for each kind a test reads. */
const spaces = new Map([WORK, PLAN, PARKED].map((yaml) => [yaml, world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  const made = await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) });
  expect(made.status).toBe(201);
  const slug = (await t.ctx.db.query<{ slug: string }>('select d.slug from documents d join item_kinds k on k.document_id = d.id order by d.created_at desc limit 1'))[0]!.slug;
  return { me, ws, slug };
})]));

async function seeded(yaml = WORK) {
  const t = await spaces.get(yaml)!();
  const { me, ws, slug } = t.made;
  const item = async (key: string) => (await findItem(t.ctx, me.principal, key)).item;
  return { t, me, ws, slug, item };
}

describe('a question on an item', () => {
  test('is asked in any state and moves nothing; the item waits on its person until the answer clears it', async () => {
    const { t, me, item } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    // Not started: it stays open.
    expect((await ask(t.ctx, me.principal, 'AUTH-1', 'Which region holds the cache?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' })).line).toBe('AUTH-1 asks a person; it stays in open and waits on their answer');
    const asked = await item('AUTH-1');
    expect(asked.state).toBe('open');
    expect(asked.questions.map((q) => [q.text, q.to])).toEqual([['Which region holds the cache?', [{ kind: 'user', id: me.principal.userId }]]]);
    expect(await hasFact(t.ctx.db, asked.id, 'waiting')).toBe(true);
    expect((await find(t.ctx, me.principal, { kinds: ['SW'], fact: 'waiting' })).rows.map((r) => r.key)).toEqual(['AUTH-1']);
    // Under way, a second question stands beside the first.
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    await ask(t.ctx, me.principal, 'AUTH-1', 'How long does a price live?', 'a2', choose('A day', 'A week'));
    expect((await item('AUTH-1')).questions).toHaveLength(2);
    // An answer names the question, or takes the newest that asks the person.
    expect((await answerQuestion(t.ctx, me.principal, 'AUTH-1', { option: 'A day' }, 'q1')).line).toBe('AUTH-1 answered: A day; it stays in doing');
    expect((await item('AUTH-1')).questions.map((q) => q.text)).toEqual(['Which region holds the cache?']);
    await answerQuestion(t.ctx, me.principal, 'AUTH-1', { text: 'Central US.' }, 'q2');
    const answered = await item('AUTH-1');
    expect([answered.state, answered.questions]).toEqual(['doing', []]);
    expect(await hasFact(t.ctx.db, answered.id, 'waiting')).toBe(false);
    // Done work asks nothing more, and a question still open closes with it (VAN-3137).
    await ask(t.ctx, me.principal, 'AUTH-1', 'Warm it on deploy?', 'a4', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'done' }, 'm2');
    expect((await item('AUTH-1')).questions).toEqual([]);
    expect((await refusal(ask(t.ctx, me.principal, 'AUTH-1', 'One more thing?', 'a3', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' }))).status).toBe(409);
  });

  test('on a roadmap item, an agent asks with answers as on a work item; its person sees it on the card, the roadmap, and a query, and the answer clears it', async () => {
    const { t, me, item } = await seeded(PLAN);
    await put(t.ctx, me.principal, { kind: 'PLAN', title: 'Prices answer in a blink', owner: 'me' }, 'p1');
    const state = (await item('AUTH-1')).state;
    const laptop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
    expect((await ask(t.ctx, agent, 'AUTH-1', '**Which lane comes first?**', 'a1', choose('Lane 1', 'Lane 3'))).line).toBe(`AUTH-1 asks a person: Lane 1, Lane 3; it stays in ${state} and waits on their answer`);
    const f = await findItem(t.ctx, me.principal, 'AUTH-1');
    expect(f.item.state).toBe(state);
    expect((await cardOf(t.ctx, me.principal, f)).turn).toContain('to answer its question');
    const asking = async () => (await roadmapOf(t.ctx, me.principal, 'PLAN')).items.find((i) => i.key === 'AUTH-1')?.asking ?? false;
    expect(await asking()).toBe(true);
    expect((await find(t.ctx, me.principal, { kinds: ['PLAN'], fact: 'waiting' })).rows.map((r) => r.key)).toEqual(['AUTH-1']);
    await answerQuestion(t.ctx, me.principal, 'AUTH-1', { option: 'Lane 3' }, 'q1');
    expect([(await item('AUTH-1')).state, (await item('AUTH-1')).questions]).toEqual([state, []]);
    expect(await asking()).toBe(false);
  });

  test("asks a request's asker, else the owner, else whoever asked for it", () => {
    const work = { root: 'work-item', base: 'work-item' } as unknown as KindDef;
    const request = { root: 'request', base: 'request' } as unknown as KindDef;
    const owner = { kind: 'team' as const, id: 'shop' };
    expect(askedOf(request, { askerId: 'u-ana', owner })).toEqual([{ kind: 'user', id: 'u-ana' }]);
    // A ruling on a request is its owner's, never the person who asked for the work.
    expect(askedOf(request, { askerId: 'u-ana', owner }, undefined, 'ruling')).toEqual([owner]);
    expect(askedOf(work, { askerId: 'u-ana', owner })).toEqual([owner]);
    expect(askedOf(work, { askerId: 'u-ana', owner: null })).toEqual([{ kind: 'user', id: 'u-ana' }]);
    expect(askedOf(work, { askerId: null, owner: null }, 'u-ben')).toEqual([{ kind: 'user', id: 'u-ben' }]);
  });

  test('a kind that drops its waiting state takes each item there back to where it was asked, its question open on it', async () => {
    const { t, me, ws, slug, item } = await seeded(PARKED);
    await put(t.ctx, me.principal, { kind: 'SJ', title: 'Paint the sign', owner: 'me' }, 'p1');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'waiting', note: 'Which blue?' }, 'm2');
    // The move a question made before VAN-3137 carried the question on it.
    await t.ctx.db.query(`update item_events set data = data || '{"question": true}' where type = 'moved' and data ->> 'to' = 'waiting'`);
    const yaml = PARKED.replace(/ {6}- \{ id: waiting.*\n/, '').replace(/ {6}- \{ from: (doing, to: waiting|waiting, to: doing).*\n/g, '').replace('lifecycle: flow }', 'lifecycle: flow, restate: { waiting: open } }');
    const saved = await t.json(`/api/v1/workspaces/${ws}/documents/${slug}`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ yaml, expectedVersion: await headVersionOf(t, ws, slug) }) });
    expect(saved.status).toBe(200);
    const after = await item('AUTH-1');
    // It was asked in doing, so it goes back there; the map's open is for an item no question parked.
    expect(after.state).toBe('doing');
    expect(after.questions.map((q) => [q.text, q.by])).toEqual([['Which blue?', me.principal.userId]]);
    expect(await hasFact(t.ctx.db, after.id, 'waiting')).toBe(true);
  });
});

describe('a question withdrawn (VAN-3137)', () => {
  test('the side that asked takes it back with why; it clears the wait, answers nothing, and shows in the history; anyone else is refused', async () => {
    const { t, me, ws, item } = await seeded();
    const bob = await t.bearer('bob');
    await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g-bob', org_id, id, 'user', $1, 'author' from workspaces where slug = $2`, [bob.principal.userId, ws]);
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    const laptop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
    await ask(t.ctx, agent, 'AUTH-1', 'Which region holds the cache?', 'a1', choose('East', 'West'));
    // No agent answers, and nobody from another side withdraws.
    expect((await refusal(answerQuestion(t.ctx, agent, 'AUTH-1', { option: 'East' }, 'q1'))).status).toBe(403);
    expect((await refusal(withdrawQuestion(t.ctx, bob.principal, 'AUTH-1', { note: 'Not needed.' }, 'w0'))).status).toBe(409);
    const id = (await item('AUTH-1')).questions[0]!.id;
    expect((await refusal(withdrawQuestion(t.ctx, bob.principal, 'AUTH-1', { note: 'Not needed.', question: id }, 'w1'))).status).toBe(403);
    expect((await refusal(withdrawQuestion(t.ctx, agent, 'AUTH-1', { note: ' ' }, 'w2'))).status).toBe(400);
    // Another agent acting for the same person takes it back.
    const other: Principal = { ...agent, run: 'run-2' };
    expect((await withdrawQuestion(t.ctx, other, 'AUTH-1', { note: 'The region was set in SHOP-2001.' }, 'w3')).line).toBe('AUTH-1 withdrew its question; it stays in open');
    const after = await item('AUTH-1');
    expect([after.state, after.questions]).toEqual(['open', []]);
    expect(await hasFact(t.ctx.db, after.id, 'waiting')).toBe(false);
    expect((await readText(t.ctx, me.principal, ['AUTH-1#history'])).text).toContain('withdrew its question: The region was set in SHOP-2001.');
    expect((await timelineOf(t.ctx, await findItem(t.ctx, me.principal, 'AUTH-1'))).entries.some((e) => e.what === 'withdrew its question' && e.text === 'The region was set in SHOP-2001.')).toBe(true);
    expect((await refusal(withdrawQuestion(t.ctx, agent, 'AUTH-1', { note: 'Again.' }, 'w4'))).status).toBe(409);
  });

  test("a question the hub asked is withdrawn by the item's owner side, in any state, even done", async () => {
    const { t, me, item } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    // The person-line pass asks as the hub, as no person.
    await t.ctx.db.query("insert into item_bodies (id, item_id, text) select 'legacy', id, $1 from item_rows where key = 'AUTH-1'", ['## Done when\n\n- (person) The owner likes it.\n']);
    await t.ctx.db.query("update item_rows set body_id = 'legacy' where key = 'AUTH-1'");
    expect(await retirePersonLines(t.ctx.db)).toBe(1);
    expect((await item('AUTH-1')).questions.map((q) => q.by)).toEqual([null]);
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'doing' }, 'm1');
    const laptop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    const agent: Principal = { ...me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp' };
    await withdrawQuestion(t.ctx, agent, 'AUTH-1', { note: 'Asked in error by the person-line pass.' }, 'w1');
    expect((await item('AUTH-1')).questions).toEqual([]);
    await move(t.ctx, me.principal, 'AUTH-1', { to: 'done' }, 'm2');
  });

  test('a Start card files nothing; Start files the work once, makes the item wait on it, and answers the card; Not now files nothing; no agent presses it', async () => {
    const { t, me, item } = await seeded();
    await put(t.ctx, me.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    const laptop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
    // An agent working alone may raise one (VAN-3201): it files nothing.
    const alone: Principal = { ...me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1', background: { kind: 'routine', ref: 'ins-1' } };
    const work = { title: 'Price feed sends the region', done: ['- The feed names a region.', 'The cache reads it.'], template: 'feed-writer' };
    const count = async () => (await t.ctx.db.query<{ n: number }>('select count(*)::int as n from items'))[0]!.n;
    const before = await count();
    await ask(t.ctx, alone, 'AUTH-1', 'The cache needs the region from the price feed, which another repository holds.', 'a1', { header: 'The price feed needs a change', why: 'AUTH-1 cannot cache by region without it.', work });
    expect(await count()).toBe(before);
    expect((await item('AUTH-1')).questions[0]!.start).toEqual({ title: work.title, done: ['The feed names a region.', 'The cache reads it.'], template: 'feed-writer' });
    expect((await refusal(ask(t.ctx, alone, 'AUTH-1', 'Again?', 'a2', { header: 'Again', why: 'It waits.', work, choices: [{ label: 'Yes', line: 'Do it.' }] }))).status).toBe(400);
    expect((await refusal(answerCard(t.ctx, alone, 'AUTH-1', { option: 'Start' }, 'q0'))).status).toBe(403);
    // The person's press files it with their changes, links the wait, and answers, even where no host can start it yet.
    const pressed = await answerCard(t.ctx, me.principal, 'AUTH-1', { option: 'Start', start: { title: 'Price feed names its region', done: ['The feed names a region.'] } }, 'q1');
    expect(pressed.line).toMatch(/^"Price feed names its region" \(AUTH-2\) is new work now, and this waits until it is done\. It did not start by itself: /);
    expect((await answerCard(t.ctx, me.principal, 'AUTH-1', { option: 'Start' }, 'q1')).status).toBe('repeat');
    expect(await count()).toBe(before + 1);
    const made = await item('AUTH-2');
    expect([made.title, made.owner]).toEqual(['Price feed names its region', { kind: 'user', id: me.principal.userId }]);
    expect((await readText(t.ctx, me.principal, ['AUTH-2'])).text).toContain('## Done when\n\n- The feed names a region.');
    const waiting = await item('AUTH-1');
    expect(waiting.links).toContainEqual({ rel: 'waits-on', target: made.id });
    expect(waiting.questions).toEqual([]);
    // Not now answers the card and files nothing.
    await ask(t.ctx, alone, 'AUTH-1', 'The cache needs a second feed.', 'a3', { header: 'The price feed needs a change', why: 'AUTH-1 waits on it.', work });
    await answerCard(t.ctx, me.principal, 'AUTH-1', { option: 'Not now' }, 'q2');
    expect([await count(), (await item('AUTH-1')).questions]).toEqual([before + 1, []]);
  });
});
