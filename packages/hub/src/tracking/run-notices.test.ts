/** What a started run tells its person where they are, and what it does not (ORC-0069 point 9). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { setChannels } from '../notify/notify.ts';
import { ON_PAGE_PATH } from '../web/app-paths.ts';
import { createWorker } from '../worker/loop.ts';
import { keepAct } from '../sprout/act-store.ts';
import type { EventBody } from '../sprout/contract.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { append as appendTurn, createConversation } from '../sprout/store.ts';
import { findItem } from './access.ts';
import { fromLabel } from './go.ts';
import { giveGo } from './go-give.ts';
import { itemTransaction } from './feed.ts';
import { append, HUB } from './store.ts';
import { noticeWrite } from './notify-items.ts';
import { answerQuestion, ask } from './questions.ts';
import { actorOf, hold, move, put, watch } from './write.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

interface Sent {
  readonly kind: string;
  readonly text: string;
  readonly to: readonly unknown[];
  readonly links: readonly { readonly url: string }[];
  readonly brief?: Record<string, unknown>;
  readonly actions?: readonly { readonly title: string; readonly path: string; readonly body: Record<string, unknown> }[];
}

/** Dispatch as the hub sees it: each event it takes, and one that cannot draw a question when a test says so. */
function dispatch() {
  const took: Sent[] = [];
  const at = { old: false };
  const fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).endsWith('/v1/events') || typeof init?.body !== 'string') return new Response('{}', { status: 404 });
    const event = JSON.parse(init.body) as Sent;
    if (at.old && event.actions) return new Response(JSON.stringify({ error: 'unknown field "actions"' }), { status: 400 });
    took.push(event);
    return new Response(JSON.stringify({ queued: 0, messages: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
  }, { preconnect: () => undefined });
  return { took, at, fetch };
}

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) values ('g0', $1, $2, 'user', $3, 'author')", [ada.principal.orgId, wsId, bob.principal.userId]);
  return { ada, bob, ws };
});

/** Ada's item with her go on it, a run of it, and both people hearing of runs by email. */
async function started() {
  const d = dispatch();
  const t = await base({ fetch: d.fetch, env: { DISPATCH_URL: 'https://dispatch.example.com', DISPATCH_TOKEN: 'tok' } });
  const { ada, bob, ws } = t.made;
  const p = ada.principal;
  for (const who of [ada, bob]) await setChannels(t.ctx, who.principal.userId, { question: 'email', ended: 'email', proof: 'email', waiting: 'email' });
  await put(t.ctx, p, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  const { item } = await findItem(t.ctx, p, 'ADA-1');
  await hold(t.ctx, p, 'ADA-1', 'me', 'h1');
  await itemTransaction(t.ctx.db, (tx) => giveGo(tx, p.orgId, item.id, { by: p.userId, from: fromLabel({ conversation: 'cnv_1' })!, words: 'Start' }, actorOf(p)));
  await move(t.ctx, p, 'ADA-1', { to: 'doing' }, 'm1');
  const laptop = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'builder', client: 'builder', host: 'laptop-1' });
  const agent: Principal = { ...p, agent: { id: laptop.id, label: 'builder on laptop-1' }, surface: 'mcp' };
  const run = await createConversation(t.ctx.db, p, 'harbor-large', SHARED_HOST, undefined, undefined, { id: item.id, works: 'start' });
  const told = async (who: { principal: Principal }) => t.ctx.db.query<{ kind: string; title: string }>('select kind, title from notifications where user_id = $1 order by created_at, id', [who.principal.userId]);
  /** Runs what the hub queued, and waits until Dispatch answered for every notice stored. */
  const settle = async () => {
    await createWorker(t.ctx).drain();
    while ((await t.ctx.db.query("select 1 from notifications where delivered = '[]' and kind in ('question','ended','proof','waiting')")).length) await Bun.sleep(1);
  };
  const says = (body: Record<string, unknown>) => t.json(ON_PAGE_PATH, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  const held = (body: EventBody) => appendTurn(t.ctx.db, run.id, [body, { kind: 'state', state: 'waiting' }]);
  return { t, d, ada, bob, ws, item, agent, run, told, settle, says, held };
}

