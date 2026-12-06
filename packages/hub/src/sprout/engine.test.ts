import { describe, expect, test } from 'bun:test';
import { testContext, testUser } from '../testing.ts';
import type { ConversationEvent } from './contract.ts';
import { writePrefs } from '../prefs/repo.ts';
import { createSproutEngine, engineFront, type SproutEngine } from './engine.ts';
import { conversationById, createConversation, enqueue, eventsAfter } from './store.ts';
import { answer, done, FakeClaude, failed, TEST_SESSION, until, type Step } from './testing.ts';

const CONFIGURED = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' };

const outcomes = (es: readonly ConversationEvent[]): string[] => es.flatMap((e) => (e.kind === 'turn.ended' ? [e.outcome] : []));

describe('Sprout on several copies of the hub', () => {
  test('one copy runs a conversation; a stop sent to another reaches it; a copy that stops hands its running turn to the other, which goes on with it and then takes what waits', async () => {
    const ctx = await testContext({ env: CONFIGURED });
    const { principal } = await testUser(ctx, 'ana');
    const c = await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '');
    // Each copy's Claude Code holds every turn until it is stopped.
    const held = () => new FakeClaude(Array.from({ length: 4 }, (): Step => async ({ stopped, say }) => {
      await stopped;
      say(failed(0, ['interrupted']));
    }));
    const claude = { a: held(), b: held() };
    // A copy told to stop gives its turns no time to end: it hands them over at once.
    const copy = (runner: 'a' | 'b'): SproutEngine => createSproutEngine(ctx, { start: claude[runner].start, runner, drainMs: 0 });
    const engines: Record<'a' | 'b', SproutEngine> = { a: copy('a'), b: copy('b') };
    await engines.a.start();
    await engines.b.start();
    const events = () => eventsAfter(ctx.db, c.id, 0, 1000);

    await enqueue(ctx.db, c.id, 'one', undefined);
    await until(events, (es) => es.some((e) => e.kind === 'turn.started'));
    const runner = (await conversationById(ctx.db, c.id))!.runner as 'a' | 'b';
    const other = runner === 'a' ? 'b' : 'a';
    expect(engines[runner].size()).toBe(1);
    expect(engines[other].size()).toBe(0);
    // The person's calls go through the hub's own door, as them, with Sprout named beside them.
    expect(claude[runner].starts[0]).toMatchObject({ conversationId: c.id, person: { name: 'ana', admin: true, standing: '' }, resume: undefined });

    await engines[other].control(c.id, { kind: 'stop' });
    expect(outcomes(await until(events, (es) => outcomes(es).length === 1))).toEqual(['stopped']);

    await enqueue(ctx.db, c.id, 'two', undefined);
    await until(events, (es) => es.filter((e) => e.kind === 'turn.started').length === 2);
    await enqueue(ctx.db, c.id, 'three', undefined);
    const second = (await events()).findLast((e) => e.kind === 'turn.started');
    await engines[runner].stop();

    // The turn was not ended: it moved, and the other copy has it in the session it resumed.
    const moved = await until(events, (all) => all.some((e) => e.kind === 'turn.moved'));
    expect(moved.findLast((e) => e.kind === 'turn.moved')).toMatchObject({ turn: second?.kind === 'turn.started' ? second.turn : '', why: 'stopping' });
    expect(outcomes(moved)).toEqual(['stopped']);
    await until(
      async () => claude[other].received.length,
      (n) => n === 1,
    );
    expect((await conversationById(ctx.db, c.id))!.runner).toBe(other);
    expect(claude[other].starts[0]).toMatchObject({ resume: TEST_SESSION });
    expect(claude[other].received[0]).toContain('Go on from where you stopped');
    expect(engines[runner].size()).toBe(0);

    // It ends there, under the turn it began as, and what waited behind it runs next.
    await engines[other].control(c.id, { kind: 'stop' });
    const es = await until(events, (all) => all.filter((e) => e.kind === 'turn.started').length === 3);
    expect(es.flatMap((e) => (e.kind === 'turn.ended' ? [e.turn] : []))[1]).toBe(second?.kind === 'turn.started' ? second.turn : '');
    expect(outcomes(es)).toEqual(['stopped', 'stopped']);
    await until(
      async () => claude[other].received.length,
      (n) => n === 2,
    );
    expect(claude[other].received[1]).toEndWith(')]\n\nthree');

    await engines[other].stop();
    await ctx.db.close();
  });

  test("a session opens knowing its person and what they wrote for it; each message says the day where they are", async () => {
    const ctx = await testContext({ env: { ...CONFIGURED, TIME_ZONE: 'America/Chicago' } });
    const { principal } = await testUser(ctx, 'ana');
    await writePrefs(ctx.db, principal.userId, { 'sprout.instructions': 'Answer in French.', 'time.zone': 'device' });
    const c = await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '');
    const claude = new FakeClaude([async ({ say }) => say(done(0.01)), async ({ say }) => say(done(0.01))]);
    const engine = createSproutEngine(ctx, { start: claude.start, runner: 'a' });
    await engine.start();
    const received = (n: number) => until(async () => claude.received, (r) => r.length === n);
    // The chat sent the device's zone, and the person's days follow their device.
    await enqueue(ctx.db, c.id, 'What day is it?', { page: { href: '/w/shop', title: 'Shop' }, zone: 'Asia/Tokyo' });
    const first = (await received(1))[0]!.split('\n');
    expect(claude.starts[0]?.person).toMatchObject({ name: 'ana', standing: 'Answer in French.' });
    expect(first[0]).toMatch(/^\[\w+day, \w+ \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M \S+ \(Asia\/Tokyo\)\]$/);
    expect(first.slice(1)).toEqual(['[On the page "Shop" (/w/shop)]', '', 'What day is it?']);
    // A message that names no zone is told in the hub's.
    await until(() => eventsAfter(ctx.db, c.id, 0, 100), (es) => outcomes(es).length === 1);
    await enqueue(ctx.db, c.id, 'And now?', undefined);
    expect((await received(2))[1]).toMatch(/ \(America\/Chicago\)\]\n\nAnd now\?$/);
    await engine.stop();
    await ctx.db.close();
  });

  test('two wakes at once open one run', async () => {
    const ctx = await testContext({ env: CONFIGURED });
    const { principal } = await testUser(ctx, 'ana');
    const c = await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '');
    const claude = new FakeClaude([async ({ say }) => say(done(0.01))]);
    const engine = createSproutEngine(ctx, { start: claude.start, runner: 'a' });
    await ctx.db.query("insert into sprout_queue (id, conversation_id, text) values ('msg_1', $1, 'hi')", [c.id]);
    await Promise.all([engine.wake(c.id), engine.wake(c.id), engine.wake(c.id)]);
    await until(
      () => eventsAfter(ctx.db, c.id, 0, 100),
      (es) => outcomes(es).length === 1,
    );
    expect(claude.starts.length).toBe(1);
    expect(engine.size()).toBe(1);
    await engine.stop();
    await ctx.db.close();
  });

  test('a web copy holds no session: its stop reaches the engine copy that runs the turn', async () => {
    const ctx = await testContext({ env: CONFIGURED });
    const { principal } = await testUser(ctx, 'ada');
    const c = await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '');
    const claude = new FakeClaude([
      async ({ stopped, say }) => {
        await stopped;
        say(failed(0, ['interrupted']));
      },
    ]);
    const engine = createSproutEngine(ctx, { start: claude.start, runner: 'a' });
    const front = engineFront(ctx);
    await engine.start();
    await front.start();
    await enqueue(ctx.db, c.id, 'one', undefined);
    await front.wake(c.id);
    const events = () => eventsAfter(ctx.db, c.id, 0, 100);
    await until(events, (es) => es.some((e) => e.kind === 'turn.started'));
    expect(front.size()).toBe(0);
    await front.control(c.id, { kind: 'stop' });
    expect(outcomes(await until(events, (es) => outcomes(es).length === 1))).toEqual(['stopped']);
    await front.stop();
    await engine.stop();
    await ctx.db.close();
  });
});

