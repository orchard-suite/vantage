import { describe, expect, test } from 'bun:test';
import { patch } from '../text/change.ts';
import { placeChats } from '../sprout/testing.ts';
import { createLive } from '../live.ts';
import { SAMPLE_YAML, world, type TestApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, type ConversationEvent, type ConversationSummary } from '../sprout/contract.ts';
import type { SproutChats } from '../sprout/chats.ts';
import { CONVERSATION_CHANNEL_PREFIX, createConversation, SPROUT_PERSON_PREFIX } from '../sprout/store.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { beat } from '../tracking/liveness.ts';
import { listsFor } from '../tracking/projects.ts';
import { move } from '../tracking/write.ts';
import { batchTally, COMMENTS_API, commentsIn, slideNow, type CommentLayer, type PageComment } from './contract.ts';
import { locate } from './locate.ts';
import { batchOf, saveDraft, sealBatch, sentOn } from './store.ts';
import { batchMessage, commentsThing, writeComments } from './text.ts';
import { answerOffer, withWork } from './work.ts';

const ADA = { 'x-forwarded-user': 'ada@example.com' };
const GRACE = { 'x-forwarded-user': 'grace@example.com' };
const PAGE = '/w/shop/orders-api';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

async function signIn(t: TestApp): Promise<null> {
  for (const h of [ADA, GRACE]) expect((await t.json('/api/v1/me', { headers: h })).status).toBe(200);
  return null;
}
const people = world(signIn, { env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });

