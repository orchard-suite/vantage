/** Work a chat hands to an agent of its own (ORC-0069): nothing is written before the person's Start, what they set on the card holds, and a run at a limit goes on by itself. */
import { afterEach, describe, expect, test } from 'bun:test';
import type { Ability } from '@vantage/host';
import { personPrincipal } from '../models/desk.ts';
import { openToAll } from '../templates/fixture.ts';
import { findItem } from '../tracking/access.ts';
import { goPass } from '../tracking/go-check.ts';
import { STOPPED_HEAD, TRY_AGAIN } from '../tracking/hub-questions.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { answerQuestion } from '../tracking/questions.ts';
import { SPROUT_API, type ConversationEvent, type ConversationSummary } from './contract.ts';
import { ANA, BEN, CODER, HELD, hostBench } from './hosted-bench.ts';
import type { ChatBuilder } from './mark-shape.ts';
import { hostedRun } from './hosted-run.ts';
import { raiseOffer, type OfferInput } from './offer.ts';
import type { OfferFacts, OfferPress } from './offer-shape.ts';
import { workDoor } from './offer-tools.ts';
import { keepAct } from './act-store.ts';
import { runsTold } from './runs-told.ts';
import { append, SPROUT_PERSON_PREFIX } from './store.ts';
import { channelName } from '../db/db.ts';
import { snooze, unsnooze } from '../desk/snooze.ts';
import { tellFeed } from '../tracking/feed-teller.ts';
import { gapsIn } from './gaps.ts';
import { lastDays } from '../web/sprout-console/facts.ts';
import { timeZone } from '../day.ts';
import { tick } from '../tracking/tick.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { ItemModel } from '../web/item-model.ts';
import { until } from './testing.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

/** A template the hub's runtime told it of, which makes the deck here. */
const DECK = HELD;
const CAN: readonly Ability[] = ['files', 'limits', 'rewind', 'fork', 'grow', 'secrets', 'model', 'effort', 'persona', 'hold'];
const ASK: OfferInput = { title: 'A deck of last month', done: ['It has five slides'], brief: 'The leads meet on Monday.', template: DECK };
type Row = { id: string; command: { do: string; turn?: string; limits?: { usd: number } } };

/** Ben's chat on the shared host, which the test plays, with one agent he may hand work to. */
async function chat() {
  const h = (bench = await hostBench({ shared: true }));
  const { ctx } = h.t;
  const db = ctx.db;
  await openToAll(ctx, h.orgId, DECK);
  const up = async (...frames: object[]) => expect((await h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: frames.map((f) => JSON.stringify(f)) })).status).toBe(200);
  await up({ hello: 1, agent: 'claude-code', person: '', can: CAN });
  const p = (await personPrincipal(db, h.key(BEN).userId))!;
  const c = (await h.call(BEN, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
  const press = (offer: string, start: OfferPress | null, as = BEN) => h.call(as, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'offer', offer, start });
  const items = () => db.query<{ id: string; key: string; title: string; seat: string | null }>("select id, key, title, go ->> 'seat' as seat from items where title like 'A deck%'");
  const run = async (itemId: string) => (await db.query<{ id: string; template: string }>("select id, template from sprout_conversations where item_id = $1 and works = 'start'", [itemId]))[0]!;
  const settled = async () => (await h.events(c.id)).flatMap((e: ConversationEvent) => (e.kind === 'offer.settled' ? [e.end] : []));
  const next = async (id: string, verb: string): Promise<Row> =>
    (await until(() => db.query<Row>('select id, command from sprout_host_commands where conversation_id = $1 order by id', [id]), (r) => r.some((x) => x.command.do === verb))).find((x) => x.command.do === verb)!;
  const ok = (r: Row, more: object = {}) => up({ re: `hc_${r.id}`, ok: true, ...more });
  /** How the list says the work of the chat stands. */
  const line = async () => ((await h.call(BEN, SPROUT_API)).body['conversations'] as ConversationSummary[]).find((x) => x.id === c.id)?.work?.map((w) => w.stand);
  /** The builders its Lineage names. */
  const builders = async () => (await h.call(BEN, `${SPROUT_API}/${c.id}/builders`)).body['builders'] as ChatBuilder[];
  return { h, ctx, db, p, c, line, builders, press, items, run, settled, next, ok, up };
}
const pressed = (over: Partial<OfferPress>, facts: OfferFacts): OfferPress => ({ title: ASK.title, done: ASK.done, brief: ASK.brief, template: DECK, place: facts.place, ...over });

