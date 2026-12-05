import { describe, expect, test } from 'bun:test';
import { testContext, testUser } from '../testing.ts';
import type { ConversationEvent } from './contract.ts';
import { createSproutEngine, type SproutEngine } from './engine.ts';
import { conversationById, createConversation, enqueue, eventsAfter } from './store.ts';
import { done, FakeClaude, failed, TEST_SESSION, until, type Step } from './testing.ts';

const CONFIGURED = { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' };

const outcomes = (es: readonly ConversationEvent[]): string[] => es.flatMap((e) => (e.kind === 'turn.ended' ? [e.outcome] : []));

describe('Sprout on several copies of the hub', () => {
  test('one copy runs a conversation; a stop sent to another reaches it; a copy that stops hands what waits to the other, which resumes the session', async () => {
    const ctx = await testContext({ env: CONFIGURED });
    const { principal } = await testUser(ctx, 'ana');
    const c = await createConversation(ctx.db, { orgId: principal.orgId, userId: principal.userId }, '');
    // Each copy's Claude Code holds every turn until it is stopped.
    const held = () => new FakeClaude(Array.from({ length: 4 }, (): Step => async ({ stopped, say }) => {
      await stopped;
      say(failed(0, ['interrupted']));
    }));
    const claude = { a: held(), b: held() };
    const engines: Record<'a' | 'b', SproutEngine> = { a: createSproutEngine(ctx, { start: claude.a.start, runner: 'a' }), b: createSproutEngine(ctx, { start: claude.b.start, runner: 'b' }) };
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
    expect(claude[runner].starts[0]).toMatchObject({ conversationId: c.id, person: 'ana', resume: undefined });

    await engines[other].control(c.id, { kind: 'stop' });
    expect(outcomes(await until(events, (es) => outcomes(es).length === 1))).toEqual(['stopped']);

    await enqueue(ctx.db, c.id, 'two', undefined);
    await until(events, (es) => es.filter((e) => e.kind === 'turn.started').length === 2);
    await enqueue(ctx.db, c.id, 'three', undefined);
    await engines[runner].stop();
    const es = await until(events, (all) => all.filter((e) => e.kind === 'turn.started').length === 3);
    expect(outcomes(es)).toEqual(['stopped', 'stopped']);
    expect(es.find((e) => e.kind === 'turn.ended' && e.error !== undefined)).toMatchObject({ error: 'The hub restarted while this turn ran. Send it again.' });
    expect((await conversationById(ctx.db, c.id))!.runner).toBe(other);
    expect(claude[other].starts[0]).toMatchObject({ resume: TEST_SESSION });
    expect(claude[other].received).toEqual(['three']);

    await engines[other].stop();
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
});
