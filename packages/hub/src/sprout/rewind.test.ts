import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLive } from '../live.ts';
import { testApp } from '../testing.ts';
import { createHubApp } from '../web/app.ts';
import { forkPath, SPROUT_API, type ConversationSummary, type EventBody } from './contract.ts';
import type { SproutEngine } from './engine.ts';
import { rewindPoints, startFrom } from './rewind.ts';
import { append, CONVERSATION_CHANNEL_PREFIX, SPROUT_PERSON_PREFIX } from './store.ts';

const ANA = { 'x-forwarded-user': 'ana@example.com' };
const BEN = { 'x-forwarded-user': 'ben@example.com' };

const ended = (turn: string, point?: string): EventBody => ({ kind: 'turn.ended', turn, outcome: 'done', model: 'harbor-large', tokens: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1, ...(point ? { point } : {}) });
/** A message and the turn that answered it, ending at a point in the session. */
const answered = (id: string, turn: string, point?: string): EventBody[] => [{ kind: 'sent', id, text: `Draw the ${id}` }, { kind: 'turn.started', turn, model: 'harbor-large' }, { kind: 'text', turn, block: 0, delta: 'Done.' }, ended(turn, point)];

describe('where a conversation can go back to', () => {
  test("each of the person's messages goes back to the point the turn before it ended at; the first starts the session over", () => {
    expect(rewindPoints([...answered('m1', 't1', 'p1'), ...answered('m2', 't2', 'p2')])).toEqual(
      new Map([
        ['m1', null],
        ['m2', 'p1'],
      ]),
    );
  });

  test('a message after /clear or a resumed turn cannot be gone back to, and one after a turn with no point cannot either', () => {
    const events: EventBody[] = [...answered('m1', 't1'), ...answered('m2', 't2', 'p2'), { kind: 'sent', id: 'm3', text: 'Again', fresh: true }, { kind: 'sent', id: 'm4', text: 'Go on', resumes: 't2' }];
    expect(rewindPoints(events)).toEqual(new Map([['m1', null]]));
  });

  test('going back drops the message and every one after it, and the next turn starts where it went back to', () => {
    const events: EventBody[] = [...answered('m1', 't1', 'p1'), ...answered('m2', 't2', 'p2'), ...answered('m3', 't3', 'p3'), { kind: 'rewound', message: 'm2', point: 'p1' }, ...answered('m4', 't4', 'p4')];
    expect(rewindPoints(events)).toEqual(
      new Map([
        ['m1', null],
        ['m4', 'p1'],
      ]),
    );
    expect(startFrom({ kind: 'rewound', message: 'm2', point: 'p1' })).toEqual({ point: 'p1', fork: false });
    expect(startFrom({ kind: 'forked', from: 'c1', title: 'Shop', point: 'p1' })).toEqual({ point: 'p1', fork: true });
    expect(startFrom({ kind: 'turn.started', turn: 't5', model: 'harbor-large' })).toBeUndefined();
  });

  test("a fork's copied messages stay where they are, and its own messages go back from the fork", () => {
    const events: EventBody[] = [...answered('m1', 't1'), { kind: 'forked', from: 'c1', title: 'Shop', point: 'p1' }, ...answered('m2', 't2', 'p2'), ...answered('m3', 't3', 'p3')];
    expect(rewindPoints(events)).toEqual(new Map([['m3', 'p2']]));
  });
});

/** An engine that does nothing: these routes only write the conversation's history. */
const idle: SproutEngine = { wake: async () => undefined, control: async () => undefined, start: async () => undefined, stop: async () => undefined, size: () => 0, load: () => ({ working: 0, warm: 0, slots: 0 }) };

