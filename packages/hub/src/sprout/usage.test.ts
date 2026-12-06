import { describe, expect, test } from 'bun:test';
import { randomId } from '../crypto.ts';
import { monthStart } from '../day.ts';
import { monthlyTotals, spendByPerson, spentSince, usageForMonth } from '../revise/usage.ts';
import { testContext, testUser } from '../testing.ts';
import { createConversation, deleteConversations } from './store.ts';
import { recordTurn } from './usage.ts';

describe("Sprout's turns on the organization's spend", () => {
  test("count toward a person's limits beside their revisions, show as their own kind, and outlive the conversation they came from", async () => {
    const ctx = await testContext();
    const { principal } = await testUser(ctx, 'ana');
    const owner = { orgId: principal.orgId, userId: principal.userId };
    const c = await createConversation(ctx.db, owner, '');
    const tokens = { input: 100, output: 20, cacheRead: 30, cacheWrite: 0 };
    await recordTurn(ctx.db, { ...owner, conversationId: c.id, model: 'claude-test', outcome: 'done', tokens, costUsd: 0.01 });
    await recordTurn(ctx.db, { ...owner, conversationId: c.id, model: 'claude-test', outcome: 'stopped', tokens, costUsd: 0.002, limit: 'cost' });
    await ctx.db.query("insert into revisions (id, org_id, requested_by, comment_ids, model, state, input_tokens, output_tokens, kind, cost_usd) values ($1, $2, $3, '{}', 'claude-test', 'accepted', 50, 5, 'revise', 0.005)", [randomId(), owner.orgId, owner.userId]);

    const month = monthStart(new Date());
    expect(await spentSince(ctx.db, owner.orgId, owner.userId, month)).toBe(0.017);
    expect(await spendByPerson(ctx.db)).toEqual([{ userId: owner.userId, day: 0.017, month: 0.017 }]);
    expect((await ctx.db.query<{ limit_hit: string | null }>('select limit_hit from sprout_turns order by cost_usd desc')).map((r) => r.limit_hit)).toEqual([null, 'cost']);
    const [ana] = await usageForMonth(ctx.db, owner.orgId, month);
    expect(ana).toMatchObject({ revisions: 1, generations: 0, turns: 2, total: 355, cost: 0.017 });
    expect(ana!.models.map((m) => [m.kind, m.requests])).toEqual([
      ['sprout', 2],
      ['revise', 1],
    ]);
    expect((await monthlyTotals(ctx.db, owner.orgId, month, 1))[0]).toMatchObject({ turns: 2, revisions: 1, people: 1, cost: 0.017 });

    await deleteConversations(ctx.db, owner, [c.id]);
    expect(await spentSince(ctx.db, owner.orgId, owner.userId, month)).toBe(0.017);
    await ctx.db.close();
  });
});