describe("a turn's limits", () => {
  test("a turn may cost the limit on one turn, or what its person has left when that is less; a person with nothing left is refused before Claude Code reads the message", async () => {
    const ctx = await testContext({ env: { ...CONFIGURED, AI_DAILY_USD: '1', SPROUT_TURN_USD: '0.5', SPROUT_TURN_STEPS: '7' } });
    const { principal } = await testUser(ctx, 'ada');
    const c = await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '');
    const events = () => eventsAfter(ctx.db, c.id, 0, 1000);
    const refused: string[] = [];
    // An answer that calls a tool, once the run has read it; the model has no price, so it counts at $10 for a million tokens in.
    const calls = (id: string, call: string, input: number): Step => async ({ say, ask }) => {
      say(answer(id, input, 0, { id: call, name: 'mcp__vantage__vantage_find', input: {} }));
      await until(events, (es) => es.some((e) => e.kind === 'tool.started' && e.call === call));
      const said = await ask('mcp__vantage__vantage_find', call, {});
      if (said?.behavior === 'deny') refused.push(said.message);
    };
    const claude = new FakeClaude([
      async (t) => {
        await calls('m1', 'c1', 60_000)(t);
        t.say(done(0.7));
      },
      async (t) => {
        await calls('m2', 'c2', 35_000)(t);
        t.say(done(1.05));
      },
    ]);
    const engine = createSproutEngine(ctx, { start: claude.start, runner: 'a' });
    await engine.start();
    const ends = async (n: number) => (await until(events, (es) => outcomes(es).length === n)).flatMap((e) => (e.kind === 'turn.ended' ? [e] : []));

    // With a dollar left today, the first turn stops at the limit on one turn.
    await enqueue(ctx.db, c.id, 'one', undefined);
    expect((await ends(1))[0]).toMatchObject({ outcome: 'done', limit: 'cost', costUsd: 0.7 });
    expect(refused[0]).toStartWith('This turn reached its cost limit of $0.50.');
    // Thirty cents are left: the second turn may spend those and no more.
    await enqueue(ctx.db, c.id, 'two', undefined);
    expect((await ends(2))[1]).toMatchObject({ outcome: 'done', limit: 'allowance' });
    expect(refused[1]).toStartWith("This turn reached the money left under the model's limits ($0.30).");
    // Nothing is left: the third is refused, and no limit is marked on a turn that never ran.
    await enqueue(ctx.db, c.id, 'three', undefined);
    const third = (await ends(3))[2]!;
    expect(third).toMatchObject({ outcome: 'failed', error: "you have reached today's limit for the model ($1.00); it resets at midnight (UTC)" });
    expect(third).not.toHaveProperty('limit');
    expect(claude.received.map((r) => r.split('\n').at(-1))).toEqual(['one', 'two']);
    await engine.stop();
    await ctx.db.close();
  });
});