async function hub() {
  const t = await testApp({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
  const app = createHubApp(t.ctx, { sprout: { engine: idle, conversations: createLive(t.ctx.db, t.ctx.log, CONVERSATION_CHANNEL_PREFIX), lists: createLive(t.ctx.db, t.ctx.log, SPROUT_PERSON_PREFIX), models: async () => [] } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  const call = async (as: Record<string, string>, path: string, method = 'GET', body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    const res = await app.request(path, { method, headers: { ...as, origin, 'content-type': 'application/json' }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const text = await res.text();
    return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
  };
  for (const h of [ANA, BEN]) expect((await call(h, '/api/v1/me')).status).toBe(200);
  const kinds = async (id: string): Promise<EventBody[]> => (await t.ctx.db.query<{ body: EventBody }>('select body from sprout_events where conversation_id = $1 order by seq', [id])).map((r) => r.body);
  return { t, call, kinds };
}

describe('going back and forking, through the routes', () => {
  test('a person goes back to before one of their messages, never one the session cannot reach, and never while Sprout works', async () => {
    const h = await hub();
    const c = (await h.call(ANA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    await append(h.t.ctx.db, c.id, [...answered('m1', 't1', 'p1'), ...answered('m2', 't2', 'p2')]);
    const send = `${SPROUT_API}/${c.id}/send`;

    expect((await h.call(BEN, send, 'POST', { type: 'rewind', message: 'm2' })).status).toBe(404);
    expect((await h.call(ANA, send, 'POST', { type: 'rewind', message: 'm9' })).status).toBe(409);
    await h.t.ctx.db.query("update sprout_conversations set state = 'working' where id = $1", [c.id]);
    expect((await h.call(ANA, send, 'POST', { type: 'rewind', message: 'm2' })).status).toBe(409);
    await h.t.ctx.db.query("update sprout_conversations set state = 'done' where id = $1", [c.id]);

    expect((await h.call(ANA, send, 'POST', { type: 'rewind', message: 'm2' })).status).toBeLessThan(300);
    expect((await h.kinds(c.id)).at(-1)).toEqual({ kind: 'rewound', message: 'm2', point: 'p1' });
    // Gone back past, m2 is no longer there to go back to.
    expect((await h.call(ANA, send, 'POST', { type: 'rewind', message: 'm2' })).status).toBe(409);
  });

  test("a fork copies the conversation up to the turn's end into a new one of the same person's, and opens on from that point", async () => {
    const h = await hub();
    const c = (await h.call(ANA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    await append(h.t.ctx.db, c.id, [{ kind: 'titled', title: 'Shop' }, ...answered('m1', 't1', 'p1'), ...answered('m2', 't2', 'p2'), { kind: 'queued', id: 'm3', text: 'Then the till' }]);
    await h.t.ctx.db.query("update sprout_conversations set session_id = 'harbor-session' where id = $1", [c.id]);

    expect((await h.call(BEN, forkPath(c.id), 'POST', { turn: 't1' })).status).toBe(404);
    expect((await h.call(ANA, forkPath(c.id), 'POST', { turn: 't9' })).status).toBe(409);
    const made = await h.call(ANA, forkPath(c.id), 'POST', { turn: 't1' });
    expect(made.status).toBe(201);
    const fork = made.body as unknown as ConversationSummary;
    expect(fork.id).not.toBe(c.id);
    expect(fork.title).toBe('Shop fork');

    const copied = await h.kinds(fork.id);
    expect(copied.map((e) => e.kind)).toEqual(['titled', 'sent', 'turn.started', 'text', 'turn.ended', 'forked', 'titled', 'state']);
    expect(copied.find((e) => e.kind === 'turn.ended')).not.toHaveProperty('point');
    expect(copied.find((e) => e.kind === 'forked')).toEqual({ kind: 'forked', from: c.id, title: 'Shop', point: 'p1' });
    const [row] = await h.t.ctx.db.query<{ session_id: string | null }>('select session_id from sprout_conversations where id = $1', [fork.id]);
    expect(row?.session_id).toBe('harbor-session');
    // The source goes on as it was.
    expect((await h.kinds(c.id)).at(-1)?.kind).toBe('queued');
  });

  test('a fork made before the list kept its source gets it from its own fork event, and a fork of a fork names its own', async () => {
    const h = await hub();
    const c = (await h.call(ANA, SPROUT_API, 'POST', {})).body as unknown as ConversationSummary;
    await append(h.t.ctx.db, c.id, [{ kind: 'titled', title: 'Dock' }, ...answered('m1', 't1', 'p1')]);
    await h.t.ctx.db.query("update sprout_conversations set session_id = 'harbor-session' where id = $1", [c.id]);
    const fork = (await h.call(ANA, forkPath(c.id), 'POST', { turn: 't1' })).body as unknown as ConversationSummary;
    await append(h.t.ctx.db, fork.id, answered('m2', 't2', 'p2'));
    const again = (await h.call(ANA, forkPath(fork.id), 'POST', { turn: 't2' })).body as unknown as ConversationSummary;
    await h.t.ctx.db.query('update sprout_conversations set forked_from = null');
    await h.t.ctx.db.exec(readFileSync(join(import.meta.dir, '../../migrations/0166_sprout_fork_lineage.sql'), 'utf8'));
    const rows = await h.t.ctx.db.query<{ id: string; forked_from: string | null }>('select id, forked_from from sprout_conversations');
    const from = new Map(rows.map((r) => [r.id, r.forked_from]));
    expect([from.get(c.id), from.get(fork.id), from.get(again.id)]).toEqual([null, c.id, fork.id]);
  });
});
