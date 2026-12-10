/** A question on an item takes the chat's question shape (VAN-3142, VAN-3147): a header, why now, the question, choices with a label and a line, a pick with its reason, or words on purpose; the asking side rewords it in place; the answer keeps what was picked or said, and the asking run hears both. */
import { describe, expect, test } from 'bun:test';
import { questionLine } from './question-shape.ts';
import { testApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import type { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { put } from './write.ts';
import { answerQuestion, ask, cardOf, namesChoices } from './questions.ts';
import { eventWhat } from './event-text.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const DAY = { label: 'A day', line: 'Prices stay fresh; twice the calls.', pick: true, because: 'Prices change daily during a sale.' };
const WHY = 'The deploy waits on it.';
const WEEK = { label: 'A week', line: 'The fewest calls; a price can be six days old.' };

async function seeded() {
  const t = await testApp({ env: { BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) } });
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  const laptop = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...ada.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  const broker = () => t.ctx.db.query<{ type: string; data: Record<string, unknown> }>("select type, data from event_outbox where type in ('vantage.item.asked', 'vantage.item.answered') order by created_at, id");
  return { t, ada, agent, item, broker };
}

describe('the ask', () => {
  test('takes a header, why now, the question, and choices each with a label and a line, one marked the pick with its reason', async () => {
    const { t, agent, item } = await seeded();
    expect((await ask(t.ctx, agent, 'ADA-1', '**How long should a price live?**', 'a1', { header: 'Cache life', why: WHY, choices: [DAY, WEEK] })).line).toContain('ADA-1 asks a person: A day, A week');
    const q = (await item()).questions[0]!;
    expect(cardOf(q)).toEqual({ id: q.id, header: 'Cache life', why: WHY, text: '**How long should a price live?**', choices: [DAY, WEEK], multi: false });
  });

  test('refuses a question with no header, no why, neither choices nor words, no pick, or a pick with no reason (VAN-3147)', async () => {
    const { t, agent } = await seeded();
    const said = async (shape: Parameters<typeof ask>[5], key: string) => (await refusal(ask(t.ctx, agent, 'ADA-1', 'How long should a price live?', key, shape))).message;
    expect(await said({ why: WHY, choices: [DAY, WEEK] }, 'b1')).toContain('a question has a header');
    expect(await said({ header: 'Cache life', choices: [DAY, WEEK] }, 'b2')).toContain('says why it is asked now');
    expect(await said({ header: 'Cache life', why: WHY }, 'b3')).toContain('or says words: true');
    expect(await said({ header: 'Cache life', why: WHY, choices: [{ ...DAY, pick: false, because: undefined }, WEEK] }, 'b4')).toContain('marks the choice you would pick');
    expect(await said({ header: 'Cache life', why: WHY, choices: [{ ...DAY, because: undefined }, WEEK] }, 'b5')).toContain('says why you pick it');
    expect(await said({ header: 'Cache life', why: WHY, choices: [DAY, { ...WEEK, because: 'Fewer calls.' }] }, 'b6')).toContain('because goes on your pick only');
    expect(await said({ header: 'Cache life', why: WHY, choices: [DAY, WEEK], words: true }, 'b7')).toContain('words: true goes with no choices');
  });

  test('refuses a choice with no line, a list in its words with no choices, and a second pick on a one-answer question, each naming the shape', async () => {
    const { t, agent } = await seeded();
    const shape = 'choices: [{label, line, pick?, because?}]';
    expect((await refusal(ask(t.ctx, agent, 'ADA-1', 'How long?', 'a1', { choices: [DAY, { pick: true, because: 'It is the safer path.', label: 'A week', line: '' }], header: 'A question', why: 'The work waits on it.' }))).message).toContain('every choice needs a line');
    const listed = await refusal(ask(t.ctx, agent, 'ADA-1', '**How long should a price live?**\n\n- A day\n- A week', 'a2', { header: 'A question', why: 'The work waits on it.', words: true }));
    expect(listed.message).toContain('lists choices in its words but sends none');
    expect(listed.message).toContain(shape);
    expect((await refusal(ask(t.ctx, agent, 'ADA-1', 'How long?', 'a3', { choices: [DAY, { ...WEEK, pick: true, because: 'It is the safer path.' }], header: 'A question', why: 'The work waits on it.' }))).message).toContain('marks one pick');
    expect((await refusal(ask(t.ctx, agent, 'ADA-1', 'How long?', 'a4', { choices: [DAY], header: 'A question', why: 'The work waits on it.' }))).message).toContain('2 to 8 choices');
    expect((await refusal(ask(t.ctx, agent, 'ADA-1', 'How long?', 'a5', { header: 'A header far longer than forty characters', why: 'The work waits on it.', words: true }))).message).toContain('header');
    // The HTTP verb refuses the old bare labels with the shape.
    const ada = await t.bearer('ada');
    const old = await t.json('/api/v1/items/ADA-1/move', { method: 'POST', headers: { ...ada.headers, 'idempotency-key': crypto.randomUUID() }, body: JSON.stringify({ ask: 'Which?', options: ['Blue', 'Green'], header: 'A question', why: 'The work waits on it.', words: true }) });
    expect(old.status).toBe(400);
    expect(JSON.stringify(old.body)).toContain('send choices, not options');
  });

  test('a line that tells of the ask reads plain, with its choices', () => {
    expect(eventWhat({ type: 'asked', id: 'q1', text: '**How long should a price live?**\n\nMore.', header: 'Cache life', choices: [DAY, WEEK], to: [], by: null })).toBe('asked: How long should a price live? (A day / A week)');
  });

  test('a question with no choices asks in words; words that only mention a list item ask too', async () => {
    const { t, agent, item } = await seeded();
    expect(namesChoices('Which region?\n\n- East is closer.')).toBe(false);
    expect(namesChoices('Pick one:\n1. East\n2. West')).toBe(true);
    expect((await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', { header: 'A question', why: 'The work waits on it.', words: true })).status).toBe('done');
    expect(cardOf((await item()).questions[0]!)).toMatchObject({ header: 'A question', why: 'The work waits on it.', choices: [], multi: false });
  });
});

describe('a reword (VAN-3147)', () => {
  test('the side that asked puts its open question in new words and shape; whom it asks, who asked, and the waiting run stay', async () => {
    const { t, ada, agent, item } = await seeded();
    await ask(t.ctx, agent, 'ADA-1', 'Cache?', 'a1', { header: 'A question', why: WHY, words: true });
    const before = (await item()).questions[0]!;
    const waiter = (await item()).waiter;
    expect((await ask(t.ctx, agent, 'ADA-1', '**How long should a price live?**', 'r1', { header: 'Cache life', why: WHY, choices: [DAY, WEEK], reword: true })).line).toBe('ADA-1 reworded its question; it still asks the same people and waits on their answer');
    const after = await item();
    expect(after.questions).toHaveLength(1);
    const { words: _words, ...kept } = before;
    expect(after.questions[0]).toEqual({ ...kept, text: '**How long should a price live?**', header: 'Cache life', why: WHY, choices: [DAY, WEEK] });
    expect(after.waiter).toEqual(waiter);
    expect(eventWhat({ type: 'reworded', asked: before.id, text: '**How long should a price live?**', header: 'Cache life' })).toBe('reworded its question: How long should a price live?');
    // A reword is checked like an ask, and names an open question.
    expect((await refusal(ask(t.ctx, agent, 'ADA-1', 'Cache?', 'r2', { header: 'Cache life', why: WHY, reword: before.id }))).message).toContain('or says words: true');
    expect((await refusal(ask(t.ctx, agent, 'ADA-1', 'Cache?', 'r3', { header: 'Cache life', why: WHY, words: true, reword: 'nope' }))).status).toBe(409);
    // The reworded card is what the person answers.
    await answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'A day' }, 'q1');
    expect((await item()).questions).toHaveLength(0);
  });
});

describe('the answer', () => {
  test('keeps the choice picked or the words, and the event to the asking run carries both', async () => {
    const { t, ada, agent, broker } = await seeded();
    await ask(t.ctx, agent, 'ADA-1', 'How long should a price live?', 'a1', { header: 'Cache life', choices: [DAY, WEEK], why: 'The work waits on it.' });
    expect((await refusal(answerQuestion(t.ctx, ada.principal, 'ADA-1', { options: ['A day', 'A week'] }, 'q0'))).message).toContain('takes one choice');
    expect((await answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'A week', text: 'Prices barely move.' }, 'q1')).line).toContain('answered: A week');
    await ask(t.ctx, agent, 'ADA-1', 'Which regions hold a copy?', 'a2', { choices: [{ pick: true, because: 'It is the safer path.', label: 'East', line: 'Close to the shop.' }, { label: 'West', line: 'Cheaper.' }, { label: 'North', line: 'Spare.' }], multi: true, header: 'A question', why: 'The work waits on it.' });
    expect((await refusal(answerQuestion(t.ctx, ada.principal, 'ADA-1', { options: ['East', 'South'] }, 'q2'))).message).toContain('offers East, West, North');
    await answerQuestion(t.ctx, ada.principal, 'ADA-1', { options: ['East', 'North'] }, 'q3');
    await ask(t.ctx, agent, 'ADA-1', 'Anything else?', 'a3', { header: 'A question', why: 'The work waits on it.', words: true });
    await answerQuestion(t.ctx, ada.principal, 'ADA-1', { text: 'Warm it on deploy.' }, 'q4');
    const said = (await broker()).map((e) => [e.type, e.data]);
    expect(said[0]).toEqual(['vantage.item.asked', expect.objectContaining({ header: 'Cache life', choices: [DAY, WEEK], run: 'run-1' })]);
    expect(said[1]![1]).toMatchObject({ answer: 'A week', text: 'Prices barely move.' });
    expect(said[2]![1]).toMatchObject({ multi: true });
    expect(said[3]![1]).toMatchObject({ picks: ['East', 'North'] });
    expect(said[5]![1]).toMatchObject({ text: 'Warm it on deploy.' });
    expect(said[5]![1]).not.toHaveProperty('answer');
  });
});

describe('a question in one line', () => {
  test('says what it asks, its choices, and the pick with its reason', () => {
    expect(questionLine({ text: '**Which region holds the cache?**\n\nEast is closer.', choices: [{ label: 'East', line: 'Closer.' }, { label: 'West', line: 'Cheaper.', pick: true, because: 'Prices read once a day.' }] })).toBe("Which region holds the cache? (East / West); the asker's pick: West, because: Prices read once a day.");
    // A fact only the person holds has no choices, and an old question has bare labels.
    expect(questionLine({ text: 'What is the vendor called?', words: true })).toBe('What is the vendor called?');
    expect(questionLine({ text: 'Ship it?', options: ['Yes', 'No'] })).toBe('Ship it? (Yes / No)');
  });
});