describe("an engine copy's slots", () => {
  /** A hub with one engine copy whose turns each run until the test lets them end, in the order they started. */
  async function rig(slots: number, env: Record<string, string> = {}) {
    const ctx = await testContext({ env: { ...CONFIGURED, ...env } });
    const gates: (() => void)[] = [];
    const held: Step = async ({ say }) => {
      await new Promise<void>((resolve) => gates.push(resolve));
      say(done(0.01));
    };
    const claude = new FakeClaude(Array.from({ length: 12 }, () => held));
    const engine = createSproutEngine(ctx, { start: claude.start, runner: 'a', slots });
    await engine.start();
    const conversation = async (subject: string): Promise<string> => {
      const { principal } = await testUser(ctx, subject);
      return (await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '')).id;
    };
    const kinds = async (id: string): Promise<string[]> => (await eventsAfter(ctx.db, id, 0, 1000)).map((e) => (e.kind === 'queue.waiting' ? `waits:${e.why}` : e.kind));
    const count = (of: string) => (ks: string[]) => ks.filter((k) => k === of).length;
    /** Sends a message and waits for its turn to start. */
    const run = async (id: string, turn = 1): Promise<void> => {
      await enqueue(ctx.db, id, 'go', undefined);
      await until(() => kinds(id), (ks) => count('turn.started')(ks) === turn);
    };
    /** Lets the oldest running turn end, and waits for the conversation to say so. */
    const end = async (id: string, turn = 1): Promise<void> => {
      gates.shift()?.();
      await until(() => kinds(id), (ks) => count('turn.ended')(ks) === turn);
    };
    const close = async (): Promise<void> => {
      for (const g of gates.splice(0)) g();
      await engine.stop();
      await ctx.db.close();
    };
    return { ctx, claude, engine, conversation, kinds, count, run, end, close };
  }

  test('a turn with no free slot waits in line and its chat says so; it starts when a turn ends, in the slot of the session that rested longest', async () => {
    const r = await rig(2);
    const [ada, bob, cy, dee] = await Promise.all(['ada', 'bob', 'cy', 'dee'].map(r.conversation));
    await r.run(ada!);
    await r.run(bob!);
    expect(r.engine.load()).toEqual({ working: 2, warm: 0, slots: 2 });

    // Both slots work. Cy's turn waits, and after a moment Cy's chat is told why.
    await enqueue(r.ctx.db, cy!, 'go', undefined);
    const waited = await until(() => r.kinds(cy!), (ks) => ks.includes('waits:slots'), 6000);
    expect(waited).not.toContain('turn.started');
    expect(r.engine.size()).toBe(2);

    // Ada's turn ends. Her session is the only one at rest, so Cy's turn takes its slot.
    await r.end(ada!);
    await until(() => r.kinds(cy!), (ks) => ks.includes('turn.started'));
    expect(r.claude.closes).toBe(1);
    expect((await conversationById(r.ctx.db, ada!))!.runner).toBeNull();
    expect(r.engine.load()).toEqual({ working: 2, warm: 0, slots: 2 });

    // Bob's turn ends, then Cy's: both sessions rest, Bob's the longer. Dee's turn takes Bob's slot.
    await r.end(bob!);
    await r.end(cy!);
    await until(async () => r.engine.load(), (l) => l.warm === 2);
    await r.run(dee!);
    expect((await conversationById(r.ctx.db, bob!))!.runner).toBeNull();
    expect((await conversationById(r.ctx.db, cy!))!.runner).toBe('a');
    expect(r.engine.load()).toEqual({ working: 1, warm: 1, slots: 2 });

    // A session at rest takes its own next turn without a new start.
    const starts = r.claude.starts.length;
    await r.run(cy!, 2);
    expect(r.claude.starts.length).toBe(starts);
    await r.close();
  });

  test("a person's turn past their number waits though a slot is free, and its chat says that; it starts when one of theirs ends", async () => {
    const r = await rig(4, { SPROUT_PERSON_SESSIONS: '1' });
    const first = await r.conversation('ada');
    const second = await r.conversation('ada');
    const other = await r.conversation('bob');
    await r.run(first);
    await enqueue(r.ctx.db, second, 'go', undefined);
    // Bob is not held back by Ada's line.
    await r.run(other);
    const waited = await until(() => r.kinds(second), (ks) => ks.includes('waits:person'), 6000);
    expect(waited).not.toContain('turn.started');
    await r.end(first);
    await until(() => r.kinds(second), (ks) => ks.includes('turn.started'));
    expect(r.engine.load()).toEqual({ working: 2, warm: 1, slots: 4 });
    await r.close();
  });

  test('a message that comes just before the engine looks at the line is still told it waits, a moment later', async () => {
    const r = await rig(1);
    const [ada, bob] = await Promise.all(['ada', 'bob'].map(r.conversation));
    await r.run(ada!);
    // A look at the line is set for a moment after this pass. Bob's message comes just before it, too new to be told then.
    await r.engine.wake(ada!);
    await Bun.sleep(1000);
    await enqueue(r.ctx.db, bob!, 'go', undefined);
    const waited = await until(() => r.kinds(bob!), (ks) => ks.includes('waits:slots'), 5000);
    expect(waited).not.toContain('turn.started');
    await r.close();
  });
});
