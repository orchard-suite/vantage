import { describe, expect, test } from 'bun:test';
import { placeChats } from './testing.ts';
import { createLive } from '../live.ts';
import { bare, pageModel, world, type TestApp } from '../testing.ts';
import { VIEW_AS_COOKIE } from '../auth/view-as.ts';
import { createToken } from '../auth/tokens.ts';
import { createHubApp } from '../web/app.ts';
import { keepAct } from './acts.ts';
import { ATTACHMENT_MAX_BYTES, PAGE_LIMITS, pagePath, parseEvent, SHOW_TOOLS, SPROUT_API, SPROUT_HOSTS_API, SPROUT_MODELS_API, SPROUT_PAGE, type ConversationEvent, type ConversationSummary, type PageRef, type SproutModel } from './contract.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { Control, SproutChats } from './chats.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';
import { PICKED_AT_START } from './abilities.ts';
import { untoldSpace } from './space.ts';
import { PAGE_POLICY } from './page.ts';

const ADA = { 'x-forwarded-user': 'ada@example.com' };
const GRACE = { 'x-forwarded-user': 'grace@example.com' };
const CONFIGURED = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' };

/** Hosts that only record what the routes hand them. */
function recorder(): SproutChats & { readonly woken: string[]; readonly controls: { id: string; c: Control }[] } {
  const woken: string[] = [];
  const controls: { id: string; c: Control }[] = [];
  return { woken, controls, wake: async (id) => void woken.push(id), control: async (id, c) => void controls.push({ id, c }) };
}

const HARBOR: SproutModel = { value: 'harbor-large', name: 'Harbor Large', description: 'The most able', efforts: ['low', 'medium', 'high', 'max'] };

/** Signs Ada in first, so she is the hub's admin, then Grace. */
async function signIn(t: TestApp): Promise<null> {
  for (const h of [ADA, GRACE]) expect((await t.json('/api/v1/me', { headers: h })).status).toBe(200);
  return null;
}
const people = world(signIn, { env: CONFIGURED });

