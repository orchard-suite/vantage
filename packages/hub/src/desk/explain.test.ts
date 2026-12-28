/** Explain is one press, in place (VAN-0014 points 6 and 7): it writes on the card, moves nothing, and leaves the question open; the agent working the item writes it, else Sprout. */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { ask, withdrawQuestion } from '../tracking/questions.ts';
import { fileStep } from '../tracking/step-ask.ts';
import { claim } from '../tracking/work.ts';
import { put } from '../tracking/write.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import { explainPass } from './explain.ts';
import { COLD_READER } from './cold-reader.ts';
import { questionOf } from './stage.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const SPROUT_ENV = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token', AI_MODEL: 'claude-test' };
const PLAIN = { what: 'The shop keeps a copy of each price so pages load fast.', do: 'Pick how long to keep it. A day keeps prices fresh. A week does less work.', left: 'An agent then builds it.' };
const SAID = 'What this is: The shop keeps a copy of each price so pages load fast.\nWhat you do: Pick how long to keep it. A day keeps prices fresh. A week does less work.\nWhat is left: An agent then builds it.';
const step = (n: number, what: string) => ({ step: n, needed: true, what, do: 'Go to the build host and add it.', left: 'Nothing.' });
const row = (what: string) => `What this is: ${what}\nWhat you do: Go to the build host and add it.\nWhat is left: Nothing.`;
const CHOICES = [
  { label: 'A day', line: 'Prices stay fresh; twice the calls.', pick: true, because: 'Prices change daily during a sale.' },
  { label: 'A week', line: 'The fewest calls; a price can be six days old.' },
];

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

