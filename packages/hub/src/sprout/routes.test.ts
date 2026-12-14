import { describe, expect, test } from 'bun:test';
import { createLive } from '../live.ts';
import { pageModel, testApp } from '../testing.ts';
import { VIEW_AS_COOKIE } from '../auth/view-as.ts';
import { createToken } from '../auth/tokens.ts';
import { createHubApp } from '../web/app.ts';
import { keepAct } from './acts.ts';
import { ATTACHMENT_MAX_BYTES, pagePath, parseEvent, SHOW_TOOLS, SPROUT_API, SPROUT_MODELS_API, SPROUT_PAGE, type ConversationEvent, type ConversationSummary, type SproutModel } from './contract.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import type { Control, SproutEngine } from './engine.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';
import { PAGE_POLICY } from './page.ts';

const ANA = { 'x-forwarded-user': 'ana@example.com' };
const BEN = { 'x-forwarded-user': 'ben@example.com' };
const CONFIGURED = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' };

/** An engine that only records what the routes hand it. */
function recorder(): SproutEngine & { readonly woken: string[]; readonly controls: { id: string; c: Control }[] } {
  const woken: string[] = [];
  const controls: { id: string; c: Control }[] = [];
  return { woken, controls, wake: async (id) => void woken.push(id), control: async (id, c) => void controls.push({ id, c }), start: async () => undefined, stop: async () => undefined, size: () => 0, load: () => ({ working: 0, warm: 0, slots: 0 }) };
}

const HARBOR: SproutModel = { value: 'harbor-large', name: 'Harbor Large', description: 'The most able', efforts: ['low', 'medium', 'high', 'max'] };