/** A hub whose Sprout runs on recording hosts; `configured: false` holds no model credential. */
async function hub(configured = true, models: () => Promise<readonly SproutModel[]> = async () => [HARBOR]) {
  const t = configured ? await people() : await bare();
  if (configured) await placeChats(t.ctx);
  if (!configured) await signIn(t);
  const chats = recorder();
  const app = createHubApp(t.ctx, { sprout: { chats, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async (as: Record<string, string>, path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...as, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  const open = async (as: Record<string, string>): Promise<ConversationSummary> => (await call(as, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
  return { t, app, chats, origin, call, open };
}

/** Reads an event stream until `enough` holds of what came, then lets it go. */
async function readStream(res: Response, enough: (events: ConversationEvent[], raw: string) => boolean, ms = 3000): Promise<{ events: ConversationEvent[]; ids: number[]; raw: string }> {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let raw = '';
  const end = Date.now() + ms;
  const parse = () => {
    const blocks = raw.split('\n\n').filter((b) => b.includes('data: '));
    const events = blocks.flatMap((b) => {
      const data = b.split('\n').find((l) => l.startsWith('data: '));
      const e = data ? parseEvent(data.slice(6)) : undefined;
      return e ? [e] : [];
    });
    const ids = blocks.flatMap((b) => b.split('\n').filter((l) => l.startsWith('id: ')).map((l) => Number(l.slice(4))));
    return { events, ids, raw };
  };
  // One read waits at a time; a read the timer beat is kept for the next turn of the loop, so no chunk is lost.
  let pending: ReturnType<typeof reader.read> | undefined;
  while (!enough(parse().events, raw)) {
    if (Date.now() > end) throw new Error(`initiative had only: ${raw}`);
    pending ??= reader.read();
    const r = await Promise.race([pending, Bun.sleep(50).then(() => undefined)]);
    if (!r) continue;
    pending = undefined;
    if (r.done) break;
    raw += dec.decode(r.value, { stream: true });
  }
  await reader.cancel();
  return parse();
}

describe("Sprout's routes", () => {
  test("a person's conversations are theirs alone: another person finds none, and each route answers as if it were missing", async () => {
    const h = await hub();
    const c = await h.open(ADA);
    expect(c).toMatchObject({ title: '', state: 'done', seq: 0 });
    expect(((await h.call(ADA, SPROUT_API)).body['conversations'] as ConversationSummary[]).map((x) => x.id)).toEqual([c.id]);
    expect((await h.call(GRACE, SPROUT_API)).body['conversations']).toEqual([]);
    for (const [path, method, body] of [
      [`${SPROUT_API}/${c.id}`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}`, 'PATCH', { title: 'mine now' }],
      [`${SPROUT_API}/${c.id}/history`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}/questions`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}/news`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}/send`, 'POST', { type: 'send', text: 'hi' }],
      [`${SPROUT_API}/${c.id}/send`, 'POST', { type: 'stop' }],
      [`${SPROUT_API}/${c.id}/events`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}/rows.xlsx?call=toolu_1`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}/rows/save`, 'POST', { calls: ['toolu_1'] }],
      [`${SPROUT_API}/${c.id}`, 'DELETE', undefined],
    ] as const)
      expect([path, method, (await h.call(GRACE, path, method, body)).status]).toEqual([path, method, 404]);
    expect(h.chats.woken).toEqual([]);
    expect(h.chats.controls).toEqual([]);
    expect((await h.call({}, SPROUT_API)).status).toBe(401);
  });

  test("an admin viewing the hub as someone is refused that person's conversations", async () => {
    const h = await hub();
    await h.open(GRACE);
    const users = await h.t.ctx.db.query<{ id: string }>("select id from users where subject = 'grace@example.com'");
    const started = await h.app.request('/view-as', { method: 'POST', headers: { ...ADA, origin: h.origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ person: users[0]!.id }).toString() });
    const cookie = started.headers.getSetCookie().find((s) => s.startsWith(`${VIEW_AS_COOKIE}=`))!.split(';')[0]!;
    const res = await h.call({ ...ADA, cookie }, SPROUT_API);
    expect(res.status).toBe(403);
    expect(res.body['error']).toContain('their own');
  });

  test('a message sent now goes ahead of the rest and stops the answer under way, sparing its own turn; a waiting one can be sent now until it is taken', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    const path = `${SPROUT_API}/${c.id}/send`;
    const waits = (await h.call(ADA, path, 'POST', { type: 'send', text: 'Draw the shop' })).body['id'] as string;
    const now = await h.call(ADA, path, 'POST', { type: 'send', text: 'No, the dock', now: true });
    expect(now.status).toBe(202);
    const id = now.body['id'] as string;
    expect(await h.t.ctx.db.query<{ id: string }>('select id from sprout_queue where conversation_id = $1 order by ahead nulls last, created_at', [c.id])).toEqual([{ id }, { id: waits }]);
    expect((await h.call(ADA, path, 'POST', { type: 'queue.now', id: waits })).status).toBe(202);
    expect((await h.call(ADA, path, 'POST', { type: 'queue.drop', id: waits })).status).toBe(200);
    expect((await h.call(ADA, path, 'POST', { type: 'queue.now', id: waits })).status).toBe(409);
    expect((await h.call(GRACE, path, 'POST', { type: 'queue.now', id })).status).toBe(404);
    expect(h.chats.controls.map((x) => x.c)).toEqual([
      { kind: 'stop', unless: id },
      { kind: 'stop', unless: waits },
    ]);
    expect(h.chats.woken).toEqual([c.id, c.id, c.id]);
    const history = (await h.call(ADA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history.map((e) => e.kind)).toEqual(['queued', 'queued', 'queue.ahead', 'queue.ahead', 'queue.dropped']);
  });

  test('a message waits in the queue and wakes a runner; stops and answers go to its host; a waiting message can be edited or dropped', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    const path = `${SPROUT_API}/${c.id}/send`;
    // A card on the page with a title longer than the page may carry is cut to fit, never a reason to refuse the message.
    const sent = await h.call(ADA, path, 'POST', { type: 'send', text: 'Draw the shop', page: { href: '/w/shop', title: 'Shop', things: [{ kind: 'card', title: 'p'.repeat(250), address: 'SHOP-1' }] }, zone: 'Asia/Tokyo' });
    expect(sent.status).toBe(202);
    expect((await h.t.ctx.db.query<{ page: PageRef }>('select page from sprout_queue where id = $1', [sent.body['id']]))[0]?.page.things?.[0]?.title).toBe('p'.repeat(PAGE_LIMITS.words));
    // The device's zone goes with the message; one the hub does not know is left out, and the message is kept all the same.
    const odd = await h.call(ADA, path, 'POST', { type: 'send', text: 'And the dock', zone: 'Mars/Olympus' });
    expect(odd.status).toBe(202);
    expect(await h.t.ctx.db.query<{ text: string; zone: string | null }>('select text, zone from sprout_queue where conversation_id = $1 order by created_at', [c.id])).toEqual([{ text: 'Draw the shop', zone: 'Asia/Tokyo' }, { text: 'And the dock', zone: null }]);
    expect((await h.call(ADA, path, 'POST', { type: 'queue.drop', id: odd.body['id'] })).status).toBe(200);
    expect(h.chats.woken).toEqual([c.id, c.id]);
    const id = sent.body['id'] as string;
    expect((await h.call(ADA, path, 'POST', { type: 'queue.edit', id, text: 'Draw the shop, big' })).status).toBe(200);
    expect((await h.call(ADA, path, 'POST', { type: 'queue.drop', id })).status).toBe(200);
    expect((await h.call(ADA, path, 'POST', { type: 'queue.edit', id, text: 'again' })).status).toBe(409);
    // No turn was cut short, so there is nothing to resume.
    expect((await h.call(ADA, path, 'POST', { type: 'resume' })).status).toBe(409);
    expect((await h.call(ADA, path, 'POST', { type: 'stop' })).status).toBe(202);
    // An answer goes to the host only while its agent's question waits on it.
    expect((await h.call(ADA, path, 'POST', { type: 'answer', ask: 'a1', answer: { answers: { 'Which?': 'North' } } })).status).toBe(409);
    await append(h.t.ctx.db, c.id, [{ kind: 'ask', ask: 'a1', turn: 't1', body: { kind: 'question', questions: [{ question: 'Which?', header: 'Pick', options: [{ label: 'North', description: 'the north side' }], multiSelect: false }] } }]);
    expect((await h.call(ADA, path, 'POST', { type: 'answer', ask: 'a1', answer: { answers: { 'Which?': 'North' } } })).status).toBe(202);
    // The chat began on its model, level, and persona, and keeps them; its mode still changes.
    for (const pick of [{ type: 'model', model: 'claude-other' }, { type: 'effort', effort: 'high' }, { type: 'persona', persona: 'clerk' }]) {
      const late = await h.call(ADA, path, 'POST', pick);
      expect(late.status).toBe(409);
      expect(late.body['error']).toBe(PICKED_AT_START);
    }
    // Plan mode is gone (VAN-5092): a send that asks for it is not one.
    expect((await h.call(ADA, path, 'POST', { type: 'mode', mode: 'plan' })).status).toBe(400);
    expect((await h.call(ADA, path, 'POST', { type: 'effort', effort: 'loud' })).status).toBe(400);
    expect((await h.call(ADA, path, 'POST', { type: 'shout' })).status).toBe(400);
    expect((await h.call(ADA, path, 'POST', { type: 'send', text: '   ' })).status).toBe(400);
    expect(h.chats.controls.map((x) => x.c)).toEqual([{ kind: 'stop' }, { kind: 'answer', ask: 'a1', answer: { answers: { 'Which?': 'North' } } }]);
    expect((await h.call(ADA, `${SPROUT_API}/${c.id}`)).body).toMatchObject({ seq: 6 });
    const history = (await h.call(ADA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history.map((e) => e.kind)).toEqual(['queued', 'queued', 'queue.dropped', 'queue.edited', 'queue.dropped', 'ask']);
    // Before its first message a conversation still takes a pick, and back to the model's own level the summary names none.
    const fresh = await h.open(ADA);
    const at = `${SPROUT_API}/${fresh.id}/send`;
    expect((await h.call(ADA, at, 'POST', { type: 'model', model: 'claude-other' })).status).toBe(200);
    expect((await h.call(ADA, at, 'POST', { type: 'effort', effort: 'high' })).status).toBe(200);
    expect((await h.call(ADA, `${SPROUT_API}/${fresh.id}`)).body).toMatchObject({ model: 'claude-other', effort: 'high' });
    expect((await h.call(ADA, at, 'POST', { type: 'effort', effort: null })).status).toBe(200);
    expect((await h.call(ADA, `${SPROUT_API}/${fresh.id}`)).body['effort']).toBeUndefined();
  });

  test('a person reads the models they may pick, asked of Claude Code once and kept or again on Refresh; one that cannot be read says why', async () => {
    let asked = 0;
    const h = await hub(true, async () => {
      asked++;
      return [HARBOR];
    });
    const first = await h.call(ADA, SPROUT_MODELS_API);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ models: [HARBOR], default: 'opus', reach: { state: 'ready' } });
    await h.call(GRACE, SPROUT_MODELS_API);
    expect(asked).toBe(1);
    await h.call(GRACE, `${SPROUT_MODELS_API}?fresh=1`);
    expect(asked).toBe(2);
    const down = await hub(true, async () => {
      throw new Error('no answer');
    });
    expect((await down.call(ADA, SPROUT_MODELS_API)).body).toMatchObject({ models: [], default: 'opus', reach: { state: 'error', message: 'no answer' } });
  });

  test('a secret Sprout waits on goes from its card to the sealed store, only from a Platform admin signed in, and Sprout hears only that it was saved', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    const path = `${SPROUT_API}/${c.id}/secret`;
    expect((await h.call(ADA, path, 'POST', { ask: 's1', value: 'tok-1' })).status).toBe(409);
    await append(h.t.ctx.db, c.id, [{ kind: 'ask', ask: 's1', turn: 't1', body: { kind: 'secret', name: 'orrery/read', label: 'The read token', reason: 'For the connector.', replaces: false } }]);
    // Grace is no admin, and a token never types a secret for its person.
    const graces = await h.open(GRACE);
    await append(h.t.ctx.db, graces.id, [{ kind: 'ask', ask: 's2', turn: 't1', body: { kind: 'secret', name: 'grace/token', label: 'A token', reason: 'For a connector.', replaces: false } }]);
    expect((await h.call(GRACE, `${SPROUT_API}/${graces.id}/secret`, 'POST', { ask: 's2', value: 'tok' })).status).toBe(403);
    const { headers } = await h.t.bearer('ada@example.com');
    expect((await h.call(headers, path, 'POST', { ask: 's1', value: 'tok-1' })).status).toBe(403);
    expect((await h.call(ADA, path, 'POST', { ask: 's1', value: 'tok-1' })).status).toBe(202);
    expect(h.chats.controls.at(-1)).toEqual({ id: c.id, c: { kind: 'answer', ask: 's1', answer: { saved: true } } });
    const stored = await h.t.ctx.db.query<{ name: string }>("select name from secrets where name = 'orrery/read'");
    expect(stored).toHaveLength(1);
    // The value is in no event of the conversation, and the answer route cannot claim a save.
    const events = await h.t.ctx.db.query<{ body: unknown }>('select body from sprout_events where conversation_id = $1', [c.id]);
    expect(JSON.stringify(events)).not.toContain('tok-1');
    expect((await h.call(ADA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'answer', ask: 's1', answer: { saved: true } })).status).toBe(409);
    expect(h.chats.controls.filter((x) => x.c.kind === 'answer')).toHaveLength(1);
  });

  test("a held act is sent or cancelled by its person's own click, signed in: once, never by a token, never by another person", async () => {
    const h = await hub();
    const c = await h.open(ADA);
    const path = `${SPROUT_API}/${c.id}/send`;
    const ada = (await h.t.ctx.db.query<{ id: string; org_id: string }>("select id, org_id from users where subject = 'ada@example.com'"))[0]!;
    const kept = await keepAct(h.t.ctx.db, { conversationId: c.id, orgId: ada.org_id, userId: ada.id }, { via: 'hub', tool: 'vantage_publish', args: { workspace: 'shop', publication: 'map' }, body: { title: 'Publish the shop map', to: [], lines: [] } });
    const act = kept === 'full' ? '' : kept.id;
    // A token is what an agent holds: it never stands in for the person's click.
    const { plaintext } = await createToken(h.t.ctx.db, { orgId: ada.org_id, userId: ada.id, kind: 'personal', name: 'an agent' });
    const byToken = await h.call({ authorization: `Bearer ${plaintext}` }, path, 'POST', { type: 'act', act, send: true });
    expect([byToken.status, byToken.body['error']]).toEqual([403, 'only the person, signed in, sends or cancels an act that waits for them']);
    expect((await h.call(GRACE, path, 'POST', { type: 'act', act, send: true })).status).toBe(404);
    expect((await h.call(ADA, path, 'POST', { type: 'act', act: 'act_none', send: true })).status).toBe(409);
    expect((await h.call(ADA, path, 'POST', { type: 'act', act })).status).toBe(400);
    expect((await h.call(ADA, path, 'POST', { type: 'act', act, send: false })).body).toEqual({ outcome: 'cancelled', text: '' });
    expect((await h.call(ADA, path, 'POST', { type: 'act', act, send: true })).status).toBe(409);
    const history = (await h.call(ADA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history).toMatchObject([{ kind: 'act.settled', act, outcome: 'cancelled', text: '' }]);
  });

  test('a hub where Sprout has no place starts no chat, says so in the list, and names whom to ask', async () => {
    const h = await hub(false);
    expect((await h.call(ADA, SPROUT_API)).body['configured']).toBe(false);
    const res = await h.call(GRACE, SPROUT_API, 'POST', {});
    expect(res.status).toBe(409);
    expect(res.body['error']).toBe("Sprout is off on this hub: it names no agent template for chats; ask ada@example.com to turn it on for you");
    expect((await h.call(GRACE, SPROUT_HOSTS_API)).body['off']).toBe(res.body['error']);
    expect(await h.t.ctx.db.query('select id from sprout_conversations')).toEqual([]);
    expect(h.chats.woken).toEqual([]);
  });

  test("a prompt opened in a space starts one chat, sent whole, that the space's owner cannot read; a space its person cannot open, or a limit they are past, leaves nothing behind", async () => {
    const h = await hub();
    const made = await h.call(ADA, '/api/v1/workspaces', 'POST', { name: 'Shop', slug: 'shop' });
    expect(made.status).toBe(201);
    const say = { text: 'What filled the disk on shop-1?', page: { href: '/w/shop/d/machines', title: 'Shop machines' } };
    const chats = async (): Promise<number> => (await h.t.ctx.db.query('select id from sprout_conversation_rows')).length;
    // Grace is no member: the space is refused before a chat is made.
    expect((await h.call(GRACE, SPROUT_API, 'POST', { space: 'shop', say })).status).toBe(403);
    expect(await chats()).toBe(0);
    expect((await h.call(ADA, '/api/v1/workspaces/shop/members', 'PUT', { members: [{ who: 'grace@example.com', role: 'viewer' }] })).status).toBeLessThan(300);
    const opened = await h.call(GRACE, SPROUT_API, 'POST', { space: 'shop', say });
    expect(opened.status).toBe(201);
    const chat = opened.body as unknown as ConversationSummary;
    expect(chat.space).toEqual({ slug: 'shop', name: 'Shop', kept: true });
    expect(await h.t.ctx.db.query('select text from sprout_queue where conversation_id = $1', [chat.id])).toEqual([{ text: say.text }]);
    expect(h.chats.woken).toEqual([chat.id]);
    // The space names the chat, and lets nobody into it.
    expect((await h.call(ADA, `${SPROUT_API}/${chat.id}/history`)).status).toBe(404);
    expect((await h.call(ADA, SPROUT_API)).body['conversations']).toEqual([]);
    // Its agent hears the space's own instructions and is told which space it is in, once.
    expect(await untoldSpace(h.t.ctx.db, chat.id)).toBe('[The person keeps this conversation in the space Shop, /w/shop]');
    await append(h.t.ctx.db, chat.id, [{ kind: 'turn.started', turn: 't1', message: 'm1' } as never]);
    expect(await untoldSpace(h.t.ctx.db, chat.id)).toBeUndefined();
    // Past a limit, the words are not sent and no empty chat is left.
    await h.t.ctx.db.query("insert into ai_user_limits (org_id, user_id, blocked) select org_id, id, true from users where subject = 'grace@example.com'");
    expect((await h.call(GRACE, SPROUT_API, 'POST', { space: 'shop', say })).status).toBe(403);
    expect(await chats()).toBe(1);
  });

  test('the history reads in pages, each naming the next', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    await append(
      h.t.ctx.db,
      c.id,
      Array.from({ length: 620 }, (_, i) => ({ kind: 'titled', title: `t${i}` }) as const),
    );
    const first = await h.call(ADA, `${SPROUT_API}/${c.id}/history`);
    expect((first.body['events'] as ConversationEvent[]).length).toBe(500);
    expect(first.body['more']).toBe(`${SPROUT_API}/${c.id}/history?after=500`);
    const rest = await h.call(ADA, first.body['more'] as string);
    expect((rest.body['events'] as ConversationEvent[]).map((e) => e.seq)).toEqual(Array.from({ length: 120 }, (_, i) => 501 + i));
    expect(rest.body['more']).toBeUndefined();
  });

  test('the initiative sends everything after the place a reader holds, then each new event live, nothing doubled; a reader that comes back starts where it left off', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    await append(h.t.ctx.db, c.id, [
      { kind: 'titled', title: 'one' },
      { kind: 'state', state: 'working' },
      { kind: 'state', state: 'done' },
    ]);
    const res = await h.app.request(`${SPROUT_API}/${c.id}/events`, { headers: { ...ADA, 'last-event-id': '1' } });
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const later = (async () => {
      await Bun.sleep(100);
      await append(h.t.ctx.db, c.id, [{ kind: 'titled', title: 'four' }]);
      await append(h.t.ctx.db, c.id, [{ kind: 'titled', title: 'five' }]);
    })();
    const live = await readStream(res, (es) => es.some((e) => e.seq === 5));
    await later;
    expect(live.ids).toEqual([2, 3, 4, 5]);
    expect(live.events.map((e) => e.seq)).toEqual([2, 3, 4, 5]);
    expect(live.raw).toContain('retry: 1000');
    // Coming back with the place it held, by header or by query.
    const back = await readStream(await h.app.request(`${SPROUT_API}/${c.id}/events`, { headers: { ...ADA, 'last-event-id': '4' } }), (es) => es.length >= 1);
    expect(back.ids).toEqual([5]);
    const fromQuery = await readStream(await h.app.request(`${SPROUT_API}/${c.id}/events?after=3`, { headers: ADA }), (es) => es.length >= 2);
    expect(fromQuery.ids).toEqual([4, 5]);
  });

  test("a person's list initiative says when one of theirs starts", async () => {
    const h = await hub();
    const res = await h.app.request('/api/sprout/events', { headers: ADA });
    const made = (async () => {
      await Bun.sleep(100);
      await h.open(ADA);
    })();
    const got = await readStream(res, (_, raw) => raw.includes('event: conversations'));
    await made;
    expect(got.raw).toContain('event: conversations');
  });

  test('a file is kept under its conversation for its owner alone, a message names it with or without words, and it goes with the conversation', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const upload = async (as: Record<string, string>, id: string, file: File) => {
      const form = new FormData();
      form.set('file', file);
      const res = await h.app.request(`${SPROUT_API}/${id}/attachments`, { method: 'POST', headers: { ...as, origin: h.origin }, body: form });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const kept = await upload(ADA, c.id, new File([png], 'shop.png', { type: 'image/png' }));
    expect(kept.status).toBe(201);
    expect(kept.body).toMatchObject({ name: 'shop.png', mimeType: 'image/png', size: png.length });
    // Another person, a file the model cannot read, and bytes that are not what their type says are refused.
    expect((await upload(GRACE, c.id, new File([png], 'shop.png', { type: 'image/png' }))).status).toBe(404);
    expect((await upload(ADA, c.id, new File(['x'], 'shop.zip', { type: 'application/zip' }))).status).toBe(415);
    expect((await upload(ADA, c.id, new File(['<html>'], 'shop.png', { type: 'image/png' }))).status).toBe(415);
    const url = `${SPROUT_API}/${c.id}/attachments/${kept.body['id']}`;
    const read = await h.app.request(url, { headers: { ...ADA, origin: h.origin } });
    expect([read.status, read.headers.get('content-type'), read.headers.get('x-content-type-options')]).toEqual([200, 'image/png', 'nosniff']);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(png);
    expect((await h.app.request(url, { headers: { ...GRACE, origin: h.origin } })).status).toBe(404);
    const path = `${SPROUT_API}/${c.id}/send`;
    expect((await h.call(ADA, path, 'POST', { type: 'send', text: '', attachments: [kept.body] })).status).toBe(202);
    // A file the conversation does not hold is refused, and so is a message with neither words nor a file.
    expect((await h.call(ADA, path, 'POST', { type: 'send', text: 'and this', attachments: [{ ...kept.body, id: `${'0'.repeat(64)}.png` }] })).status).toBe(409);
    expect((await h.call(ADA, path, 'POST', { type: 'send', text: '', attachments: [] })).status).toBe(400);
    const [queued] = (await h.call(ADA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(queued).toMatchObject({ kind: 'queued', text: '', attachments: [kept.body] });
    expect((await h.call(ADA, `${SPROUT_API}/${c.id}`, 'DELETE')).status).toBe(200);
    expect(await h.t.ctx.blob.list(`sprout/${c.id}/`)).toEqual([]);
  });

  test('a conversation reads whole as Markdown for its owner alone, and one too long for a text file is refused', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    await append(h.t.ctx.db, c.id, [{ kind: 'sent', id: 'm1', text: 'What does the shop charge?' }, { kind: 'text', turn: 't1', block: 0, delta: 'Four coins.' }]);
    const url = `${SPROUT_API}/${c.id}/transcript`;
    const read = await h.app.request(url, { headers: { ...ADA, origin: h.origin } });
    expect([read.status, read.headers.get('content-type')]).toEqual([200, 'text/markdown; charset=utf-8']);
    expect(await read.text()).toContain('## You\n\nWhat does the shop charge?\n\n## Sprout\n\nFour coins.\n');
    expect((await h.app.request(url, { headers: { ...GRACE, origin: h.origin } })).status).toBe(404);
    await append(h.t.ctx.db, c.id, [{ kind: 'text', turn: 't1', block: 0, delta: 'x'.repeat(ATTACHMENT_MAX_BYTES.text) }]);
    expect((await h.app.request(url, { headers: { ...ADA, origin: h.origin } })).status).toBe(413);
  });

  test('a page Sprout drew is served from its call to its owner alone, sandboxed and reaching nothing outside itself', async () => {
    const h = await hub();
    const c = await h.open(ADA);
    await append(h.t.ctx.db, c.id, [
      { kind: 'tool.started', turn: 't1', call: 'h1', name: SHOW_TOOLS.page, input: { html: '<p>Till</p>', title: 'Till' } },
      { kind: 'tool.started', turn: 't1', call: 'r1', name: 'mcp__vantage__vantage_read', input: { html: '<p>Not a page</p>' } },
    ]);
    const read = await h.app.request(pagePath(c.id, 'h1'), { headers: { ...ADA, origin: h.origin } });
    expect([read.status, read.headers.get('content-type'), read.headers.get('content-security-policy')]).toEqual([200, 'text/html; charset=utf-8', PAGE_POLICY]);
    const html = await read.text();
    expect(html.startsWith('<!doctype html><head>')).toBe(true);
    expect(html.endsWith('<p>Till</p>')).toBe(true);
    // Only a page call draws a page, and only its owner reads it.
    expect((await h.app.request(pagePath(c.id, 'r1'), { headers: { ...ADA, origin: h.origin } })).status).toBe(404);
    expect((await h.app.request(pagePath(c.id, 'h1'), { headers: { ...GRACE, origin: h.origin } })).status).toBe(404);
  });

  test('a person renames and deletes their own: one stops its turn first, and all goes at once', async () => {
    const h = await hub();
    const [one, two] = [await h.open(ADA), await h.open(ADA)];
    await h.open(GRACE);
    expect((await h.call(ADA, `${SPROUT_API}/${one.id}`, 'PATCH', { title: 'Orders' })).body).toMatchObject({ title: 'Orders' });
    expect((await h.call(ADA, `${SPROUT_API}/${one.id}`, 'DELETE')).body).toEqual({ deleted: 1 });
    expect(h.chats.controls).toEqual([{ id: one.id, c: { kind: 'stop' } }]);
    expect(((await h.call(ADA, SPROUT_API)).body['conversations'] as ConversationSummary[]).map((x) => x.id)).toEqual([two!.id]);
    expect((await h.call(ADA, SPROUT_API, 'DELETE', {})).body).toEqual({ deleted: 1 });
    expect((await h.call(ADA, SPROUT_API)).body['conversations']).toEqual([]);
    expect(((await h.call(GRACE, SPROUT_API)).body['conversations'] as unknown[]).length).toBe(1);
  });

  test("Sprout's page opens one conversation at its id for its owner alone, and says when the hub holds no credential", async () => {
    const h = await hub();
    const c = await h.open(ADA);
    await h.call(ADA, `${SPROUT_API}/${c.id}`, 'PATCH', { title: 'Draw the shop' });
    const open = await pageModel({ app: h.app }, `${SPROUT_PAGE}/${c.id}`, ADA, 'sprout');
    expect(open.view.conversation).toMatchObject({ id: c.id, title: 'Draw the shop', state: 'done' });
    const asked = { [PAGE_HEADER]: '1' };
    // Its address as text, linked by an agent, leads to it.
    expect((await h.app.request(`/chats/${c.id}`, { headers: { ...ADA, ...asked }, redirect: 'manual' })).headers.get('location')).toBe(`${SPROUT_PAGE}/${c.id}`);
    expect((await h.app.request(`${SPROUT_PAGE}/${c.id}`, { headers: { ...GRACE, ...asked } })).status).toBe(404);
    expect((await h.app.request(SPROUT_PAGE, { headers: asked })).status).toBe(401);
    const off = await hub(false);
    expect((await pageModel({ app: off.app }, SPROUT_PAGE, ADA, 'sprout')).view.configured).toBe(false);
  });

  test('only an admin reads or sets how long conversations are kept', async () => {
    const h = await hub();
    expect((await h.call(GRACE, '/api/sprout/retention')).status).toBe(403);
    expect((await h.call(GRACE, '/api/sprout/retention', 'PUT', { days: 7 })).status).toBe(403);
    expect((await h.call(ADA, '/api/sprout/retention')).body).toEqual({ days: 90, default: 90 });
    expect((await h.call(ADA, '/api/sprout/retention', 'PUT', { days: 0 })).status).toBe(400);
    expect((await h.call(ADA, '/api/sprout/retention', 'PUT', { days: 30 })).body).toEqual({ days: 30 });
    expect((await h.call(ADA, '/api/sprout/retention')).body).toEqual({ days: 30, default: 90 });
  });
});