const CARD = { header: 'Cache', why: 'The build waits on it.', words: false, asks: 'yours' as const, choices: [{ label: 'The new one', line: 'It is faster.', pick: true, because: 'The old one ends in May.' }, { label: 'The old one', line: 'It is known.' }] };
const MONTH = { kind: 'ask' as const, ask: 'ask_1', turn: 'trn_1', body: { kind: 'question' as const, questions: [{ question: 'Which month?', header: 'Month', options: [{ label: 'May', description: 'The last one.' }, { label: 'June', description: 'The next one.' }], multiSelect: false }] } };

describe("a run's notices", () => {
  test('its question reaches its person drawn in full, opens at its card, and is answered by the call its button makes', async () => {
    const { t, d, ada, ws, agent, settle } = await started();
    await ask(t.ctx, agent, 'ADA-1', 'Which cache, the old one or the new one?', 'q1', CARD);
    await settle();
    const [q] = (await findItem(t.ctx, ada.principal, 'ADA-1')).item.questions;
    expect(d.took).toHaveLength(1);
    const sent = d.took[0]!;
    expect(sent).toMatchObject({ kind: 'vantage.item.question', to: [{ person: 'ada@example.com' }], links: [{ url: expect.stringContaining(`/w/${ws.slug}/work/ADA-1#ask-${q!.id}`) }] });
    expect(JSON.stringify(sent.brief)).toContain('The new one: It is faster. (Recommended: The old one ends in May.)');
    expect(sent.actions!.map((a) => a.title)).toEqual(['The new one', 'The old one']);
    const press = sent.actions![0]!;
    expect((await t.json(press.path, { method: 'POST', headers: { ...ada.headers, 'idempotency-key': 'press_1' }, body: JSON.stringify(press.body) })).status).toBeLessThan(300);
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.questions).toEqual([]);
  });

  test('a Dispatch that cannot draw a question still takes its news', async () => {
    const { t, d, agent, settle } = await started();
    d.at.old = true;
    await ask(t.ctx, agent, 'ADA-1', 'Which cache?', 'q1', CARD);
    await settle();
    expect(d.took).toHaveLength(1);
    expect(d.took[0]!.brief).toBeUndefined();
    expect(d.took[0]!.links[0]!.url).toContain('#ask-');
  });

  test('a question the hub asks on its own reaches its people once', async () => {
    const { t, ada, item, told, settle } = await started();
    await itemTransaction(t.ctx.db, async (tx) => append(tx, { key: undefined, answer: '', named: () => [], orgId: ada.principal.orgId, itemId: item.id, before: (await findItem(t.ctx, ada.principal, 'ADA-1')).item, actor: HUB, data: { type: 'asked', id: 'qst_1', text: 'Both items change the cache. Which goes first?', to: [{ kind: 'user', id: ada.principal.userId }], by: null, header: 'Order', why: 'Both wait.', words: true, asks: 'yours' } }));
    await settle();
    await createWorker(t.ctx).drain();
    expect((await told(ada)).map((n) => n.kind)).toEqual(['question']);
  });

  test("what it asks or holds in its own conversation reaches its person, and only the question has buttons", async () => {
    const { t, d, ada, bob, run, told, settle, held } = await started();
    await held(MONTH);
    await settle();
    expect(d.took[0]).toMatchObject({ kind: 'vantage.item.question', links: [{ url: expect.stringContaining('#ask-ask_1') }] });
    expect(d.took[0]!.actions).toMatchObject([{ title: 'May', path: `/api/sprout/conversations/${run.id}/send`, body: { type: 'answer', ask: 'ask_1', answer: { answers: { 'Which month?': 'May' } } } }, { title: 'June' }]);
    const body = { title: 'Send an email', to: ['The leads'], lines: ['The deck is ready.'] };
    const act = await keepAct(t.ctx.db, { conversationId: run.id, orgId: ada.principal.orgId, userId: ada.principal.userId }, { via: 'hub', tool: 'mail', args: {}, body });
    if (act === 'full') throw new Error('no place for the act');
    await held({ kind: 'act.held', act: act.id, turn: 'trn_1', tool: 'mail', body });
    await settle();
    expect(d.took).toHaveLength(2);
    expect(d.took[1]).toMatchObject({ text: 'Send an email, to The leads', links: [{ url: expect.stringContaining(`#ask-${act.id}`) }] });
    expect(d.took[1]!.actions).toBeUndefined();
    expect((await told(ada)).map((n) => n.title)).toEqual(['The agent on ADA-1 asks you: Cache the prices', 'The agent on ADA-1 waits for your Send: Cache the prices']);
    expect(await told(bob)).toEqual([]);
  });

  test('one answered before it is told says nothing', async () => {
    const { t, ada, run, told, settle, held } = await started();
    await held(MONTH);
    await appendTurn(t.ctx.db, run.id, [{ kind: 'ask.answered', ask: 'ask_1', answer: { answers: { 'Which month?': 'May' } } }, { kind: 'state', state: 'working' }]);
    await settle();
    expect(await told(ada)).toEqual([]);
  });

  test('its end is told once to whoever started it, whoever moved it there, and to a watcher as the news it was', async () => {
    const { t, d, ada, bob, item, agent, told, settle } = await started();
    await watch(t.ctx, ada.principal, 'ADA-1', true, 'w1');
    await watch(t.ctx, bob.principal, 'ADA-1', true, 'w2');
    await move(t.ctx, agent, 'ADA-1', { to: 'done', note: 'The prices load from the cache.' }, 'm2');
    await settle();
    expect(d.took).toMatchObject([{ kind: 'vantage.item.ended', to: [{ person: 'ada@example.com' }], text: 'The work you started ended in Done. The prices load from the cache.' }]);
    // The hub closes it on its proof.
    const after = (await findItem(t.ctx, ada.principal, 'ADA-1')).item;
    await Promise.all(await noticeWrite(t.ctx, HUB, [{ before: { ...item, go: after.go, class: 'in-progress', state: 'doing' }, after, data: { type: 'moved', from: 'doing', to: 'done', class: 'done' } }]));
    expect((await told(ada)).map((n) => n.title)).toEqual(['ADA-1 is done: Cache the prices', 'ADA-1 is done: Cache the prices']);
    expect((await told(bob)).map((n) => n.kind)).toEqual(['proof']);
  });

  test('a person who has the item in front of them is told nothing, and is told again once they look away', async () => {
    const { t, d, ada, bob, run, told, settle, says, held, agent } = await started();
    await watch(t.ctx, bob.principal, 'ADA-1', true, 'w1');
    expect((await says({ item: 'ADA-1', on: true })).status).toBe(204);
    await ask(t.ctx, agent, 'ADA-1', 'Which cache?', 'q1', CARD);
    await settle();
    expect(await told(ada)).toEqual([]);
    expect((await told(bob)).map((n) => n.kind)).toEqual(['question']);
    await answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'The new one' }, 'a1');
    // The run's own conversation is the same place.
    await says({ item: 'ADA-1', on: false });
    await says({ conversation: run.id, on: true });
    await held(MONTH);
    await settle();
    expect(await told(ada)).toEqual([]);
    // A browser that died never said so: its last word grows old.
    await t.ctx.db.query("update item_viewers set seen_at = now() - interval '5 minutes'");
    await held({ ...MONTH, ask: 'ask_2' });
    await appendTurn(t.ctx.db, run.id, [{ kind: 'ask.answered', ask: 'ask_1', answer: { answers: { 'Which month?': 'May' } } }]);
    await settle();
    expect((await told(ada)).map((n) => n.kind)).toEqual(['question']);
    expect(d.took.at(-1)!.links[0]!.url).toContain('#ask-ask_2');
  });
});
