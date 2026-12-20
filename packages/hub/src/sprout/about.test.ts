/** Ask on a card (VAN-5039): a conversation opened from an item starts with what the card showed, moves nothing, and Sprout reads it once. */
import { describe, expect, test } from 'bun:test';
import { createLive } from '../live.ts';
import { createHubApp } from '../web/app.ts';
import { SPROUT_API, SPROUT_PAGE, type ConversationSummary } from './contract.ts';
import { pageModel, bare } from '../testing.ts';
import type { SproutEngine } from './engine.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';
import { aboutText, STEP_OPENED, untoldAbout } from './about.ts';
import { sproutPrincipal } from './principal.ts';
import { claim } from '../tracking/work.ts';

/** The orders a text gives Sprout: the opening text carries facts, never what to do with them (VAN-5042 point 14). */
const ordersIn = (text: string): string[] => ['Explain', 'Never ', 'never ', 'Help them', 'ask them', 'Ask them', 'say what it caused', 'make that move as them'].filter((w) => text.includes(w));

const ANA = { 'x-forwarded-user': 'ana@example.com' };
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const AGENTIC = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work }\nviews: []\n';
const engine: SproutEngine = { wake: async () => undefined, control: async () => undefined, start: async () => undefined, stop: async () => undefined, size: () => 0, load: () => ({ working: 0, warm: 0, slots: 0 }) };

async function hub() {
  const t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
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
  test('starts with the card, titled by its item, moves nothing, is told to Sprout once, and shows on the item once it claims it', async () => {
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

  test('an item the person cannot see opens nothing', async () => {
    const { call } = await hub();
    expect((await call(SPROUT_API, 'POST', { about: { item: 'SW-9' } })).status).toBe(404);
  });

  test("a step's button starts Sprout's first turn on the step's facts: what it asks, its plan, its rules, and who may make the move that ends it, and Triage names no move Sprout may make; the item shows it, and a second press opens it until it is settled", async () => {
    const { t, call } = await hub();
    expect((await call('/api/v1/items', 'PUT', { kind: 'TW', title: 'Queue the orders', owner: 'me' })).status).toBeLessThan(300);
    // In Triage the step only talks: taking the work on, or dropping it, is the person's own press.
    const talk = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    const talked = (await untoldAbout(t.ctx.db, (talk.body as unknown as ConversationSummary).id))!.text;
    expect(talked).toContain("The move that ends it is the person's own press");
    expect(talked).not.toContain('an agent may make it');
    expect(ordersIn(talked)).toEqual([]);
    expect((await call('/api/v1/items/ANA-1/move', 'POST', { to: 'shaping' })).status).toBeLessThan(300);
    const before = (await call('/api/v1/items/ANA-1')).body['card'];
    const opened = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    expect(opened.status).toBe(201);
    const id = (opened.body as unknown as ConversationSummary).id;
    // It moved nothing, and the item shows the conversation on its step, not the one from Triage it left (VAN-5085).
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
    // Where the space has a person approve designs, the hub refuses the move to an agent, and the facts say so.
    const slug = ((await call('/api/v1/workspaces')).body['workspaces'] as { slug: string }[])[0]!.slug;
    expect((await call(`/api/v1/workspaces/${slug}`, 'PATCH', { settings: { steps: { plan: 'person' } } })).status).toBeLessThan(300);
    // Settled, it is off the step, and the next press starts a new one.
    expect((await call(`${SPROUT_API}/${id}`, 'PATCH', { settled: true })).status).toBe(200);
    expect((await call('/api/v1/items/ANA-1')).body['card']).not.toHaveProperty('talking');
    const strict = await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: true } });
    expect((await untoldAbout(t.ctx.db, (strict.body as unknown as ConversationSummary).id))!.text).toContain("At this step's level only a person makes it: the hub refuses it to an agent.");
    // A step is asked for with true, or not at all.
    expect((await call(SPROUT_API, 'POST', { about: { item: 'ANA-1', step: 'yes' } })).status).toBe(400);
  });
});
