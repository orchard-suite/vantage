/** Ask on a card (VAN-5039): a conversation opened from an item starts with what the card showed, moves nothing, and Sprout reads it once. */
import { placeChats } from './testing.ts';
import { describe, expect, test } from 'bun:test';
import { createLive } from '../live.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, SPROUT_PAGE, type ConversationSummary } from './contract.ts';
import { pageModel, bare } from '../testing.ts';
import type { SproutChats } from './chats.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';
import { aboutText, STEP_OPENED, untoldAbout } from './about.ts';
import { untoldSpace } from './space.ts';
import { sproutPrincipal } from './principal.ts';
import { claim } from '../tracking/work.ts';
import { ask } from '../tracking/questions.ts';
import { findItem } from '../tracking/access.ts';
import { follow } from '../models/model.ts';
import { chats as chatsModel } from '../models/chats.ts';

/** The orders a text gives Sprout: the opening text carries facts, never what to do with them (VAN-5042 point 14). */
const ordersIn = (text: string): string[] => ['Explain', 'Never ', 'never ', 'Help them', 'ask them', 'Ask them', 'say what it caused', 'make that move as them'].filter((w) => text.includes(w));

const ANA = { 'x-forwarded-user': 'ana@example.com' };
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const AGENTIC = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work }\nviews: []\n';
const chats: SproutChats = { wake: async () => undefined, control: async () => undefined };