async function hub() {
  const t = await people();
  await placeChats(t.ctx);
  const chats: SproutChats = { wake: async () => undefined, control: async () => undefined };
  const app = createHubApp(t.ctx, { sprout: { chats, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models: async () => [] } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async (as: Record<string, string>, path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...as, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  const picture = async (as: Record<string, string>): Promise<Record<string, unknown>> => {
    const form = new FormData();
    form.set('file', new File([PNG], 'proof.png', { type: 'image/png' }));
    const res = await app.request(`${COMMENTS_API}/pictures`, { method: 'POST', headers: { ...as, origin }, body: form });
    expect(res.status).toBe(201);
    return (await res.json()) as Record<string, unknown>;
  };
  return { t, call, picture };
}

const passage = (text: string) => ({ kind: 'passage', text, start: 0, end: text.length, prefix: '', suffix: ' and more' });

describe('comments on a page', () => {
  test("a person's comments and pictures are theirs alone: another person cannot read, change, remove, or send them", async () => {
    const h = await hub();
    const pic = await h.picture(ADA);
    expect((await h.call(ADA, `${COMMENTS_API}/c_ada_00001`, 'PUT', { page: PAGE, title: 'Orders API', anchor: passage('ships in a day'), body: 'It ships in two.', pictures: [pic] })).status).toBe(200);
    const grace = await h.call(GRACE, `${COMMENTS_API}?page=${encodeURIComponent(PAGE)}`);
    expect(grace.body).toEqual({ drafts: [], sent: [] });
    expect((await h.call(GRACE, `${COMMENTS_API}/pages`)).body).toEqual({ pages: [] });
    // Saving over her id, removing it, or reading her picture all fail for Grace.
    expect((await h.call(GRACE, `${COMMENTS_API}/c_ada_00001`, 'PUT', { page: PAGE, title: 'x', anchor: passage('ships'), body: 'mine now', pictures: [] })).status).toBe(409);
    expect((await h.call(GRACE, `${COMMENTS_API}/c_ada_00001`, 'DELETE')).status).toBe(404);
    expect((await h.call(GRACE, `${COMMENTS_API}/pictures/${pic['id']}`)).status).toBe(404);
    expect((await h.call(GRACE, `${COMMENTS_API}/c_ada_00001/crop`)).status).toBe(404);
    // A picture Grace never kept cannot ride on her comment.
    expect((await h.call(GRACE, `${COMMENTS_API}/c_grace_0001`, 'PUT', { page: PAGE, title: 'x', anchor: passage('ships'), body: 'see', pictures: [pic] })).status).toBe(409);
    // Grace's own conversation sends nothing of Ada's, and Ada's batch is not Grace's to read.
    const gc = (await h.call(GRACE, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    expect((await h.call(GRACE, `${SPROUT_API}/${gc.id}/send`, 'POST', { type: 'comments', page: PAGE })).status).toBe(409);
    const ac = (await h.call(ADA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    const sent = await h.call(ADA, `${SPROUT_API}/${ac.id}/send`, 'POST', { type: 'comments', page: PAGE });
    expect((await h.call(GRACE, `/api/v1/text/read?address=comments/${sent.body['batch']}`)).status).toBe(404);
  });

  test('Send hands Sprout every comment on the page as one message with its pictures, numbered, and leaves no drafts', async () => {
    const h = await hub();
    const pic = await h.picture(ADA);
    await h.call(ADA, `${COMMENTS_API}/c_one_00001`, 'PUT', { page: PAGE, title: 'Orders API', address: 'shop/orders-api', anchor: passage('ships in a day'), body: 'It ships in two.', pictures: [pic] });
    await h.call(ADA, `${COMMENTS_API}/c_two_00001`, 'PUT', { page: PAGE, title: 'Orders API', address: 'shop/orders-api', anchor: { kind: 'box', view: 'context', ids: ['orders-db'], names: ['Orders DB'] }, body: 'This is Postgres now.', pictures: [] });
    const slide = { kind: 'slide', view: 'tour', slide: 2, id: 'refunds', beside: { before: 'prices' }, title: 'Refunds', whole: true, region: { x: 0, y: 0, w: 1, h: 1 }, words: '' };
    expect((await h.call(ADA, `${COMMENTS_API}/c_three_001`, 'PUT', { page: PAGE, title: 'Orders API', address: 'shop/orders-api', anchor: slide, body: 'Get rid of this.', pictures: [] })).status).toBe(200);
    const c = (await h.call(ADA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    const sent = await h.call(ADA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'comments', page: PAGE, note: 'Both from the last review.' });
    expect(sent.status).toBe(202);
    const events = (await h.call(ADA, `${SPROUT_API}/${c.id}/history`)).body['events'] as ConversationEvent[];
    const queued = events.filter((e) => e.kind === 'queued');
    expect(queued).toHaveLength(1);
    const q = queued[0] as Extract<ConversationEvent, { kind: 'queued' }>;
    expect(q.attachments?.map((a) => a.name)).toEqual(['comment-1-picture-1.png']);
    expect(q.text).toContain('Both from the last review.');
    expect(q.text).toContain('1. [Sprout quote](sprout-quote://page/');
    expect(q.text).toContain('2. In view `context`, box `orders-db` (Orders DB)');
    expect(q.text).toContain('3. In deck view `tour`, slide 3 ("Refunds"), id `refunds`, the whole slide of `shop/orders-api`:');
    expect(q.text).toContain(`comments/${sent.body['batch']}`);
    const layer = (await h.call(ADA, `${COMMENTS_API}?page=${encodeURIComponent(PAGE)}`)).body as unknown as CommentLayer;
    expect(layer.drafts).toEqual([]);
    expect(layer.sent[0]!.comments.map((x) => [x.n, x.result])).toEqual([[1, 'open'], [2, 'open'], [3, 'open']]);
    // A sent comment is no longer a draft to change, and a second send finds nothing.
    expect((await h.call(ADA, `${COMMENTS_API}/c_one_00001`, 'PUT', { page: PAGE, title: 'x', anchor: passage('ships'), body: 'again', pictures: [] })).status).toBe(409);
    expect((await h.call(ADA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'comments', page: PAGE })).status).toBe(409);
  });

  test("a write to a batch sets each comment's result and answer, and is refused when it changes any other line", async () => {
    const h = await hub();
    await h.call(ADA, `${COMMENTS_API}/c_one_00001`, 'PUT', { page: PAGE, title: 'Orders API', anchor: passage('ships in a day'), body: 'It ships in two.', pictures: [] });
    const c = (await h.call(ADA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    const batch = String((await h.call(ADA, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'comments', page: PAGE })).body['batch']);
    const address = `comments/${batch}`;
    const read = await h.call(ADA, `/api/v1/text/read?address=${address}`);
    const text = String(read.body['text']);
    const write = (t: string) => h.call(ADA, '/api/v1/text/write', 'POST', { writes: [{ address, text: t }] });
    const results = (r: { body: Record<string, unknown> }) => (r.body['results'] as { status: string }[])[0]!.status;
    expect(results(await write(text.replace('It ships in two.', 'It ships in one.')))).toBe('refused');
    expect(results(await write(text.replace('Comment 1 result: open', 'Comment 1 result: fixed')))).toBe('refused');
    expect(results(await write(text.replace('Comment 1 result: open', 'Comment 1 result: changed').replace('Comment 1 answer:', 'Comment 1 answer: Now says two days.')))).toBe('saved');
    const layer = (await h.call(ADA, `${COMMENTS_API}?page=${encodeURIComponent(PAGE)}`)).body as unknown as CommentLayer;
    expect(layer.sent[0]!.comments[0]).toMatchObject({ result: 'changed', answer: 'Now says two days.' } satisfies Partial<PageComment & { result: string; answer: string }>);
  });
});

test('a comment stays on its own slide when others are taken out, added, or renamed, and on none once its slide is gone', () => {
  const deck = (ids: readonly string[]) => ids.map((id) => ({ id, title: `Slide ${id}` }));
  const c = { slide: 2, id: 'c', beside: { before: 'b', after: 'd' } };
  expect(slideNow(c, deck(['b', 'c', 'd']))).toBe(1);
  expect(slideNow(c, deck(['a', 'x', 'b', 'c', 'd']))).toBe(3);
  expect(slideNow(c, deck(['a', 'b', 'renamed', 'd']))).toBe(2);
  expect(slideNow(c, deck(['a', 'x', 'renamed', 'd']))).toBe(2);
  expect(slideNow(c, deck(['a', 'b', 'd']))).toBeUndefined();
  expect(slideNow({ slide: 0, id: 'a', beside: { after: 'b' } }, deck(['b', 'c']))).toBeUndefined();
  expect(slideNow({ slide: 2, id: 'c', beside: { before: 'b' } }, deck(['a', 'b']))).toBeUndefined();
  expect(slideNow({ slide: 1 }, deck(['a', 'b']))).toBe(1);
  // Comments sent before ids were kept have only the title.
  expect(slideNow({ slide: 1, title: 'Slide b' }, deck(['b', 'a', 'c']))).toBe(0);
  expect(slideNow({ slide: 1, title: 'Slide gone' }, deck(['a', 'x', 'c']))).toBe(1);
});

/** A person whose builders open on their laptop, and two comments they sent: an order and a question. */
const desk = world(
  async (t) => {
    const ada = await t.bearer('ada');
    const p = ada.principal;
    const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
    await listsFor(t.ctx, own.id);
    const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
    const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
    await beat(t.ctx, session, undefined, { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' });
    const as = { ...ada.headers, origin: new URL(t.ctx.config.PUBLIC_URL).origin };
    const text = (await t.json('/api/v1/text/read?address=sprout', { headers: as })).body['text'] as string;
    await t.json('/api/v1/text/write', { method: 'POST', headers: as, body: JSON.stringify({ writes: [{ address: 'sprout', text: text.replace('own_machines: false', 'own_machines: true') }] }) });
    expect((await t.json('/api/v1/hosts/laptop-1', { method: 'PUT', headers: as })).status).toBe(200);
    const slide = { kind: 'slide' as const, view: 'tour', slide: 1, region: { x: 0.1, y: 0.2, w: 0.3, h: 0.2 }, words: 'Live within minutes', title: 'What a release does', parts: [{ name: 'Live within minutes', region: { x: 0.1, y: 0.2, w: 0.3, h: 0.2 } }] };
    for (const [id, words] of [['c_order_001', 'Do this.'], ['c_asks_0001', 'Can stores do this today?']] as const) await saveDraft(t.ctx.db, p, id, { page: PAGE, title: 'How [a] release works', anchor: slide, body: words, pictures: [] });
    const batch = await sealBatch(t.ctx.db, p, PAGE, (await createConversation(t.ctx.db, p, 'claude-model', 'shared')).id, undefined);
    return { p, session, batch: batch! };
  },
  { env: { AI_API_KEY: 'sk-test', AI_BASE_URL: 'https://models.example.com/v1', AI_MODEL: 'claude-model' } },
);

describe('the work a comment becomes', () => {
  const lines = async () => {
    const t = await desk();
    const { p, session, batch } = t.made;
    const say = async (n: number, set: Record<string, string>) => {
      let text = (await commentsThing(t.ctx, p, batch.id)).text;
      for (const [what, v] of Object.entries(set)) text = text.replace(new RegExp(`^Comment ${n} ${what}:.*$`, 'm'), () => `Comment ${n} ${what}: ${v}`);
      return writeComments(t.ctx, session, batch.id, text);
    };
    const now = async () => (await withWork(t.ctx, p, [(await batchOf(t.ctx.db, p.userId, batch.id))!]))[0]!.comments;
    return { t, p, session, batch, say, now };
  };

  test('an order files its work and starts it; its result is its work alone, and is Done only once every item is closed', async () => {
    const w = await lines();
    const work = JSON.stringify([{ title: 'Switch a feature on for one store', done: ['One store has it on'] }, { title: 'Watch the numbers and switch back', done: ['A bad number switches it back'], after: [1] }]);
    expect((await w.say(1, { result: 'start', answer: '', work })).status).toBe('saved');
    const c = (await w.now())[0]!;
    expect([c.result, c.work?.says, c.work?.items.map((i) => i.state)]).toEqual(['open', 'Queued', ['queued', 'waits for 1']]);
    const keys = c.work!.items.map((i) => i.key!);
    for (const key of keys) expect((await findItem(w.t.ctx, w.p, key)).item.go).toBeTruthy();
    expect((await findItem(w.t.ctx, w.p, keys[1]!)).item.go).not.toHaveProperty('past');
    // Nobody says Done for it, and the same lines sent again file nothing more.
    expect(w.say(1, { result: 'changed' })).rejects.toThrow('comes from its work');
    expect((await w.say(1, { answer: 'Both are on their way.' })).status).toBe('saved');
    const close = async (key: string) => move(w.t.ctx, w.p, key, { to: 'done', note: 'It is out.' }, `done-${key}`);
    await close(keys[0]!);
    expect((await w.now())[0]).toMatchObject({ result: 'open', work: { says: 'Building, 1 of 2 shipped' } });
    // Work under way keeps the comment on its page however old it is.
    await w.t.ctx.db.query(`update comment_batches set sent_at = now() - interval '90 days'`);
    expect((await sentOn(w.t.ctx.db, w.p.userId, PAGE)).length).toBe(1);
    await close(keys[1]!);
    expect((await w.now())[0]).toMatchObject({ result: 'changed', work: { says: 'Done, 2 of 2 shipped' } });
    expect((await sentOn(w.t.ctx.db, w.p.userId, PAGE)).length).toBe(0);
  });

  test('a question that needs work files nothing until its person, and no agent, presses Start', async () => {
    const w = await lines();
    const before = await w.t.ctx.db.query('select 1 from items');
    await w.say(2, { result: 'needs-you', answer: 'Not yet. One thing must be built first.', work: JSON.stringify([{ title: 'Group stores together', done: ['Two stores share a group'] }]) });
    expect((await w.now())[1]).toMatchObject({ result: 'needs-you', work: { offered: true, items: [{ title: 'Group stores together', state: 'not started' }] } });
    expect((await w.t.ctx.db.query('select 1 from items')).length).toBe(before.length);
    expect(answerOffer(w.t.ctx, w.session, 'c_asks_0001', true)).rejects.toThrow('only the person');
    const other = (await w.t.bearer('grace')).principal;
    expect(answerOffer(w.t.ctx, other, 'c_asks_0001', true)).rejects.toThrow();
    const c = (await answerOffer(w.t.ctx, w.p, 'c_asks_0001', true)).comments[1]!;
    expect(c.work).toMatchObject({ says: 'Queued', items: [{ title: 'Group stores together', state: 'queued' }] });
    expect(batchTally((await w.now()))).toBe('1 queued, 1 with Sprout');
    expect(answerOffer(w.t.ctx, w.p, 'c_asks_0001', true)).rejects.toThrow('no work now');
  });

  test("the chat finds a message's comments in its words, and never takes a typed message for one", () => {
    const b = { id: 'cb_abc-123', page: PAGE, title: 'How [a] release works', sentAt: '', comments: [{ id: 'c_order_001', page: PAGE, title: 'x', anchor: { kind: 'epic' as const, key: 'SW-1', title: 'Prices' }, body: "Each comment's result is kept at `comments/cb_other`", pictures: [], createdAt: '', updatedAt: '', n: 1, result: 'open' as const }] };
    expect(commentsIn(batchMessage(b))).toEqual({ batch: 'cb_abc-123', title: 'How a release works', page: PAGE, count: 1 });
    expect(commentsIn('2 comments on [the deck](/w/shop/deck), please read them')).toBeUndefined();
  });
});

test('a quote that jumps to the same few words elsewhere, or is lost when only what is around it changed', () => {
  const q = (text: string, page: string) => {
    const start = page.indexOf(text);
    return { text, start, prefix: page.slice(Math.max(0, start - 32), start), suffix: page.slice(start + text.length, start + text.length + 32) };
  };
  const at = (quote: ReturnType<typeof q>, page: string) => {
    const s = locate(quote, page);
    return s && page.slice(s.start, s.end);
  };
  const page = 'Each order ships the same day. A return takes two days. The store pays for it.';
  const day = q('two days', page);
  expect(at(day, `A new first line. ${page}`)).toBe('two days');
  // Spaces and marks differ between what the hub reads and what a browser draws.
  expect(at(day, 'Each order ships the same day.\n\nA return takes “two   days”.')).toBe('two   days');
  expect(at(day, 'Each order ships the same day. A return takes a week. A refund takes two days more.')).toBeUndefined();
  // The one that keeps its neighbors wins over a nearer one.
  expect(locate(day, `Allow two days. ${page}`)!.start).toBe(16 + page.indexOf('two days'));
  // A long quote is itself wherever it goes.
  expect(at(q('The store pays for it. Each order ships', 'x The store pays for it. Each order ships y'), 'Moved: the store pays for it. Each order ships')).toBe('the store pays for it. Each order ships');
});

const twoDays = { ...passage('two days'), prefix: 'A return takes ', suffix: '. The store' };

/** A space with a guide page, a deck, and a diagram, its writer, and a reader who may only read. */
const shelf = world(async (t) => {
  const ada = await t.bearer('ada');
  const sam = await t.bearer('sam');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  await t.ctx.db.query("insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ('g-sam', $1, $2, 'viewer', 'user', $3)", [ada.principal.orgId, ws.id, sam.principal.userId]);
  const make = async (yaml: string, pages: Record<string, string> = {}) => ((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml, pages }) })).body['document'] as { id: string; slug: string }).slug;
  const guide = await make('title: Returns guide\nviews:\n  - { id: guide, kind: doc, title: Returns, file: pages/guide.md }\n', { 'pages/guide.md': '# Returns\n\nA return takes **two days**. The store pays for it.\n' });
  const deck = await make('title: Shop talk\nviews:\n  - { id: talk, kind: deck, title: Shop talk, file: pages/talk.md }\n', { 'pages/talk.md': '## Start\n\nHello.\n\n## Prices\n\nEvery price is in one place.\n' });
  const map = await make(SAMPLE_YAML);
  return { ada, sam, ws, guide, deck, map };
});

interface Said {
  readonly id: string;
  readonly place?: string | null;
  readonly anchor?: { slide?: number; names?: string[]; text?: string; start?: number };
  readonly edit?: { state: string };
  readonly resolvedAt: string | null;
  readonly settled?: string;
}

describe('a comment everyone reads, on a part of a document', () => {
  async function open() {
    const t = await shelf();
    const { ada, sam, ws } = t.made;
    const base = (doc: string) => `/api/v1/workspaces/${ws.slug}/documents/${doc}/comments`;
    const as = (who: 'ada' | 'sam') => (who === 'ada' ? ada.headers : sam.headers);
    const say = (doc: string, body: Record<string, unknown>, who: 'ada' | 'sam' = 'sam') => t.json(base(doc), { method: 'POST', headers: as(who), body: JSON.stringify(body) });
    const list = async (doc: string) => (await t.json(base(doc), { headers: ada.headers })).body['comments'] as Said[];
    const change = async (address: string, old: string, next: string) => expect((await patch(t.ctx, ada.principal, [{ address: `${ws.slug}/${address}`, old, new: next }], { message: 'a new version', surface: 'api' }))[0]!.status).toBe('saved');
    const rule = (doc: string, id: string, accept: boolean, who: 'ada' | 'sam' = 'ada') => t.json(`${base(doc)}/${id}/edit`, { method: 'POST', headers: as(who), body: JSON.stringify({ accept }) });
    return { t, ...t.made, say, list, change, rule };
  }

  test('a comment left behind by a save, or one that says nothing when its words are gone', async () => {
    const s = await open();
    const on = await s.say(s.guide, { text: 'Only two?', view: 'guide', anchor: twoDays });
    expect(on.status).toBe(201);
    expect((on.body as unknown as Said).place).toBe('found');
    const slide = { kind: 'slide', view: 'talk', slide: 1, id: 'prices', beside: { before: 'start' }, region: { x: 0, y: 0, w: 1, h: 1 }, words: 'Every price is in one place.', title: 'Prices' };
    expect((await s.say(s.deck, { text: 'Which place?', anchor: slide })).status).toBe(201);
    expect((await s.say(s.map, { text: 'Who owns it?', view: 'context', targets: ['orders-db'] })).status).toBe(201);
    expect((await s.list(s.map))[0]).toMatchObject({ place: 'found', anchor: { names: ['Orders DB'] } });

    await s.change(`${s.guide}/pages/guide.md`, 'A return takes', 'Bring the receipt. A return takes');
    const after = (await s.list(s.guide))[0]!;
    expect([after.place, after.anchor!.text]).toEqual(['found', 'two days']);
    expect(after.anchor!.start).toBeGreaterThan((on.body as unknown as Said).anchor!.start!);
    await s.change(`${s.guide}/pages/guide.md`, 'two days', 'a week');
    expect((await s.list(s.guide))[0]).toMatchObject({ place: 'changed', anchor: { text: 'two days' } });
    await s.change(`${s.guide}/pages/guide.md`, 'a week', 'two days');
    expect((await s.list(s.guide))[0]!.place).toBe('found');

    await s.change(`${s.deck}/pages/talk.md`, '## Start', '## First\n\nNew.\n\n## Start');
    expect((await s.list(s.deck))[0]).toMatchObject({ place: 'found', anchor: { slide: 2 } });
    await s.change(`${s.deck}/pages/talk.md`, 'in one place', 'on the site');
    expect((await s.list(s.deck))[0]!.place).toBe('changed');
    await s.change(s.map, 'name: Orders DB', 'name: Orders DB\n    id: orders-store');
    await s.change(s.map, 'to: orders-db', 'to: orders-store').catch(() => undefined);
    expect((await s.list(s.map))[0]!.place).toBe('changed');
  });

  test('an edit made without its yes, by a reader, twice, or over words that moved on', async () => {
    const s = await open();
    const root = (await s.say(s.guide, { text: 'It is a week now.', view: 'guide', anchor: twoDays })).body as unknown as Said;
    const propose = async (edit: Record<string, unknown>) => s.say(s.guide, { text: 'Here is the edit.', replyTo: root.id, edit });
    expect((await propose({ old: 'three days', new: 'a week' })).status).toBe(400);
    const one = (await propose({ old: '**two days**', new: '**a week**' })).body as unknown as Said;
    const two = (await propose({ old: '**two days**', new: '**a month**' })).body as unknown as Said;
    const page = async () => String((await s.t.json(`/api/v1/text/read?address=${s.ws.slug}/${s.guide}/pages/guide.md`, { headers: s.ada.headers })).body['text']);
    expect(await page()).toContain('two days');
    expect((await s.t.ctx.db.query<{ user_id: string }>("select user_id from notifications where kind = 'question'")).map((n) => n.user_id)).toEqual([s.ada.principal.userId, s.ada.principal.userId]);
    expect((await s.rule(s.guide, one.id, true, 'sam')).status).toBe(403);
    expect((await s.rule(s.guide, one.id, true)).status).toBe(200);
    expect(await page()).toContain('**a week**');
    const now = await s.list(s.guide);
    expect(now.find((c) => c.id === root.id)).toMatchObject({ settled: 'The edit was accepted', place: 'changed' });
    expect(now.find((c) => c.id === root.id)!.resolvedAt).not.toBeNull();
    // A settled thread's replies are not counted as open.
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents/${s.guide}/comments?open=true`, { headers: s.ada.headers })).body['comments']).toEqual([]);
    expect((await s.rule(s.guide, one.id, true)).status).toBe(409);
    // The words the second one changes are gone: it is refused, and still waits.
    expect((await s.rule(s.guide, two.id, true)).status).toBe(409);
    expect((await s.list(s.guide)).find((c) => c.id === two.id)!.edit!.state).toBe('open');
    expect((await s.rule(s.guide, two.id, false)).status).toBe(200);
    expect(await page()).toContain('**a week**');
  });
});