describe('a card that offers work', () => {
  test('writes nothing until Start, then one press files the lines as the person left them, in the list they picked, on the agent they gave it; only that person presses, once', async () => {
    const s = await chat();
    const r = await raiseOffer(s.ctx, s.p, s.c.id, ASK);
    expect(await s.items()).toEqual([]);
    expect(r.card.facts.runs).toMatchObject({ of: s.ctx.config.SPROUT_HOSTED_PER_PERSON });
    expect(r.card.facts.places.find((x) => x.id === r.card.facts.place)).toBeDefined();
    const start = pressed({ title: 'A deck of the spring', done: ['It has six slides', 'It names the top three'] }, r.card.facts);
    expect((await s.press(r.offer, start, ANA)).status).toBeGreaterThanOrEqual(400);
    // An agent, which may hold a token, never says the person's yes.
    expect((await s.h.t.app.request(`${SPROUT_API}/${s.c.id}/send`, { method: 'POST', headers: { authorization: s.h.runtime!['authorization']!, 'content-type': 'application/json' }, body: JSON.stringify({ type: 'offer', offer: r.offer, start }) })).status).toBeGreaterThanOrEqual(400);
    expect((await s.press(r.offer, { ...start, place: 'nowhere/work' })).status).toBe(400);
    expect(await s.items()).toEqual([]);
    const end = await s.press(r.offer, start);
    expect([end.status, end.body['outcome']]).toEqual([200, 'started']);
    const [item] = await s.items();
    expect(item).toMatchObject({ title: 'A deck of the spring', seat: DECK });
    const { item: kept, kind } = await findItem(s.ctx, s.p, item!.key);
    expect(kind.address).toBe(r.card.facts.place);
    expect(await bodyOf(s.ctx, kept)).toContain('- It has six slides\n- It names the top three');
    const run = await s.run(item!.id);
    expect(run.template).toBe(DECK);
    expect((await s.press(r.offer, start)).status).toBe(409);
    expect((await s.items()).length).toBe(1);
    expect((await s.settled()).map((x) => x.outcome)).toEqual(['started']);
  });

  test('a card put away writes nothing; an order starts at once, unless the hub and not a person woke the turn', async () => {
    const s = await chat();
    const no = await raiseOffer(s.ctx, s.p, s.c.id, ASK);
    expect((await s.press(no.offer, null)).body['outcome']).toBe('dropped');
    expect(await s.items()).toEqual([]);
    await append(s.db, s.c.id, [{ kind: 'sent', id: 'm1', text: 'News of your work.', hub: true }]);
    await expect(raiseOffer(s.ctx, s.p, s.c.id, { ...ASK, ordered: true })).rejects.toThrow('no person ordered');
    expect(await s.items()).toEqual([]);
    await append(s.db, s.c.id, [{ kind: 'sent', id: 'm2', text: 'Make me the deck.' }]);
    // A title no newcomer could read is Sprout's to mend, before the person sees a card.
    await expect(raiseOffer(s.ctx, { ...s.p, surface: 'mcp' }, s.c.id, { ...ASK, title: 'refactor: the deck', ordered: true })).rejects.toThrow('new to the program');
    expect((await s.h.events(s.c.id)).filter((e: ConversationEvent) => e.kind === 'offer').length).toBe(1);
    expect((await raiseOffer(s.ctx, s.p, s.c.id, { ...ASK, ordered: true })).end?.outcome).toBe('started');
    expect((await s.items()).length).toBe(1);
  });

  test('says before the press that a run would wait on a cap, holds it past the press, and the hub starts it once the cap lifts', async () => {
    const s = await chat();
    await s.db.query('insert into ai_user_limits (org_id, user_id, blocked) values ($1, $2, true)', [s.h.orgId, s.p.userId]);
    const r = await raiseOffer(s.ctx, s.p, s.c.id, ASK);
    expect(r.card.facts.waits).toContain('turned Sprout off');
    expect((await s.press(r.offer, pressed({}, r.card.facts))).body['outcome']).toBe('waits');
    const [item] = await s.items();
    await goPass(s.ctx, s.h.orgId);
    expect(await s.run(item!.id)).toBeUndefined();
    // Chats that used up their day hold no run: agents spend from a limit of their own.
    await s.db.query('update ai_user_limits set blocked = false, daily_usd = 1 where user_id = $1', [s.p.userId]);
    await s.db.query("insert into sprout_turn_rows (id, org_id, user_id, conversation_id, model, outcome, input_tokens, output_tokens, cost_usd) values ('trn_spent', $1, $2, $3, 'claude-test', 'done', 1, 1, 2)", [s.h.orgId, s.p.userId, s.c.id]);
    // The card reads what holds it now, not what held it when it was raised.
    expect((await s.h.call(BEN, `${SPROUT_API}/${s.c.id}/offer`)).body['waits']).toBeUndefined();
    await goPass(s.ctx, s.h.orgId);
    expect((await s.run(item!.id)).template).toBe(DECK);
  });

  test('a run a limit cut goes on by itself in the same chat, and asks its person only once going on gained nothing', async () => {
    const s = await chat();
    const r = await raiseOffer(s.ctx, s.p, s.c.id, ASK);
    await s.press(r.offer, pressed({}, r.card.facts));
    const [item] = await s.items();
    const run = await s.run(item!.id);
    await s.ok(await s.next(run.id, 'start'), { session: 'ses_1', at: 0 });
    const send = await s.next(run.id, 'send');
    await s.ok(send);
    const turn = send.command.turn!;
    const ev = (n: number, event: object) => ({ conversation: run.id, n, event });
    const cut = (n: number, id: string) => s.up(ev(n, { kind: 'turn.started', turn: id, message: 'm', model: 'claude-test' }), ev(n + 1, { kind: 'turn.ended', turn: id, outcome: 'stopped', limit: 'cost', resumable: true, model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 1.01, ms: 5 }));
    await cut(1, turn);
    await until(() => s.h.events(run.id), (e) => s.h.ended(e).length === 1);
    const at = async () => (await findItem(s.ctx, s.p, item!.key)).item;
    for (let i = 0; i < 3; i++) await goPass(s.ctx, s.h.orgId);
    const sent = async () => (await s.db.query("select 1 from sprout_events where conversation_id = $1 and body ->> 'kind' = 'queued'", [run.id])).length;
    const after = async (...before: string[]) => until(() => s.db.query<Row>("select id, command from sprout_host_commands where conversation_id = $1 and command ->> 'do' = 'send' order by id desc limit 1", [run.id]), (x) => !before.includes(x[0]!.command.turn!)).then((x) => x[0]!);
    // The limit cut it, and it is going again: nobody was asked.
    const second = await after(turn);
    expect([(await at()).questions, await s.line()]).toEqual([[], ['working']]);
    await s.ok(second);
    await cut(3, second.command.turn!);
    await until(() => s.h.events(run.id), (e) => s.h.ended(e).length === 2);
    for (let i = 0; i < 3; i++) await goPass(s.ctx, s.h.orgId);
    expect(await sent()).toBe(2);
    expect((await at()).questions.map((q) => q.header)).toEqual([STOPPED_HEAD]);
    // The chat that started it says so in the list, for its own person, until they answer or snooze it in their Inbox.
    expect(await s.line()).toEqual(['answer']);
    await snooze(s.ctx, s.p, item!.key, 'Tomorrow');
    expect(await s.line()).toBeUndefined();
    await unsnooze(s.ctx, s.p, item!.key);
    expect(await s.line()).toEqual(['answer']);
    await s.h.call(BEN, `${SPROUT_API}/${s.c.id}`, 'PATCH', { visited: 'now' });
    while (await tellFeed(s.db));
    const told: string[] = [];
    const stop = await s.db.listen(channelName(SPROUT_PERSON_PREFIX, s.p.userId!), (x) => told.push(x));
    await answerQuestion(s.ctx, s.p, item!.key, { option: TRY_AGAIN }, 'yes-1');
    expect(await s.line()).not.toEqual(['answer']);
    while (await tellFeed(s.db));
    await until(async () => told, (x) => x.includes(s.c.id));
    await stop();
    await goPass(s.ctx, s.h.orgId);
    const third = await after(turn, second.command.turn!);
    expect(await sent()).toBe(3);
    for (let i = 0; i < 2; i++) await goPass(s.ctx, s.h.orgId);
    expect((await at()).questions).toEqual([]);
    expect(await s.line()).toEqual(['working']);
    // Its Lineage names the builder, by its item, with its own conversation and how long it worked; nobody else reads it.
    expect(await s.builders()).toMatchObject([{ key: item!.key, title: ASK.title, stand: 'working', chat: run.id, worked: 10 }]);
    expect((await s.h.call(ANA, `${SPROUT_API}/${s.c.id}/builders`)).status).toBe(404);
    // Stop on the card ends the builder's turn on its host too, so nothing goes on saying it works.
    const again = third.command.turn!;
    await s.ok(third);
    await s.up(ev(5, { kind: 'turn.started', turn: again, message: 'm2', model: 'claude-test' }));
    await until(async () => (await at()).claim, (x) => !!x);
    expect((await s.h.call(BEN, `/api/v1/runs/${encodeURIComponent(hostedRun(run.id))}/stop`, 'POST', {})).status).toBe(200);
    await s.ok(await s.next(run.id, 'interrupt'));
    await s.up(ev(6, { kind: 'turn.ended', turn: again, outcome: 'stopped', model: 'claude-test', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 5 }));
    await until(() => s.h.events(run.id), (e) => s.h.ended(e).length === 3);
    for (let i = 0; i < 2; i++) await goPass(s.ctx, s.h.orgId);
    expect([(await s.builders())[0]!.stand, await s.line()]).toEqual(['waiting', ['waiting']]);
    // Done is said until its person looks, and never on the list of a chat they put away.
    await s.db.query("update item_rows set class = 'done', state_since = now() where id = $1", [item!.id]);
    expect(await s.line()).toEqual(['done']);
    await s.h.call(BEN, `${SPROUT_API}/${s.c.id}`, 'PATCH', { visited: 'now' });
    expect(await s.line()).toBeUndefined();
    expect((await s.builders()).map((b) => b.stand)).toEqual(['done']);
  });
});