async function hub() {
  const t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
  await placeChats(t.ctx);
  const app = createHubApp(t.ctx, { sprout: { chats, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX) } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const callAs = (who: Record<string, string>) => async (path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...who, origin, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  const call = callAs(ANA);
  expect((await call('/api/v1/me')).status).toBe(200);
  const ws = ((await call('/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, AGENTIC]) expect((await call(`/api/v1/workspaces/${ws.slug}/documents`, 'POST', { yaml })).status).toBe(201);
  return { t, app, call, callAs };
}

describe('a conversation opened from a card', () => {
  test('starts with the card, titled by its item, moves nothing, is told to Sprout once, and shows on the item once it claims it', async () => {
    const { t, app, call } = await hub();
    expect((await call('/api/v1/items', 'PUT', { kind: 'SW', title: 'Cache the prices', owner: 'me' })).status).toBeLessThan(300);
    const before = (await call('/api/v1/items/ANA-1')).body['card'];

    const opened = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1' } });
    expect(opened.status).toBe(201);
    const c = opened.body as unknown as ConversationSummary;
    expect(c.title).toBe('ANA-1: Cache the prices');

    // Opening it moved nothing.
    expect((await call('/api/v1/items/ANA-1')).body['card']).toEqual(before);

    // What the card showed waits for Sprout, with who is on the other end and what a note would cause.
    const about = await untoldAbout(t.ctx.db, c.id);
    expect(about?.title).toBe('ANA-1: Cache the prices');
    expect(about?.href).toContain('/work/ANA-1');
    expect(about?.text).toContain('Who is on the other end: Nobody is working on this.');
    expect(about?.text).toContain('Opening it moved nothing and woke nothing.');
    expect(ordersIn(about!.text)).toEqual([]);
    expect(aboutText(about!)).toStartWith('[Opened from ANA-1: Cache the prices]');

    // Once a turn starts, it has been told.
    await append(t.ctx.db, c.id, [{ kind: 'turn.started', turn: 't1', model: 'm' }]);
    expect(await untoldAbout(t.ctx.db, c.id)).toBeUndefined();

    // The conversation's page opens over the item, told or not.
    const page = await pageModel({ app }, `${SPROUT_PAGE}/${c.id}`, ANA, 'sprout');
    expect(page.over).toEqual({ label: 'ANA-1: Cache the prices', href: about!.href });

    // Once Sprout claims the item from it, as its conversation's own run, the item shows the conversation working it (VAN-5085).
    const ana = (await t.ctx.db.query<{ user_id: string }>('select user_id from sprout_conversations where id = $1', [c.id]))[0]!.user_id;
    expect((await claim(t.ctx, (await sproutPrincipal(t.ctx.db, ana, c.id))!, 'ANA-1', undefined, undefined)).status).toBe('done');
    const card = (await call('/api/v1/items/ANA-1')).body['card'] as { talking?: { id: string; works: string }[] };
    expect(card.talking?.map((x) => [x.id, x.works])).toEqual([[c.id, 'start']]);
  });

  test('Ask Sprout on a thing always opens the one chat its person has on it, and makes another only once that one is deleted', async () => {
    const { t, call } = await hub();
    expect((await call('/api/v1/items', 'PUT', { kind: 'TW', title: 'Queue the orders', owner: 'me' })).status).toBeLessThan(300);
    const at = async (address: string): Promise<{ title?: string; conversation?: ConversationSummary }> => (await call(`/api/sprout/about?address=${encodeURIComponent(address)}`)).body;
    const asks = async (address: string): Promise<[number, string]> => {
      const r = await call(SPROUT_API, 'POST', { about: { thing: address } });
      return [r.status, (r.body as unknown as ConversationSummary).id];
    };
    // Before the first message there is a name and nothing saved.
    expect(await at('ANA-1')).toEqual({ title: 'ANA-1: Queue the orders' });
    // Two windows at once make one, and a part of the item is the item.
    const both = await Promise.all([asks('ANA-1'), asks('ANA-1#notes')]);
    const id = both[0]![1];
    expect(both.map(([, x]) => x)).toEqual([id, id]);
    expect((await untoldAbout(t.ctx.db, id))!.text).toContain('Opening it moved nothing and woke nothing.');
    // Put away, it is still the one.
    expect((await call(`${SPROUT_API}/${id}`, 'PATCH', { settled: true })).status).toBe(200);
    expect((await at('ANA-1')).conversation?.id).toBe(id);
    expect(await asks('ANA-1')).toEqual([200, id]);
    // While a chat shapes the item, asking goes there; the button that opened it never takes the asking one.
    const step = ((await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } })).body as unknown as ConversationSummary).id;
    expect(step).not.toBe(id);
    expect((await at('ANA-1')).conversation?.id).toBe(step);
    expect((await call(`${SPROUT_API}/${step}`, 'DELETE')).status).toBe(200);
    expect((await at('ANA-1')).conversation?.id).toBe(id);
    expect((await call(`${SPROUT_API}/${id}`, 'DELETE')).status).toBe(200);
    expect((await asks('ANA-1'))[0]).toBe(201);
    // A document is one thing, whichever page of it is asked about; a page that is no thing keeps none.
    const slug = ((await call('/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!.slug;
    const doc = ((await call(`/api/v1/workspaces/${slug}/documents`)).body['documents'] as { slug: string }[])[0]!.slug;
    expect((await asks(`${slug}/${doc}`))[1]).toBe((await asks(`${slug}/${doc}#views.main`))[1]);
    expect(await at(`${slug}/dashboards/none`)).toEqual({});
  });

  test("the list names each chat's space, and never one its person may not open", async () => {
    // The first person is an admin, who may open every space, so this one is not.
    const { t, call: admin, callAs } = await hub();
    const call = callAs({ 'x-forwarded-user': 'ben@example.com' });
    expect((await call('/api/v1/me')).status).toBe(200);
    const own = ((await call('/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await call(`/api/v1/workspaces/${own}/documents`, 'POST', { yaml: AGENTIC.replace('TW', 'BW') })).status).toBe(201);
    const { key } = (await call('/api/v1/items', 'PUT', { kind: 'BW', title: 'Queue the orders', owner: 'me' })).body as { key: string };
    const doc = ((await call(`/api/v1/workspaces/${own}/documents`)).body['documents'] as { slug: string }[])[0]!.slug;
    const opened = async (about: unknown): Promise<string> => ((await call(SPROUT_API, 'POST', about)).body as unknown as ConversationSummary).id;
    const [item, page, none] = [await opened({ about: { item: key } }), await opened({ about: { thing: `${own}/${doc}` } }), await opened({})];
    const spaces = async () => new Map(((await call(SPROUT_API)).body['conversations'] as ConversationSummary[]).map((c) => [c.id, c.space?.slug]));
    const before = await spaces();
    expect([before.get(item), before.get(page), before.get(none)]).toEqual([own, own, undefined]);
    // A person keeps a chat in a space they may open, and Sprout hears of it once; it stays theirs alone, and one on a thing stays with the thing.
    const away = ((await admin('/api/v1/workspaces')).body['workspaces'] as { slug: string }[]).find((w) => w.slug !== own)!.slug;
    const kept = async (id: string) => ((await call(`${SPROUT_API}/${id}`)).body as unknown as ConversationSummary).space?.kept;
    const made = await opened({ space: own });
    expect([(await spaces()).get(made), await kept(made), await kept(item)]).toEqual([own, true, undefined]);
    expect((await untoldSpace(t.ctx.db, made))?.space?.slug).toBe(own);
    await append(t.ctx.db, made, [{ kind: 'turn.started', turn: 't1', model: 'harbor-large' }]);
    expect(await untoldSpace(t.ctx.db, made)).toBeUndefined();
    const move = async (id: string, space: string | null): Promise<number> => (await call(`${SPROUT_API}/${id}`, 'PATCH', { space })).status;
    expect([await move(made, null), await move(none, own), await move(none, away), await move(item, null)]).toEqual([200, 200, 403, 409]);
    expect((await call(SPROUT_API, 'POST', { space: away })).status).toBe(403);
    expect([(await spaces()).get(made), (await spaces()).get(none)]).toEqual([undefined, own]);
    expect(await untoldSpace(t.ctx.db, made)).toEqual({ space: null });
    expect((await admin(`${SPROUT_API}/${none}`)).status).toBe(404);
    // The document moves into a space that is not theirs.
    await t.ctx.db.query("update documents set workspace_id = (select id from workspaces where slug = $1), slug = 'moved' where slug = $2 and workspace_id = (select id from workspaces where slug = $3)", [away, doc, own]);
    expect((await spaces()).get(page)).toBeUndefined();
  });

  test('an item the person cannot see opens nothing', async () => {
    const { call } = await hub();
    expect((await call(SPROUT_API, 'POST', { about: { item: 'SW-9' } })).status).toBe(404);
  });

  test("a step's button starts Sprout's first turn on the step's facts: what it asks, its plan, its rules, and who may make the move that ends it; the item shows it, its list says where it stands, and its button opens it even once it is settled", async () => {
    const { t, call } = await hub();
    expect((await call('/api/v1/items', 'PUT', { kind: 'TW', title: 'Queue the orders', owner: 'me' })).status).toBeLessThan(300);
    // Work the team files starts at Shaping (VAN-3214), so the step's button is there from the start.
    const before = (await call('/api/v1/items/ANA-1')).body['card'];
    const opened = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    expect(opened.status).toBe(201);
    const id = (opened.body as unknown as ConversationSummary).id;
    // It moved nothing, and the item shows the conversation on its step (VAN-5085).
    const { talking, ...after } = (await call('/api/v1/items/ANA-1')).body['card'] as Record<string, unknown>;
    expect(after).toEqual(before as Record<string, unknown>);
    expect((talking as { id: string; works: string }[]).map((x) => [x.id, x.works])).toEqual([[id, 'step']]);
    // A second press opens the conversation already on the step, and makes none.
    const again = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    expect([again.status, (again.body as unknown as ConversationSummary).id]).toEqual([200, id]);
    const text = (await untoldAbout(t.ctx.db, id))!.text;
    expect(text).toContain('## The step: Shaping');
    expect(text).toContain('It is not shaped yet: it needs a Done when list and a size.');
    expect(text).toContain("The guide's topic on how the step is done: guide#the-base-for-agentic-work.");
    expect(text).toContain("The move that ends it: approve, to Ready (ready). At this step's level an agent may make it, as the person.");
    expect(text).toContain('The person pressed Shape it with Sprout on ANA-1');
    expect(ordersIn(text)).toEqual([]);
    // Sprout speaks first: the hub queued the turn's message itself, and the person wrote nothing.
    const queued = await t.ctx.db.query<{ text: string; scheduled: boolean }>('select text, scheduled from sprout_queue where conversation_id = $1', [id]);
    expect([...queued]).toEqual([{ text: STEP_OPENED, scheduled: true }]);
    // Its list says what it is for, and at rest what the step still needs, then whose press ends it (VAN-5087).
    const mark = async () => ((await call(SPROUT_API)).body['conversations'] as ConversationSummary[]).find((c) => c.id === id)!.mark;
    expect(await mark()).toMatchObject({ key: 'ANA-1', title: 'Queue the orders', works: 'step', tag: 'Shaping', approves: 'design' });
    expect(await mark()).not.toHaveProperty('stand');
    const rests = async (chat: string): Promise<void> => {
      await append(t.ctx.db, chat, [{ kind: 'state', state: 'done' }]);
      await t.ctx.db.query("update sprout_queue set state = 'done' where conversation_id = $1", [chat]);
    };
    await rests(id);
    expect((await mark())!.stand).toEqual({ kind: 'paused', needs: 'a Done when list and a size' });
    const shaped = await call('/api/v1/items', 'PUT', { item: 'ANA-1', body: '## Done when\n\n- [ ] Orders wait their turn.\n', labels: { size: 'S' } });
    expect(shaped.status).toBeLessThan(300);
    expect((await mark())!.stand).toEqual({ kind: 'approval' });
    // Where the space has a person approve designs, the hub refuses the move to an agent, and the facts say so.
    const slug = ((await call('/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await call(`/api/v1/workspaces/${slug}`, 'PATCH', { settings: { steps: { plan: 'person' } } })).status).toBeLessThan(300);
    // Settled by hand while the step goes on, it is off the item, and the next press brings the same one back.
    expect((await call(`${SPROUT_API}/${id}`, 'PATCH', { settled: true })).status).toBe(200);
    expect((await call('/api/v1/items/ANA-1')).body['card']).not.toHaveProperty('talking');
    const back = (await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } })).body as unknown as ConversationSummary;
    expect([back.id, back.settledAt]).toEqual([id, undefined]);
    // Only once it is gone does a press start another.
    expect((await call(`${SPROUT_API}/${id}`, 'DELETE')).status).toBe(200);
    const strict = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    const next = (strict.body as unknown as ConversationSummary).id;
    expect((await untoldAbout(t.ctx.db, next))!.text).toContain("At this step's level only a person makes it: the hub refuses it to an agent.");
    // The item leaves the step: the fold puts the chat away at once, with when it goes, and the way out is said.
    await rests(next);
    await follow(t.ctx.db, chatsModel);
    expect((await call('/api/v1/items/ANA-1/move', 'POST', { to: 'ready' })).status).toBeLessThan(300);
    await follow(t.ctx.db, chatsModel);
    const done = ((await call(SPROUT_API)).body['conversations'] as ConversationSummary[]).find((c) => c.id === next)!;
    expect(done).toMatchObject({ settledWhy: 'finished', mark: { tag: 'Shaping', finished: { now: 'Ready' } } });
    expect(Date.parse(done.mark!.goesAt!) - Date.parse(done.settledAt!)).toBeGreaterThanOrEqual(24 * 3_600_000);
    // A step is asked for with true, or not at all.
    expect((await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: 'yes' } })).status).toBe(400);
  });

  test("an answer reaches the step's chat that asked it, with no claim and while other work blocks the item: once, after the last of its questions; and a press on its button sends one that never reached it", async () => {
    const { t, call } = await hub();
    const { ctx } = t;
    for (const title of ['Queue the orders', 'Print the labels']) expect((await call('/api/v1/items', 'PUT', { kind: 'TW', title, owner: 'me' })).status).toBeLessThan(300);
    const id = ((await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } })).body as unknown as ConversationSummary).id;
    const ana = (await ctx.db.query<{ user_id: string }>('select user_id from sprout_conversations where id = $1', [id]))[0]!.user_id;
    const sprout = (await sproutPrincipal(ctx.db, ana, id))!;
    // Its first turn asks two questions and ends, and the item waits on other work.
    const turnEnds = async (): Promise<void> => {
      await append(ctx.db, id, [{ kind: 'state', state: 'done' }]);
      await ctx.db.query("update sprout_queue set state = 'done' where conversation_id = $1", [id]);
    };
    const question = (text: string) => ask(ctx, sprout, 'ANA-1', text, crypto.randomUUID(), { header: 'A question', why: 'The design waits on it.', choices: [{ label: 'Hold them', line: 'Orders wait for a check.', pick: true, because: 'It is the safe one.' }, { label: 'Send them', line: 'Orders go at once.' }], asks: 'yours' });
    const open = async () => (await findItem(ctx, sprout, 'ANA-1')).item.questions;
    const heard = async () => (await ctx.db.query<{ text: string }>("select text from sprout_queue where conversation_id = $1 and scheduled and text <> $2 order by created_at, id", [id, STEP_OPENED])).map((r) => r.text);
    const talk = async () => ((await call('/api/v1/items/ANA-1')).body['card'] as { talking: { state: string; answered?: { pick?: string; heard: boolean } }[] }).talking[0]!;
    await question('Should a large order wait for a check?');
    await question('Should a small order wait too?');
    expect((await call('/api/v1/items/ANA-1/links', 'POST', { rel: 'waits-on', target: 'ANA-2' })).status).toBeLessThan(300);
    await turnEnds();
    expect(((await call(SPROUT_API)).body['conversations'] as ConversationSummary[])[0]!.mark!.stand).toEqual({ kind: 'answer' });
    const [first, second] = await open();
    expect((await call('/api/v1/items/ANA-1/answer', 'POST', { question: first!.id, option: 'Hold them' })).status).toBeLessThan(300);
    expect(await heard()).toEqual([]);
    expect((await call('/api/v1/items/ANA-1/answer', 'POST', { question: second!.id, option: 'Send them' })).status).toBeLessThan(300);
    const [told, ...more] = await heard();
    expect(more).toEqual([]);
    expect(told).toContain('"Should a large order wait for a check?" was answered: Hold them.');
    expect(told).toContain('"Should a small order wait too?" was answered: Send them.');
    // The page says it was picked up, and no agent is offered the answer as well.
    expect(await talk()).toMatchObject({ state: 'working', answered: { pick: 'Send them', heard: true } });
    expect((await findItem(ctx, sprout, 'ANA-1')).item.answer).toBeNull();

    // An answer kept without its chat, as one was before answers went back: the page says so, and one press sends it, once.
    await question('Should a gift order wait?');
    await turnEnds();
    await call('/api/v1/items/ANA-1/answer', 'POST', { option: 'Hold them' });
    await ctx.db.query("delete from sprout_queue where conversation_id = $1 and text like '%gift order%'", [id]);
    await ctx.db.query("update item_events set data = data - 'chat' where type = 'answered' and position = (select max(position) from item_events where type = 'answered')");
    await ctx.db.query("update sprout_conversation_rows set sent_at = now() - interval '1 hour' where id = $1", [id]);
    expect(await talk()).toMatchObject({ state: 'done', answered: { pick: 'Hold them', heard: false } });
    for (let i = 0; i < 2; i++) expect(((await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } })).body as unknown as ConversationSummary).id).toBe(id);
    expect((await heard()).filter((x) => x.includes('gift order'))).toHaveLength(1);
    expect((await talk()).answered!.heard).toBe(true);
  });
});