async function world() {
  // Sprout's one call, as the copy that runs Sprout would make it.
  const calls: Parameters<ReadAsk>[0][] = [];
  const said: { text: string; first?: string } = { text: JSON.stringify(PLAIN) };
  const sprout: ReadAsk = async (req) => {
    calls.push(req);
    if (!said.text) throw new Error('the model is away');
    const text = said.first ?? said.text;
    delete said.first;
    return { text, model: req.model, usage: { input: 900, output: 60, cacheRead: 0, cacheWrite: 0 } };
  };
  const t = await testApp({ env: SPROUT_ENV });
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', body: '## Done when\n- The build host builds.', owner: 'me' }, 'p1');
  const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  const card = async () => (await questionOf(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'))).card;
  const press = (id: string, key: string) => t.json('/api/v1/cards/ADA-1/explain', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': key }, body: JSON.stringify({ card: id }) });
  const events = (type: string) => t.ctx.db.query<{ data: Record<string, unknown>; agent_id: string | null }>('select data, agent_id from item_events where type = $1 order by position', [type]);
  const shown = async (id: string) => (await t.json(`/api/v1/cards/ADA-1/explain?card=${encodeURIComponent(id)}`, { headers: ada.headers })).body;
  const write = () => explainPass(t.ctx, { ask: sprout, model: 'claude-test' });
  return { t, ada, agent, item, card, press, events, calls, said, shown, write };
}

describe('Explain on a card', () => {
  test('with no agent working the item, Sprout writes it on the card, and the question stays open', async () => {
    const { t, ada, agent, item, card, press, events, calls, said, shown, write } = await world();
    await ask(t.ctx, agent, 'ADA-1', '**How long should a price live?**', 'a1', { header: 'Cache life', why: 'The deploy waits on it.', asks: 'choice', choices: CHOICES });
    const before = await card();
    // The card names its three ways out: the answer, Explain, and the item a conversation takes.
    expect(before.ways).toEqual({ explain: '/api/v1/cards/ADA-1/explain', back: '/api/v1/cards/ADA-1/back', item: 'ADA-1' });
    expect(before.explained).toBeUndefined();
    expect(await shown(before.id!)).toEqual({});
    const was = await item();

    // The press answers at once that Sprout is writing; a copy that runs Sprout writes it.
    const r = await press(before.id!, 'e1');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ writing: 'sprout' });
    expect((await card()).explained).toEqual({ writing: 'sprout' });
    expect(calls).toEqual([]);
    // Its first try is long and full of inside words: the hub sends it back with what is wrong, and no person sees it.
    said.first = JSON.stringify({ ...PLAIN, what: 'ADA-1 asks the steward which TTL the price cache must carry before the agent that holds the claim can finish the deploy of it.' });
    expect(await write()).toBe(1);
    expect(calls[1]!.prompt).toContain('"ADA-1" is a key');
    expect(calls[1]!.prompt).toContain('"TTL" is a short form');
    expect(calls[1]!.prompt).toContain('"steward" is an inside word');
    expect(await shown(before.id!)).toEqual({ text: SAID, by: 'sprout' });
    expect((await card()).explained).toEqual({ text: SAID, by: 'sprout' });
    // A press is written once.
    expect(await write()).toBe(0);
    // It moved nothing and answered nothing: the same state, the same open question.
    const now = await item();
    expect(now.state).toBe(was.state);
    expect(now.questions.map((q) => q.id)).toEqual(was.questions.map((q) => q.id));
    expect(await events('answered')).toEqual([]);

    // The call reads the cold reader's instructions, and every line the reader sees on the card.
    expect(calls).toHaveLength(2);
    expect(calls[0]!.model).toBe('claude-test');
    expect(calls[0]!.system).toStartWith(COLD_READER);
    const facts = calls[0]!.prompt;
    expect(facts).toContain('Item: ADA-1 (Cache the prices), in Open.');
    expect(facts).toContain('What led here: You last acted on ADA-1 today: you filed it.');
    expect(facts).toContain('- A day (marked Recommended): Prices stay fresh; twice the calls. If picked: ');
    expect(facts).toContain('With no answer: ');
    // What is left comes from the item itself.
    expect(facts).toContain('- not done yet: The build host builds.');
    // The call is metered to the person as an ask.
    expect(await t.ctx.db.query('select ask from ai_asks where user_id = $1', [ada.principal.userId])).toEqual([{ ask: 'explain' }, { ask: 'explain' }]);
    // The press is kept against whoever wrote the card, and counts as a miss of theirs.
    expect(await t.ctx.db.query('select miss, writer_kind, writer_name, card from card_misses')).toEqual([{ miss: 'explain', writer_kind: 'agent', writer_name: 'claude-code on laptop-1', card: before.id }]);
    expect((await events('explain-asked')).map((e) => e.data)).toEqual([{ type: 'explain-asked', asked: before.id, writer: { kind: 'agent', name: 'claude-code on laptop-1' }, to: 'sprout' }]);

    // A call that fails ends the press, and the card offers Explain again.
    said.text = '';
    expect((await press(before.id!, 'e2')).body).toEqual({ writing: 'sprout' });
    expect(await write()).toBe(0);
    expect(await shown(before.id!)).toEqual({ failed: true });
  });

  test('the agent working the item writes it: the hub tells its run, and its words show on the card', async () => {
    const { t, agent, item, card, press, events } = await world();
    await claim(t.ctx, agent, 'ADA-1', undefined, 'c1');
    await ask(t.ctx, agent, 'ADA-1', '**How long should a price live?**', 'a1', { header: 'Cache life', why: 'The deploy waits on it.', asks: 'choice', choices: CHOICES });
    const id = (await card()).id!;

    const r = await press(id, 'e1');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ writing: 'agent' });
    expect((await card()).explained).toEqual({ writing: 'agent' });
    expect(await t.ctx.db.query('select id from card_explains')).toEqual([]);
    // Its run hears it as a note addressed to it, with the call that explains.
    const told = (await events('noted')).map((e) => e.data).find((d) => d['to'] === 'run-1');
    expect(String(told?.['text'])).toContain('pressed Explain on the card "Cache life" of ADA-1');
    expect(String(told?.['text'])).toContain('"explain": true');
    expect((await events('explain-asked'))[0]!.data).toMatchObject({ asked: id, to: 'run-1', writer: { kind: 'agent' } });

    // The agent explains with the ask verb; the question it asked stays open and still waits.
    const line = (await ask(t.ctx, agent, 'ADA-1', SAID, 'x1', { explain: true })).line;
    expect(line).toContain('the question stays open');
    expect((await card()).explained).toEqual({ text: SAID, by: 'agent' });
    expect((await item()).questions.map((q) => q.id)).toEqual([id]);
    // The question in new words is a new card to read: the explanation of the old words is gone from it, and Explain is offered again.
    await ask(t.ctx, agent, 'ADA-1', '**How long may a price be old?**', 'r1', { header: 'Cache life', why: 'The deploy waits on it.', asks: 'choice', choices: CHOICES, reword: true });
    expect((await card()).id).toBe(id);
    expect((await card()).explained).toBeUndefined();
    // One that is not in the three parts, or not plain, is refused with what is wrong.
    expect(ask(t.ctx, agent, 'ADA-1', 'I need to know how long a price may be kept.', 'x3', { explain: true })).rejects.toThrow('What is left');
    expect(ask(t.ctx, agent, 'ADA-1', SAID.replace('An agent', 'The mover'), 'x4', { explain: true })).rejects.toThrow('"mover" is an inside word');
    expect(ask(t.ctx, agent, 'ADA-1', 'x'.repeat(1_201), 'x2', { explain: true })).rejects.toThrow('at most 1200 characters');
  });

  test('on a card of steps whoever asked says why each is still needed or takes it back, and Sprout never takes back a step another side asked', async () => {
    const { t, ada, agent, item, card, press, events, calls, said, shown, write } = await world();
    const bob = await t.bearer('bob');
    const unseen = 'Only the cache host shows it.';
    await fileStep(t.ctx, agent, 'ADA-1', { steps: [{ title: 'Add the cache key', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen, verify: 'Try what the step was for, and see it work.' }, { title: 'Open the cache port', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen, verify: 'Try what the step was for, and see it work.' }] }, 's1');
    await fileStep(t.ctx, agent, 'ADA-1', { to: 'bob@example.com', steps: [{ title: 'Sign the cache order', needs: 'body', because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', blocks: 1, unseen, verify: 'Try what the step was for, and see it work.' }] }, 's2');
    const titles = async () => (await item()).questions.map((q) => q.text);

    // Nobody who asked is there, so Sprout reads them. It says why one is needed. Of the other it may only say it looks unneeded: the step stays open.
    const id = (await card()).id!;
    expect((await press(id, 'e1')).body).toMatchObject({ writing: 'sprout', steps: { done: false } });
    said.text = JSON.stringify([step(1, 'The cache cannot start without its key.'), { step: 2, needed: false, why: 'The port was opened when the host was set up.' }]);
    expect(await write()).toBe(1);
    // It is told what the step is for and why only the reader can do it, so it can say more than the card does.
    expect(calls[0]!.prompt).toContain('The build host builds.');
    expect(calls[0]!.prompt).toContain('Why only the reader can do it: Only a person at the build host can do it.');
    expect(await titles()).toEqual(['**Add the cache key**\n\nAt the build host, by hand.', '**Open the cache port**\n\nAt the build host, by hand.', '**Sign the cache order**\n\nAt the build host, by hand.']);
    const after = await card();
    expect(after.steps?.map((s) => s.said)).toEqual([{ text: row('The cache cannot start without its key.'), by: 'sprout' }, { text: 'The port was opened when the host was set up.', by: 'sprout', doubt: true }]);
    expect(after.explained?.steps).toMatchObject({ head: 'Explained by Sprout', done: true });
    expect(await events('withdrawn')).toEqual([]);

    // Bob did not ask his step: Sprout may only say it looks unneeded, and tell the side that asked. The step stays open.
    const bobs = (await questionOf(t.ctx, bob.principal, await findItem(t.ctx, bob.principal, 'ADA-1'))).card;
    expect((await t.json('/api/v1/cards/ADA-1/explain', { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'b1' }, body: JSON.stringify({ card: bobs.id }) })).status).toBe(200);
    said.text = '[{"step": 1, "needed": false, "why": "The order was signed last week."}]';
    expect(await write()).toBe(1);
    expect(await events('withdrawn')).toEqual([]);
    expect((await questionOf(t.ctx, bob.principal, await findItem(t.ctx, bob.principal, 'ADA-1'))).card.steps?.map((s) => s.said)).toEqual([{ text: 'The order was signed last week.', by: 'sprout', doubt: true }]);
    expect((await events('noted')).map((e) => String(e.data['text'])).filter((x) => x.includes('It may not be: The order was signed last week.')).length).toBe(1);

    // With the run that asked at work, it is told to answer for each step by its title, and its why shows on the row.
    await claim(t.ctx, agent, 'ADA-1', undefined, 'c1');
    expect((await press((await card()).id!, 'e2')).body).toMatchObject({ writing: 'agent', steps: { done: false } });
    const told = (await events('noted')).map((e) => e.data).find((d) => d['to'] === 'run-1' && String(d['text']).includes('pressed Explain'));
    expect(String(told?.['text'])).toContain('"explain": "<the step\'s title>"');
    expect(String(told?.['text'])).toContain('"Add the cache key"');
    // A new press starts clean: what was said before is gone until it is said again.
    expect((await card()).steps?.map((s) => s.said)).toEqual([undefined, undefined]);
    await ask(t.ctx, agent, 'ADA-1', row('The cache still has no key.'), 'x1', { explain: 'Add the cache key' });
    await withdrawQuestion(t.ctx, agent, 'ADA-1', { question: 'Open the cache port', note: 'The port was opened when the host was set up.' }, 'w1');
    expect((await card()).steps?.map((s) => s.said)).toEqual([{ text: row('The cache still has no key.'), by: 'agent' }]);
    expect(await shown((await card()).id!)).toMatchObject({ steps: { head: 'Explained by the agent that asked', done: true, back: { summary: 'The agent that asked took one step back', items: ['Open the cache port. The port was opened when the host was set up.'] } } });
    void ada;
  });

  test('only a person presses Explain, and only on a card the item shows', async () => {
    const { t, ada, agent, card, press } = await world();
    await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', { header: 'Region', why: 'The deploy waits on it.', words: true, asks: 'yours' });
    expect((await press('no-such-card', 'e0')).status).toBe(409);
    const { explain } = await import('./explain.ts');
    expect(explain(t.ctx, agent, 'ADA-1', (await card()).id!)).rejects.toThrow("a person's press");
    void ada;
  });
});
