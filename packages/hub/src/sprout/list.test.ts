import { describe, expect, test } from 'bun:test';
import { placeChats } from './testing.ts';
import { createLive } from '../live.ts';
import { bare } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { forkPath, SPROUT_API, SPROUT_SEARCH_API, type ConversationMatch, type ConversationSummary, type EventBody } from './contract.ts';
import type { SproutChats } from './chats.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, listConversations, SPROUT_PERSON_PREFIX } from './store.ts';

const ANA = { 'x-forwarded-user': 'ana@example.com' };
const BEN = { 'x-forwarded-user': 'ben@example.com' };

const idle: SproutChats = { wake: async () => undefined, control: async () => undefined };

async function hub() {
  const t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
  await placeChats(t.ctx);
  const app = createHubApp(t.ctx, { sprout: { chats: idle, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models: async () => [] } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async <T = Record<string, unknown>>(as: Record<string, string>, path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: T }> => {
    const res = await app.request(path, { method, headers: { ...as, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as T };
  };
  for (const h of [ANA, BEN]) expect((await call(h, '/api/v1/me')).status).toBe(200);
  const start = async (): Promise<ConversationSummary> => (await call<ConversationSummary>(ANA, SPROUT_API, 'POST', {})).body;
  const change = (as: Record<string, string>, id: string, body: unknown) => call<ConversationSummary>(as, `${SPROUT_API}/${id}`, 'PATCH', body);
  return { t, call, start, change };
}

const answered = (id: string, turn: string, words: string): EventBody[] => [
  { kind: 'sent', id, text: `Tell me about the ${id}` },
  { kind: 'turn.started', turn, model: 'harbor-large' },
  { kind: 'text', turn, block: 0, delta: words.slice(0, 10) },
  { kind: 'text', turn, block: 0, delta: words.slice(10) },
  { kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, point: `p-${turn}` },
];

describe("a conversation's place in the list", () => {
  test('pinned, placed among the pins, moved among the rest, and unpinned', async () => {
    const h = await hub();
    const c = await h.start();
    const pinned = await h.change(ANA, c.id, { pinned: true, pinKey: 'n' });
    expect(pinned.status).toBe(200);
    expect(pinned.body.pinnedAt).toBeString();
    expect(pinned.body.pinKey).toBe('n');
    expect((await h.change(ANA, c.id, { activeKey: '0bbn' })).body.activeKey).toBe('0bbn');
    const unpinned = (await h.change(ANA, c.id, { pinned: false })).body;
    expect(unpinned.pinnedAt).toBeUndefined();
    expect(unpinned.pinKey).toBeUndefined();
    // A key that ends in the lowest letter leaves no room above it.
    expect((await h.change(ANA, c.id, { pinned: true, pinKey: 'ba' })).status).toBe(400);
    expect((await h.change(ANA, c.id, { pinned: false, pinKey: 'n' })).status).toBe(400);
    expect((await h.change(ANA, c.id, {})).status).toBe(400);
  });

  test('settled, then brought back by a new message, from the time it came back', async () => {
    const h = await hub();
    const c = await h.start();
    const settled = (await h.change(ANA, c.id, { settled: true })).body;
    expect(settled.settledAt).toBeString();
    await append(h.t.ctx.db, c.id, [{ kind: 'sent', id: 'm1', text: 'One more thing' }]);
    const back = (await h.call<ConversationSummary>(ANA, `${SPROUT_API}/${c.id}`)).body;
    expect(back.settledAt).toBeUndefined();
    expect(back.unsettledAt).toBeString();
    expect(back.sentAt).toBeString();
  });

  test('a long settled shelf never pushes a conversation not settled out of the list', async () => {
    const h = await hub();
    const kept = await h.start();
    const settled = [await h.start(), await h.start()];
    for (const c of settled) expect((await h.change(ANA, c.id, { settled: true })).status).toBe(200);
    const [owner] = await h.t.ctx.db.query<{ orgId: string; userId: string }>('select org_id as "orgId", user_id as "userId" from sprout_conversations where id = $1', [kept.id]);
    expect((await listConversations(h.t.ctx.db, owner!, 1)).map((r) => r.id)).toEqual([kept.id]);
  });

  test('snoozed only until a time ahead, and woken by hand', async () => {
    const h = await hub();
    const c = await h.start();
    expect((await h.change(ANA, c.id, { snoozedUntil: '2001-01-01T00:00:00.000Z' })).status).toBe(400);
    const until = new Date(Date.now() + 3_600_000).toISOString();
    const snoozed = (await h.change(ANA, c.id, { snoozedUntil: until })).body;
    expect(snoozed.snoozedUntil).toBe(until);
    expect(snoozed.snoozedAt).toBeString();
    const woken = (await h.change(ANA, c.id, { snoozedUntil: null })).body;
    expect(woken.snoozedUntil).toBeUndefined();
    expect(woken.snoozedAt).toBeUndefined();
  });

  test("seen now, or unread again: seen up to just before Sprout's last answer", async () => {
    const h = await hub();
    const c = await h.start();
    await append(h.t.ctx.db, c.id, answered('m1', 't1', 'The harbor opens at six.'));
    const seen = (await h.change(ANA, c.id, { visited: 'now' })).body;
    expect(seen.endedAt).toBeString();
    expect(Date.parse(seen.visitedAt!)).toBeGreaterThanOrEqual(Date.parse(seen.endedAt!));
    const unread = (await h.change(ANA, c.id, { visited: 'unread' })).body;
    expect(Date.parse(unread.visitedAt!)).toBe(Date.parse(unread.endedAt!) - 1);
  });

  test('the list names the exact model a conversation last ran on, and a turn that says none does not lose it', async () => {
    const h = await hub();
    const c = await h.start();
    expect(c.ran).toBeUndefined();
    const lost = answered('m2', 't2', 'The harbor opens at nine.').map((b) => (b.kind === 'turn.started' || b.kind === 'turn.ended' ? { ...b, model: '' } : b));
    await append(h.t.ctx.db, c.id, [...answered('m1', 't1', 'The shop sells lanterns.'), ...lost]);
    expect((await h.call<{ conversations: ConversationSummary[] }>(ANA, SPROUT_API)).body.conversations.map((x) => x.ran)).toEqual(['harbor-large']);
  });

  test("one person cannot move another's conversation, and the title still changes as an event", async () => {
    const h = await hub();
    const c = await h.start();
    expect((await h.change(BEN, c.id, { pinned: true })).status).toBe(404);
    const renamed = (await h.change(ANA, c.id, { title: 'The till', settled: true })).body;
    expect(renamed.title).toBe('The till');
    expect(renamed.settledAt).toBeString();
  });

  test('a fork names the conversation it came from, and a side chat is marked as one', async () => {
    const h = await hub();
    const c = await h.start();
    await append(h.t.ctx.db, c.id, [{ kind: 'titled', title: 'Shop' }, ...answered('m1', 't1', 'The shop sells lanterns.')]);
    await h.t.ctx.db.query("update sprout_hosted set session = 'harbor-session' where conversation_id = $1", [c.id]);
    const fork = (await h.call<ConversationSummary>(ANA, forkPath(c.id), 'POST', { turn: 't1' })).body;
    expect(fork.forkedFrom).toBe(c.id);
    expect(fork.side).toBeUndefined();
    const side = (await h.call<ConversationSummary>(ANA, forkPath(c.id), 'POST', { turn: 't1', side: true })).body;
    expect(side.forkedFrom).toBe(c.id);
    expect(side.side).toBe(true);
    expect(side.title).toBe('Side chat');
    // A copy stands in the space its source does.
    const slug = (await h.call<{ workspaces: { slug: string }[] }>(ANA, '/api/v1/workspaces')).body.workspaces[0]!.slug;
    await h.change(ANA, c.id, { space: slug });
    expect((await h.call<ConversationSummary>(ANA, forkPath(c.id), 'POST', { turn: 't1' })).body.space?.slug).toBe(slug);
    // Deleting the source leaves its forks, with no link.
    expect((await h.call(ANA, `${SPROUT_API}/${c.id}`, 'DELETE')).status).toBe(200);
    expect((await h.call<ConversationSummary>(ANA, `${SPROUT_API}/${fork.id}`)).body.forkedFrom).toBeUndefined();
  });
});

describe('finding conversations by what was said in them', () => {
  test("every word, in the person's messages and in Sprout's answers whole, never another person's", async () => {
    const h = await hub();
    const harbor = await h.start();
    const shop = await h.start();
    await append(h.t.ctx.db, harbor.id, answered('dock', 't1', 'The harbor lantern is lit at dusk.'));
    await append(h.t.ctx.db, shop.id, answered('till', 't2', 'The till closes at nine.'));
    const find = async (as: Record<string, string>, q: string) => (await h.call<{ matches: ConversationMatch[] }>(as, `${SPROUT_SEARCH_API}?q=${encodeURIComponent(q)}`)).body.matches;

    // The answer's words arrive in two pieces, and still match whole.
    expect(await find(ANA, 'lantern DUSK')).toEqual([{ id: harbor.id, source: 'assistant', snippet: 'The harbor lantern is lit at dusk.' }]);
    expect(await find(ANA, 'the till')).toEqual([{ id: shop.id, source: 'assistant', snippet: 'The till closes at nine.' }]);
    expect((await find(ANA, 'about the dock')).map((m) => [m.id, m.source])).toEqual([[harbor.id, 'user']]);
    expect(await find(ANA, '100%')).toEqual([]);
    expect(await find(BEN, 'lantern')).toEqual([]);
    expect(await find(ANA, '   ')).toEqual([]);
  });

});
