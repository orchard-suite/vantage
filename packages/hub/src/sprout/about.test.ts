/** Ask on a card (VAN-5039): a conversation opened from an item starts with what the card showed, moves nothing, and Sprout reads it once. */
import { describe, expect, test } from 'bun:test';
import { createLive } from '../live.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, SPROUT_PAGE, type ConversationSummary } from './contract.ts';
import { pageModel, testApp } from '../testing.ts';
import type { SproutEngine } from './engine.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';
import { aboutText, untoldAbout } from './about.ts';

const ANA = { 'x-forwarded-user': 'ana@example.com' };
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const AGENTIC = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work }\nviews: []\n';
const engine: SproutEngine = { wake: async () => undefined, control: async () => undefined, start: async () => undefined, stop: async () => undefined, size: () => 0, load: () => ({ working: 0, warm: 0, slots: 0 }) };

async function hub() {
  const t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
  const app = createHubApp(t.ctx, { sprout: { engine, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX) } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async (path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...ANA, origin, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  expect((await call('/api/v1/me')).status).toBe(200);
  const ws = ((await call('/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, AGENTIC]) expect((await call(`/api/v1/workspaces/${ws.slug}/documents`, 'POST', { yaml })).status).toBe(201);
  return { t, app, call };
}

describe('a conversation opened from a card', () => {
  test('starts with the card, titled by its item, moves nothing, and is told to Sprout once', async () => {
    const { t, app, call } = await hub();
    expect((await call('/api/v1/items', 'PUT', { kind: 'SW', title: 'Cache the prices', owner: 'me' })).status).toBeLessThan(300);
    const before = (await call('/api/v1/items/ANA-1')).body['card'];

    const opened = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1' } });
    expect(opened.status).toBe(201);
    const c = opened.body as unknown as ConversationSummary;
    expect(c.title).toBe('About ANA-1: Cache the prices');

    // Opening it moved nothing.
    expect((await call('/api/v1/items/ANA-1')).body['card']).toEqual(before);

    // What the card showed waits for Sprout, with who is on the other end and what a note would cause.
    const about = await untoldAbout(t.ctx.db, c.id);
    expect(about?.title).toBe('ANA-1: Cache the prices');
    expect(about?.href).toContain('/work/ANA-1');
    expect(about?.text).toContain('Who is on the other end: Nobody is on ANA-1.');
    expect(about?.text).toContain('Never accept a record, approve a proposal, or rule on anything for them');
    expect(aboutText(about!)).toStartWith('[Opened from ANA-1: Cache the prices]');

    // Once a turn starts, it has been told.
    await append(t.ctx.db, c.id, [{ kind: 'turn.started', turn: 't1', model: 'm' }]);
    expect(await untoldAbout(t.ctx.db, c.id)).toBeUndefined();

    // The conversation's page opens over the item, told or not.
    const page = await pageModel({ app }, `${SPROUT_PAGE}/${c.id}`, ANA, 'sprout');
    expect(page.over).toEqual({ label: 'ANA-1: Cache the prices', href: about!.href });
  });

  test('an item the person cannot see opens nothing', async () => {
    const { call } = await hub();
    expect((await call(SPROUT_API, 'POST', { about: { item: 'SW-9' } })).status).toBe(404);
  });

  test("a step's button opens Sprout on the step's work: what it asks, its guide, and the move that ends it on the person's yes", async () => {
    const { t, call } = await hub();
    expect((await call('/api/v1/items', 'PUT', { kind: 'TW', title: 'Queue the orders', owner: 'me' })).status).toBeLessThan(300);
    expect((await call('/api/v1/items/ANA-1/move', 'POST', { to: 'shaping' })).status).toBeLessThan(300);
    const before = (await call('/api/v1/items/ANA-1')).body['card'];
    const opened = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    expect(opened.status).toBe(201);
    expect((await call('/api/v1/items/ANA-1')).body['card']).toEqual(before);
    const text = (await untoldAbout(t.ctx.db, (opened.body as unknown as ConversationSummary).id))!.text;
    expect(text).toContain('## The step: Shaping');
    expect(text).toContain('Its plan is not ready: it needs a Done when list and a size.');
    expect(text).toContain('read guide#the-base-for-agentic-work with vantage_read');
    expect(text).toContain('The move that ends it: approve, to Ready (ready).');
    expect(text).toContain('The person pressed Shape it with Sprout on ANA-1');
    expect(text).toContain('on their yes, make that move as them');
    // A step is asked for with true, or not at all.
    expect((await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: 'yes' } })).status).toBe(400);
  });
});
