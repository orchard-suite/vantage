/**
 * A fact only the person holds is asked as a question with fields
 * (ORC-2007 point 3): one card takes the values and the yes together, and
 * the agent reads them back whole to write where they belong. A one-off
 * act with no action behind it is a yes or no question, asks yes.
 */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { HttpError } from '../http.ts';
import type { EventData } from './state.ts';
import { findItem } from './access.ts';
import { put } from './write.ts';
import { answerQuestion, ask } from './questions.ts';
import { eventWhat } from './event-text.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { PageModel } from '../web/app-page.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const FIELDS = [
  { name: 'owners', label: 'Owners', kind: 'lines' as const, hint: 'One email a line.' },
  { name: 'contact', label: 'Contact email', kind: 'email' as const },
  { name: 'note', label: 'Note', optional: true },
];
const SHAPE = { header: 'Who owns the group?', why: 'The group is made with its owners.', asks: 'yours' as const, fields: FIELDS, send: 'Make the group' };

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const hub = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  return { ada, session: { ...ada.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, run: 'run-aaaa1111' } };
});

async function seeded() {
  const t = await hub();
  const { ada, session } = t.made;
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Make the support group', owner: 'me' }, 'p1');
  const item = async () => (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
  return { t, ada, session, item };
}

describe('a question with fields', () => {
  test('asks for values with one send button; fields go alone, with asks yours, each named once', async () => {
    const { t, session, item } = await seeded();
    const sent = (shape: Record<string, unknown>) => refusal(ask(t.ctx, session, 'ADA-1', 'Who owns the support group?', crypto.randomUUID(), { ...SHAPE, ...shape } as Parameters<typeof ask>[5]));
    expect((await sent({ words: true })).message).toContain('fields go alone');
    expect((await sent({ asks: 'choice' })).message).toContain('asks yours');
    expect((await sent({ fields: [FIELDS[0], FIELDS[0]] })).message).toBe('each field has a name of its own');
    expect((await sent({ fields: [{ name: 'Owners', label: 'Owners' }] })).message).toContain('the fields are refused');
    expect((await refusal(ask(t.ctx, session, 'ADA-1', 'Turn it on?', 'x1', { header: 'Turn it on?', why: 'It waits on it.', asks: 'yours', words: true, send: 'Go' }))).message).toContain('send goes with fields');
    await ask(t.ctx, session, 'ADA-1', 'Who owns the support group?', 'a1', SHAPE);
    const q = (await item()).questions[0]!;
    expect([q.fields, q.choices?.map((c) => c.label)]).toEqual([FIELDS, ['Make the group']]);
    // The Inbox draws the same one card: the boxes and the one send button.
    const browser = { 'x-forwarded-user': 'ada', 'x-forwarded-email': 'ada@example.com', origin: 'http://hub.test', [PAGE_HEADER]: '1' };
    const m = (await (await t.app.request(`/inbox?open=${encodeURIComponent('item:ADA-1')}`, { headers: browser })).json()) as PageModel;
    if (m.view.kind !== 'desk' || !('stage' in m.view.stage) || m.view.stage.stage.form !== 'question') throw new Error('the Inbox drew no question');
    expect([m.view.stage.stage.card.fields, m.view.stage.stage.card.choices.map((c) => c.label)]).toEqual([FIELDS, ['Make the group']]);
  });

  test('an answer sends the values and the yes together; a value missing or of the wrong kind is refused, and the values read back whole', async () => {
    const { t, ada, session, item } = await seeded();
    await ask(t.ctx, session, 'ADA-1', 'Who owns the support group?', 'a1', SHAPE);
    const answer = (values: Record<string, string>) => answerQuestion(t.ctx, ada.principal, 'ADA-1', { values }, crypto.randomUUID());
    expect((await refusal(answer({ owners: 'one@example.com' }))).message).toBe("ADA-1's question needs its values: Contact email is needed. Or answer in words why you cannot give them");
    expect((await refusal(answer({ owners: 'one@example.com', contact: 'not an email', extra: 'x' }))).message).toBe("ADA-1's question needs its values: the question asks no extra; Contact email is an email address. Or answer in words why you cannot give them");
    await answer({ owners: 'one@example.com\ntwo@example.com', contact: ' help@example.com ' });
    expect((await item()).questions).toEqual([]);
    const [row] = await t.ctx.db.query<{ data: EventData }>("select data from item_events where type = 'answered' order by position desc limit 1");
    expect(row!.data).toMatchObject({ answer: 'Make the group', values: { owners: 'one@example.com\ntwo@example.com', contact: 'help@example.com' } });
    expect(eventWhat(row!.data)).toBe('answered: Make the group. Values: owners: one@example.com; two@example.com. contact: help@example.com.');
  });

  test('values sent to a question that asks for none are refused', async () => {
    const { t, ada, session } = await seeded();
    await ask(t.ctx, session, 'ADA-1', 'Which region holds the cache?', 'a1', { header: 'Which region?', why: 'The cache waits on it.', asks: 'yours', words: true });
    expect((await refusal(answerQuestion(t.ctx, ada.principal, 'ADA-1', { values: { region: 'east' } }, 'r1'))).message).toBe("ADA-1's question asks for no values; answer it with a choice or in words");
  });
});

describe('a yes', () => {
  test('a yes has one choice, the act, and says what goes on without it; a choice that only says nothing happens is refused', async () => {
    const { t, session, item } = await seeded();
    expect((await refusal(ask(t.ctx, session, 'ADA-1', 'Turn the flag on?', 'y0', { header: 'Turn the flag on?', why: 'The release waits on it.', asks: 'yes', words: true }))).message).toContain('a yes sends the act as its choice');
    const yes = { header: 'Turn the flag on?', why: 'The release waits on it.', asks: 'yes' as const, stuck: 'The new checkout stays hidden.' };
    const on = { label: 'Turn it on', line: 'I turn it on now.', pick: true, because: 'The tests pass.' };
    expect((await refusal(ask(t.ctx, session, 'ADA-1', 'Turn the checkout flag on in production?', 'y1', { ...yes, choices: [on, { label: 'Leave it off', line: 'It stays off.' }] }))).message).toContain('"Leave it off" only says that nothing happens');
    expect((await refusal(ask(t.ctx, session, 'ADA-1', 'Turn the checkout flag on in production?', 'y3', { ...yes, choices: [on, { label: 'Keep it paused', line: 'Nothing runs.' }] }))).message).toContain('"Keep it paused" only says that nothing happens');
    await ask(t.ctx, session, 'ADA-1', 'Turn the checkout flag on in production?', 'y2', { ...yes, choices: [on] });
    expect((await item()).questions.map((q) => [q.asks, q.choices?.map((c) => c.label), q.silent])).toEqual([['yes', ['Turn it on'], 'The new checkout stays hidden.']]);
  });
});
