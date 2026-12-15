import { describe, expect, test } from 'bun:test';
import { createLive } from '../live.ts';
import { world, type TestApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, type ConversationEvent, type ConversationSummary } from '../sprout/contract.ts';
import type { SproutEngine } from '../sprout/engine.ts';
import { CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from '../sprout/store.ts';
import { COMMENTS_API, type CommentLayer, type PageComment } from './contract.ts';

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
  const engine: SproutEngine = { wake: async () => undefined, control: async () => undefined, start: async () => undefined, stop: async () => undefined, size: () => 0, load: () => ({ working: 0, warm: 0, slots: 0 }) };
  const app = createHubApp(t.ctx, { sprout: { engine, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models: async () => [] } });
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
    expect(q.text).toContain(`comments/${sent.body['batch']}`);
    const layer = (await h.call(ADA, `${COMMENTS_API}?page=${encodeURIComponent(PAGE)}`)).body as unknown as CommentLayer;
    expect(layer.drafts).toEqual([]);
    expect(layer.sent[0]!.comments.map((x) => [x.n, x.result])).toEqual([[1, 'open'], [2, 'open']]);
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