test("a chat's messages say how its runs stand, and what a run stopped on is answered on its item as in its own conversation, by its own person alone", async () => {
  const s = await chat();
  const r = await raiseOffer(s.ctx, s.p, s.c.id, ASK);
  const { href } = (await s.press(r.offer, pressed({ done: ['It has five slides', 'It names the top three'] }, r.card.facts))).body as { href: string };
  const [item] = await s.items();
  const run = await s.run(item!.id);
  const say = (id: string, body: object, as = BEN) => s.h.call(as, `${SPROUT_API}/${id}/send`, 'POST', body);
  const waits = async (as = BEN) => {
    const res = await s.h.t.app.request(href, { headers: { ...as, [PAGE_HEADER]: '1' } });
    const { view } = (await res.json()) as { view: { item: ItemModel } };
    return { waits: view.item.waits, card: view.item.card };
  };
  // Its run works, and one line is proven.
  await s.ok(await s.next(run.id, 'start'), { session: 'ses_1', at: 0 });
  const send = await s.next(run.id, 'send');
  await s.ok(send);
  const turn = send.command.turn!;
  const ev = (n: number, event: object) => ({ conversation: run.id, n, event });
  await s.up(ev(1, { kind: 'turn.started', turn, message: 'm', model: 'claude-test' }));
  await tick(s.ctx, s.p, item!.key, { criterion: 1, check: 'counted' }, 'tick-1');

  // It stops on a question of its own: the item takes the answer, and nobody else sees it.
  await s.up(ev(2, { kind: 'asked', call: 'ask_1', turn, ask: { kind: 'question', questions: [{ question: 'Which month?', header: 'Month', multiSelect: false, options: [{ label: 'May', description: '' }, { label: 'June', description: '' }] }] } }));
  await until(() => waits(), (x) => x.waits?.ask !== undefined);
  const asked = await waits();
  expect([asked.waits?.conversation, asked.waits?.ask?.id, asked.card.at]).toEqual([run.id, 'ask_1', 'sprout-waits']);
  expect((await waits(ANA)).waits).toBeUndefined();
  await say(s.c.id, { type: 'send', text: 'How is that going?' });
  await s.ok(await s.next(s.c.id, 'start'), { session: 'ses_2', at: 0 });
  const heard = await until(() => s.db.query<{ command: { words?: string } }>("select command from sprout_host_commands where conversation_id = $1 and command ->> 'do' = 'send'", [s.c.id]), (rows) => rows.length > 0);
  expect(heard[0]!.command.words).toContain(`- ${item!.key} "A deck of last month", started here: it waits on the person to answer: "Which month?"; 1 of 2 lines of its Done when proven.`);
  expect((await say(run.id, { type: 'answer', ask: 'ask_1', answer: { answers: { 'Which month?': 'May' } } }, ANA)).status).toBeGreaterThanOrEqual(400);
  expect((await say(run.id, { type: 'answer', ask: 'ask_1', answer: { answers: { 'Which month?': 'May' } } })).status).toBe(202);
  await until(() => waits(), (x) => x.waits === undefined);

  // An act it holds shows there until its person answers it.
  const body = { title: 'Send an email', to: ['The leads'], lines: ['The deck is ready.'] };
  const kept = await keepAct(s.db, { conversationId: run.id, orgId: s.p.orgId, userId: s.p.userId }, { via: 'hub', tool: 'mail', args: {}, body });
  if (kept === 'full') throw new Error('no place for the act');
  await append(s.db, run.id, [{ kind: 'act.held', act: kept.id, turn, tool: 'mail', body }, { kind: 'state', state: 'waiting' }]);
  expect((await waits()).waits?.sends).toEqual([{ id: kept.id, body }]);
  const later = (m: string) => runsTold(s.ctx, s.db, { id: s.c.id, org_id: s.p.orgId, user_id: s.p.userId }, m, 'UTC');
  await s.db.query("insert into sprout_queue (id, conversation_id, text, scheduled) values ('msg_mine', $1, 'And now?', false), ('msg_hub', $1, 'Vantage: news.', true)", [s.c.id]);
  expect(await later('msg_mine')).toContain('waits for the person\'s Send of "Send an email"');
  // A wake the hub sent has its own news.
  expect(await later('msg_hub')).toBeUndefined();
  expect((await say(run.id, { type: 'act', act: kept.id, send: false })).status).toBe(200);
  expect((await waits()).waits).toBeUndefined();
});

test("what nothing here makes is counted by its kind alone, for the organization's admins", async () => {
  const s = await chat();
  const door = await workDoor(s.ctx, s.p, s.c.id);
  await door.gap('video');
  await door.gap('video');
  expect(await gapsIn(s.db, s.h.orgId, lastDays(7), timeZone())).toEqual([{ makes: 'A video', times: 2 }]);
  const [row] = await s.db.query<Record<string, unknown>>('select * from sprout_gaps limit 1');
  expect(Object.keys(row!).sort()).toEqual(['at', 'id', 'makes', 'org_id']);
});