async function hub(env: Record<string, string> = CONFIGURED, models: () => Promise<readonly SproutModel[]> = async () => [HARBOR]) {
  const t = await testApp({ env });
  const engine = recorder();
  const app = createHubApp(t.ctx, { sprout: { engine, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async (as: Record<string, string>, path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...as, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  // Ana signs in first, so she is the hub's admin.
  for (const h of [ANA, BEN]) expect((await call(h, '/api/v1/me')).status).toBe(200);
  const open = async (as: Record<string, string>): Promise<ConversationSummary> => (await call(as, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
  return { t, app, engine, origin, call, open };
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
    const c = await h.open(ANA);
    expect(c).toMatchObject({ title: '', state: 'done', seq: 0 });
    expect(((await h.call(ANA, SPROUT_API)).body['conversations'] as ConversationSummary[]).map((x) => x.id)).toEqual([c.id]);
    expect((await h.call(BEN, SPROUT_API)).body['conversations']).toEqual([]);
    for (const [path, method, body] of [
      [`${SPROUT_API}/${c.id}`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}`, 'PATCH', { title: 'mine now' }],
      [`${SPROUT_API}/${c.id}/history`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}/send`, 'POST', { type: 'send', text: 'hi' }],
      [`${SPROUT_API}/${c.id}/send`, 'POST', { type: 'stop' }],
      [`${SPROUT_API}/${c.id}/events`, 'GET', undefined],
      [`${SPROUT_API}/${c.id}`, 'DELETE', undefined],
    ] as const)
      expect([path, method, (await h.call(BEN, path, method, body)).status]).toEqual([path, method, 404]);
    expect(h.engine.woken).toEqual([]);
    expect(h.engine.controls).toEqual([]);
    expect((await h.call({}, SPROUT_API)).status).toBe(401);
    await h.t.ctx.db.close();
  });

  test("an admin viewing the hub as someone is refused that person's conversations", async () => {
    const h = await hub();
    await h.open(BEN);
    const users = await h.t.ctx.db.query<{ id: string }>("select id from users where subject = 'ben@example.com'");
    const started = await h.app.request('/view-as', { method: 'POST', headers: { ...ANA, origin: h.origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ person: users[0]!.id }).toString() });
    const cookie = started.headers.getSetCookie().find((s) => s.startsWith(`${VIEW_AS_COOKIE}=`))!.split(';')[0]!;
    const res = await h.call({ ...ANA, cookie }, SPROUT_API);
    expect(res.status).toBe(403);
    expect(res.body['error']).toContain('their own');
    await h.t.ctx.db.close();
  });

  test('a message sent now goes ahead of the rest and stops the answer under way, sparing its own turn; a waiting one can be sent now until it is taken', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const path = `${SPROUT_API}/${c.id}/send`;
    const waits = (await h.call(ANA, path, 'POST', { type: 'send', text: 'Draw the shop' })).body['id'] as string;
    const now = await h.call(ANA, path, 'POST', { type: 'send', text: 'No, the dock', now: true });
    expect(now.status).toBe(202);
    const id = now.body['id'] as string;
    expect(await h.t.ctx.db.query<{ id: string }>('select id from sprout_queue where conversation_id = $1 order by ahead nulls last, created_at', [c.id])).toEqual([{ id }, { id: waits }]);
    expect((await h.call(ANA, path, 'POST', { type: 'queue.now', id: waits })).status).toBe(202);
    expect((await h.call(ANA, path, 'POST', { type: 'queue.drop', id: waits })).status).toBe(200);
    expect((await h.call(ANA, path, 'POST', { type: 'queue.now', id: waits })).status).toBe(409);
    expect((await h.call(BEN, path, 'POST', { type: 'queue.now', id })).status).toBe(404);
    expect(h.engine.controls.map((x) => x.c)).toEqual([
      { kind: 'stop', unless: id },
      { kind: 'stop', unless: waits },
    ]);
    expect(h.engine.woken).toEqual([c.id, c.id, c.id]);
    const history = (await h.call(ANA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history.map((e) => e.kind)).toEqual(['queued', 'queued', 'queue.ahead', 'queue.ahead', 'queue.dropped']);
    await h.t.ctx.db.close();
  });

  test('a message sent to the background carries its card, and a card past what the hub offers is refused', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const path = `${SPROUT_API}/${c.id}/send`;
    const { SPROUT_BACKGROUND_USD: usd, SPROUT_BACKGROUND_STEPS: steps } = h.t.ctx.config;
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: 'Sum the year', background: { usd: usd + 1, steps } })).status).toBe(400);
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: 'Sum the year', background: { usd, steps: steps + 1 } })).status).toBe(400);
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: 'Sum the year', background: { usd, steps } })).status).toBe(202);
    const history = (await h.call(ANA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history).toMatchObject([{ kind: 'queued', text: 'Sum the year', background: { usd, steps } }]);
    await h.t.ctx.db.close();
  });

  test('a message waits in the queue and wakes a runner; stops, answers, models, and modes go to the engine; a waiting message can be edited or dropped', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const path = `${SPROUT_API}/${c.id}/send`;
    const sent = await h.call(ANA, path, 'POST', { type: 'send', text: 'Draw the shop', page: { href: '/w/shop', title: 'Shop' }, zone: 'Asia/Tokyo' });
    expect(sent.status).toBe(202);
    // The device's zone goes with the message; one the hub does not know is left out, and the message is kept all the same.
    const odd = await h.call(ANA, path, 'POST', { type: 'send', text: 'And the dock', zone: 'Mars/Olympus' });
    expect(odd.status).toBe(202);
    expect(await h.t.ctx.db.query<{ text: string; zone: string | null }>('select text, zone from sprout_queue where conversation_id = $1 order by created_at', [c.id])).toEqual([{ text: 'Draw the shop', zone: 'Asia/Tokyo' }, { text: 'And the dock', zone: null }]);
    expect((await h.call(ANA, path, 'POST', { type: 'queue.drop', id: odd.body['id'] })).status).toBe(200);
    expect(h.engine.woken).toEqual([c.id, c.id]);
    const id = sent.body['id'] as string;
    expect((await h.call(ANA, path, 'POST', { type: 'queue.edit', id, text: 'Draw the shop, big' })).status).toBe(200);
    expect((await h.call(ANA, path, 'POST', { type: 'queue.drop', id })).status).toBe(200);
    expect((await h.call(ANA, path, 'POST', { type: 'queue.edit', id, text: 'again' })).status).toBe(409);
    // No turn was cut short, so there is nothing to resume.
    expect((await h.call(ANA, path, 'POST', { type: 'resume' })).status).toBe(409);
    expect((await h.call(ANA, path, 'POST', { type: 'stop' })).status).toBe(202);
    expect((await h.call(ANA, path, 'POST', { type: 'stop', force: true })).status).toBe(202);
    expect((await h.call(ANA, path, 'POST', { type: 'answer', ask: 'a1', answer: { answers: { 'Which?': 'North' } } })).status).toBe(202);
    expect((await h.call(ANA, path, 'POST', { type: 'model', model: 'claude-other' })).status).toBe(200);
    expect((await h.call(ANA, path, 'POST', { type: 'mode', mode: 'plan' })).status).toBe(200);
    expect((await h.call(ANA, path, 'POST', { type: 'effort', effort: 'high' })).status).toBe(200);
    expect((await h.call(ANA, path, 'POST', { type: 'effort', effort: 'loud' })).status).toBe(400);
    expect((await h.call(ANA, path, 'POST', { type: 'shout' })).status).toBe(400);
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: '   ' })).status).toBe(400);
    expect(h.engine.controls.map((x) => x.c)).toEqual([{ kind: 'stop' }, { kind: 'stop', force: true }, { kind: 'answer', ask: 'a1', answer: { answers: { 'Which?': 'North' } } }, { kind: 'model', model: 'claude-other' }, { kind: 'mode', mode: 'plan' }, { kind: 'effort', effort: 'high' }]);
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`)).body).toMatchObject({ model: 'claude-other', mode: 'plan', effort: 'high', seq: 8 });
    const history = (await h.call(ANA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history.map((e) => e.kind)).toEqual(['queued', 'queued', 'queue.dropped', 'queue.edited', 'queue.dropped', 'model', 'mode', 'effort']);
    // Back to the model's own level: the summary names none.
    expect((await h.call(ANA, path, 'POST', { type: 'effort', effort: null })).status).toBe(200);
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`)).body['effort']).toBeUndefined();
    await h.t.ctx.db.close();
  });

  test('a person reads the models they may pick, asked of Claude Code once and kept or again on Refresh; one that cannot be read says why', async () => {
    let asked = 0;
    const h = await hub(CONFIGURED, async () => {
      asked++;
      return [HARBOR];
    });
    const first = await h.call(ANA, SPROUT_MODELS_API);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ models: [HARBOR], default: '', reach: { state: 'ready' } });
    await h.call(BEN, SPROUT_MODELS_API);
    expect(asked).toBe(1);
    await h.call(BEN, `${SPROUT_MODELS_API}?fresh=1`);
    expect(asked).toBe(2);
    await h.t.ctx.db.close();
    const down = await hub(CONFIGURED, async () => {
      throw new Error('no answer');
    });
    expect((await down.call(ANA, SPROUT_MODELS_API)).body).toMatchObject({ models: [], default: '', reach: { state: 'error', message: 'no answer' } });
    await down.t.ctx.db.close();
  });

  test('a secret Sprout waits on goes from its card to the sealed store, only from a Platform admin signed in, and Sprout hears only that it was saved', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const path = `${SPROUT_API}/${c.id}/secret`;
    expect((await h.call(ANA, path, 'POST', { ask: 's1', value: 'tok-1' })).status).toBe(409);
    await append(h.t.ctx.db, c.id, [{ kind: 'ask', ask: 's1', turn: 't1', body: { kind: 'secret', name: 'orrery/read', label: 'The read token', reason: 'For the connector.', replaces: false } }]);
    // Ben is no admin, and a token never types a secret for its person.
    const bens = await h.open(BEN);
    await append(h.t.ctx.db, bens.id, [{ kind: 'ask', ask: 's2', turn: 't1', body: { kind: 'secret', name: 'ben/token', label: 'A token', reason: 'For a connector.', replaces: false } }]);
    expect((await h.call(BEN, `${SPROUT_API}/${bens.id}/secret`, 'POST', { ask: 's2', value: 'tok' })).status).toBe(403);
    const { headers } = await h.t.bearer('ana@example.com');
    expect((await h.call(headers, path, 'POST', { ask: 's1', value: 'tok-1' })).status).toBe(403);
    expect((await h.call(ANA, path, 'POST', { ask: 's1', value: 'tok-1' })).status).toBe(202);
    expect(h.engine.controls.at(-1)).toEqual({ id: c.id, c: { kind: 'answer', ask: 's1', answer: { saved: true } } });
    const stored = await h.t.ctx.db.query<{ name: string }>("select name from secrets where name = 'orrery/read'");
    expect(stored).toHaveLength(1);
    // The value is in no event of the conversation, and the answer route cannot claim a save.
    const events = await h.t.ctx.db.query<{ body: unknown }>('select body from sprout_events where conversation_id = $1', [c.id]);
    expect(JSON.stringify(events)).not.toContain('tok-1');
    await h.call(ANA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'answer', ask: 's1', answer: { saved: true } });
    expect(h.engine.controls.at(-1)?.c).toEqual({ kind: 'answer', ask: 's1', answer: {} });
    await h.t.ctx.db.close();
  });

  test("a held act is sent or cancelled by its person's own click, signed in: once, never by a token, never by another person", async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const path = `${SPROUT_API}/${c.id}/send`;
    const ana = (await h.t.ctx.db.query<{ id: string; org_id: string }>("select id, org_id from users where subject = 'ana@example.com'"))[0]!;
    const kept = await keepAct(h.t.ctx.db, { conversationId: c.id, orgId: ana.org_id, userId: ana.id }, { via: 'hub', tool: 'vantage_publish', args: { workspace: 'shop', publication: 'map' }, body: { title: 'Publish the shop map', to: [], lines: [] } });
    const act = kept === 'full' ? '' : kept.id;
    // A token is what an agent holds: it never stands in for the person's click.
    const { plaintext } = await createToken(h.t.ctx.db, { orgId: ana.org_id, userId: ana.id, kind: 'personal', name: 'an agent' });
    const byToken = await h.call({ authorization: `Bearer ${plaintext}` }, path, 'POST', { type: 'act', act, send: true });
    expect([byToken.status, byToken.body['error']]).toEqual([403, 'only the person, signed in, sends or cancels an act that waits for them']);
    expect((await h.call(BEN, path, 'POST', { type: 'act', act, send: true })).status).toBe(404);
    expect((await h.call(ANA, path, 'POST', { type: 'act', act: 'act_none', send: true })).status).toBe(409);
    expect((await h.call(ANA, path, 'POST', { type: 'act', act })).status).toBe(400);
    expect((await h.call(ANA, path, 'POST', { type: 'act', act, send: false })).body).toEqual({ outcome: 'cancelled', text: '' });
    expect((await h.call(ANA, path, 'POST', { type: 'act', act, send: true })).status).toBe(409);
    const history = (await h.call(ANA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(history).toMatchObject([{ kind: 'act.settled', act, outcome: 'cancelled', text: '' }]);
    await h.t.ctx.db.close();
  });

  test('a hub with no model credential takes no messages, and says so in the list', async () => {
    const h = await hub({});
    const c = await h.open(ANA);
    expect((await h.call(ANA, SPROUT_API)).body['configured']).toBe(false);
    const res = await h.call(ANA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'send', text: 'hi' });
    expect(res.status).toBe(409);
    expect(h.engine.woken).toEqual([]);
    await h.t.ctx.db.close();
  });

  test('the history reads in pages, each naming the next', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await append(
      h.t.ctx.db,
      c.id,
      Array.from({ length: 620 }, (_, i) => ({ kind: 'titled', title: `t${i}` }) as const),
    );
    const first = await h.call(ANA, `${SPROUT_API}/${c.id}/history`);
    expect((first.body['events'] as ConversationEvent[]).length).toBe(500);
    expect(first.body['more']).toBe(`${SPROUT_API}/${c.id}/history?after=500`);
    const rest = await h.call(ANA, first.body['more'] as string);
    expect((rest.body['events'] as ConversationEvent[]).map((e) => e.seq)).toEqual(Array.from({ length: 120 }, (_, i) => 501 + i));
    expect(rest.body['more']).toBeUndefined();
    await h.t.ctx.db.close();
  });

  test('the initiative sends everything after the place a reader holds, then each new event live, nothing doubled; a reader that comes back starts where it left off', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await append(h.t.ctx.db, c.id, [
      { kind: 'titled', title: 'one' },
      { kind: 'state', state: 'working' },
      { kind: 'state', state: 'done' },
    ]);
    const res = await h.app.request(`${SPROUT_API}/${c.id}/events`, { headers: { ...ANA, 'last-event-id': '1' } });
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
    const back = await readStream(await h.app.request(`${SPROUT_API}/${c.id}/events`, { headers: { ...ANA, 'last-event-id': '4' } }), (es) => es.length >= 1);
    expect(back.ids).toEqual([5]);
    const fromQuery = await readStream(await h.app.request(`${SPROUT_API}/${c.id}/events?after=3`, { headers: ANA }), (es) => es.length >= 2);
    expect(fromQuery.ids).toEqual([4, 5]);
    await h.t.ctx.db.close();
  });

  test("a person's list initiative says when one of theirs starts", async () => {
    const h = await hub();
    const res = await h.app.request('/api/sprout/events', { headers: ANA });
    const made = (async () => {
      await Bun.sleep(100);
      await h.open(ANA);
    })();
    const got = await readStream(res, (_, raw) => raw.includes('event: conversations'));
    await made;
    expect(got.raw).toContain('event: conversations');
    await h.t.ctx.db.close();
  });

  test('a file is kept under its conversation for its owner alone, a message names it with or without words, and it goes with the conversation', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const upload = async (as: Record<string, string>, id: string, file: File) => {
      const form = new FormData();
      form.set('file', file);
      const res = await h.app.request(`${SPROUT_API}/${id}/attachments`, { method: 'POST', headers: { ...as, origin: h.origin }, body: form });
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    const kept = await upload(ANA, c.id, new File([png], 'shop.png', { type: 'image/png' }));
    expect(kept.status).toBe(201);
    expect(kept.body).toMatchObject({ name: 'shop.png', mimeType: 'image/png', size: png.length });
    // Another person, a file the model cannot read, and bytes that are not what their type says are refused.
    expect((await upload(BEN, c.id, new File([png], 'shop.png', { type: 'image/png' }))).status).toBe(404);
    expect((await upload(ANA, c.id, new File(['x'], 'shop.zip', { type: 'application/zip' }))).status).toBe(415);
    expect((await upload(ANA, c.id, new File(['<html>'], 'shop.png', { type: 'image/png' }))).status).toBe(415);
    const url = `${SPROUT_API}/${c.id}/attachments/${kept.body['id']}`;
    const read = await h.app.request(url, { headers: { ...ANA, origin: h.origin } });
    expect([read.status, read.headers.get('content-type'), read.headers.get('x-content-type-options')]).toEqual([200, 'image/png', 'nosniff']);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(png);
    expect((await h.app.request(url, { headers: { ...BEN, origin: h.origin } })).status).toBe(404);
    const path = `${SPROUT_API}/${c.id}/send`;
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: '', attachments: [kept.body] })).status).toBe(202);
    // A file the conversation does not hold is refused, and so is a message with neither words nor a file.
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: 'and this', attachments: [{ ...kept.body, id: `${'0'.repeat(64)}.png` }] })).status).toBe(409);
    expect((await h.call(ANA, path, 'POST', { type: 'send', text: '', attachments: [] })).status).toBe(400);
    const [queued] = (await h.call(ANA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    expect(queued).toMatchObject({ kind: 'queued', text: '', attachments: [kept.body] });
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`, 'DELETE')).status).toBe(200);
    expect(await h.t.ctx.blob.list(`sprout/${c.id}/`)).toEqual([]);
    await h.t.ctx.db.close();
  });

  test('a conversation reads whole as Markdown for its owner alone, and one too long for a text file is refused', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await append(h.t.ctx.db, c.id, [{ kind: 'sent', id: 'm1', text: 'What does the shop charge?' }, { kind: 'text', turn: 't1', block: 0, delta: 'Four coins.' }]);
    const url = `${SPROUT_API}/${c.id}/transcript`;
    const read = await h.app.request(url, { headers: { ...ANA, origin: h.origin } });
    expect([read.status, read.headers.get('content-type')]).toEqual([200, 'text/markdown; charset=utf-8']);
    expect(await read.text()).toContain('## You\n\nWhat does the shop charge?\n\n## Sprout\n\nFour coins.\n');
    expect((await h.app.request(url, { headers: { ...BEN, origin: h.origin } })).status).toBe(404);
    await append(h.t.ctx.db, c.id, [{ kind: 'text', turn: 't1', block: 0, delta: 'x'.repeat(ATTACHMENT_MAX_BYTES.text) }]);
    expect((await h.app.request(url, { headers: { ...ANA, origin: h.origin } })).status).toBe(413);
    await h.t.ctx.db.close();
  });

  test('a page Sprout drew is served from its call to its owner alone, sandboxed and reaching nothing outside itself', async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await append(h.t.ctx.db, c.id, [
      { kind: 'tool.started', turn: 't1', call: 'h1', name: SHOW_TOOLS.page, input: { html: '<p>Till</p>', title: 'Till' } },
      { kind: 'tool.started', turn: 't1', call: 'r1', name: 'mcp__vantage__vantage_read', input: { html: '<p>Not a page</p>' } },
    ]);
    const read = await h.app.request(pagePath(c.id, 'h1'), { headers: { ...ANA, origin: h.origin } });
    expect([read.status, read.headers.get('content-type'), read.headers.get('content-security-policy')]).toEqual([200, 'text/html; charset=utf-8', PAGE_POLICY]);
    const html = await read.text();
    expect(html.startsWith('<!doctype html><head>')).toBe(true);
    expect(html.endsWith('<p>Till</p>')).toBe(true);
    // Only a page call draws a page, and only its owner reads it.
    expect((await h.app.request(pagePath(c.id, 'r1'), { headers: { ...ANA, origin: h.origin } })).status).toBe(404);
    expect((await h.app.request(pagePath(c.id, 'h1'), { headers: { ...BEN, origin: h.origin } })).status).toBe(404);
    await h.t.ctx.db.close();
  });

  test('a person renames and deletes their own: one stops its turn first, and all goes at once', async () => {
    const h = await hub();
    const [one, two] = [await h.open(ANA), await h.open(ANA)];
    await h.open(BEN);
    expect((await h.call(ANA, `${SPROUT_API}/${one.id}`, 'PATCH', { title: 'Orders' })).body).toMatchObject({ title: 'Orders' });
    expect((await h.call(ANA, `${SPROUT_API}/${one.id}`, 'DELETE')).body).toEqual({ deleted: 1 });
    expect(h.engine.controls).toEqual([{ id: one.id, c: { kind: 'stop' } }]);
    expect(((await h.call(ANA, SPROUT_API)).body['conversations'] as ConversationSummary[]).map((x) => x.id)).toEqual([two!.id]);
    expect((await h.call(ANA, SPROUT_API, 'DELETE', {})).body).toEqual({ deleted: 1 });
    expect((await h.call(ANA, SPROUT_API)).body['conversations']).toEqual([]);
    expect(((await h.call(BEN, SPROUT_API)).body['conversations'] as unknown[]).length).toBe(1);
    await h.t.ctx.db.close();
  });

  test("Sprout's page is the new chat at its address and one conversation at its id, for its owner alone", async () => {
    const h = await hub();
    const c = await h.open(ANA);
    await h.call(ANA, `${SPROUT_API}/${c.id}`, 'PATCH', { title: 'Draw the shop' });
    const fresh = await pageModel({ app: h.app }, SPROUT_PAGE, ANA, 'sprout');
    expect(fresh.title).toBe('Sprout');
    expect(fresh.view).toMatchObject({ kind: 'sprout', configured: true });
    // The page says how conversations are kept: private unless the organization keeps records.
    expect(fresh.view.keeping).toMatch(/^Your conversations are private/);
    const open = await pageModel({ app: h.app }, `${SPROUT_PAGE}/${c.id}`, ANA, 'sprout');
    expect(open.title).toBe('Draw the shop');
    expect(open.view.conversation).toMatchObject({ id: c.id, title: 'Draw the shop', state: 'done' });
    // Opened from no card, it opens over Today.
    expect(fresh.over).toEqual({ label: 'Today', href: '/' });
    expect(open.over).toEqual({ label: 'Today', href: '/' });
    const asked = { [PAGE_HEADER]: '1' };
    expect((await h.app.request(`${SPROUT_PAGE}/${c.id}`, { headers: { ...BEN, ...asked } })).status).toBe(404);
    expect((await h.app.request(SPROUT_PAGE, { headers: asked })).status).toBe(401);
    const off = await hub({});
    expect((await pageModel({ app: off.app }, SPROUT_PAGE, ANA, 'sprout')).view.configured).toBe(false);
    await off.t.ctx.db.close();
    await h.t.ctx.db.close();
  });

  test("a hub that runs Sprout alone shows its use on Model use, with how long it keeps conversations; revisions stay off", async () => {
    const h = await hub();
    await h.call(ANA, '/api/sprout/retention', 'PUT', { days: 30 });
    const view = (await pageModel({ app: h.app }, '/admin/money', ANA, 'admin-money')).view.use;
    expect(view.intro).toStartWith('Anyone may talk to Sprout.');
    expect(view.use?.keep?.days).toBe(30);
    const off = await hub({});
    expect((await pageModel({ app: off.app }, '/admin/money', ANA, 'admin-money')).view.use.use).toBeUndefined();
    await off.t.ctx.db.close();
    await h.t.ctx.db.close();
  });

  test('only an admin reads or sets how long conversations are kept', async () => {
    const h = await hub();
    expect((await h.call(BEN, '/api/sprout/retention')).status).toBe(403);
    expect((await h.call(BEN, '/api/sprout/retention', 'PUT', { days: 7 })).status).toBe(403);
    expect((await h.call(ANA, '/api/sprout/retention')).body).toEqual({ days: 90, default: 90 });
    expect((await h.call(ANA, '/api/sprout/retention', 'PUT', { days: 0 })).status).toBe(400);
    expect((await h.call(ANA, '/api/sprout/retention', 'PUT', { days: 30 })).body).toEqual({ days: 30 });
    expect((await h.call(ANA, '/api/sprout/retention')).body).toEqual({ days: 30, default: 90 });
    await h.t.ctx.db.close();
  });
});
