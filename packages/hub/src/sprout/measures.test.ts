/** Sprout's six measures (VAN-5032): counted from turns, act counts, people, and the seats an admin wrote, never from a conversation. */
import { SHARED_HOST } from './hosts.ts';
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { monthStart } from '../day.ts';
import { createConversation, deleteConversations } from './store.ts';
import { outsideTool, recordTurn } from './usage.ts';
import { countAct, measureCounts, sixMeasures } from './measures.ts';

describe("Sprout's six measures", () => {
  test('know an outside tool from a hub tool', () => {
    expect(['mcp__gate__mail_send', 'WebSearch', 'WebFetch'].map(outsideTool)).toEqual([true, true, true]);
    expect(['mcp__vantage__vantage_read', 'mcp__sprout__send_to_user', 'Skill'].map(outsideTool)).toEqual([false, false, false]);
  });

  test('count use, keeping, outside tools, sent drafts, and cost, and outlive the conversations', async () => {
    const t = await bare({ env: { AI_KEY_KIND: 'claude-subscription', AI_API_KEY: 'test-token' } });
    const admin = await t.bearer('ada', { admin: true });
    const bob = await t.bearer('bob');
    await t.bearer('cy');
    const db = t.ctx.db;
    const org = bob.principal.orgId;
    const tokens = { input: 10, output: 1, cacheRead: 0, cacheWrite: 0 };
    const turn = async (userId: string, conversationId: string, outside: boolean, daysAgo: number) => {
      await recordTurn(db, { orgId: org, userId, conversationId, model: 'claude-test', outcome: 'done', tokens, costUsd: 0.5, outside });
      await db.query("update sprout_turns set created_at = now() - make_interval(days => $2) where id = (select id from sprout_turns where conversation_id = $1 order by created_at desc limit 1)", [conversationId, daysAgo]);
    };
    const b = await createConversation(db, { orgId: org, userId: bob.principal.userId }, '', SHARED_HOST);
    const a = await createConversation(db, { orgId: org, userId: admin.principal.userId }, '', SHARED_HOST);
    // Bob started 40 days ago and still uses it; Ada only this week.
    await turn(bob.principal.userId, b.id, false, 40);
    await turn(bob.principal.userId, b.id, true, 1);
    await turn(admin.principal.userId, a.id, false, 0);
    for (const outcome of ['held', 'held', 'sent', 'cancelled'] as const) await countAct(db, { orgId: org, userId: bob.principal.userId, via: 'gate', outcome });

    const c = (await measureCounts(db, monthStart(), org)).get(org)!;
    expect(c).toMatchObject({ weekly: 2, mayUse: 3, kept: 1, keptOf: 1, held: 2, sent: 1 });
    expect([c.outsideTurns, c.turns]).toEqual([1, 2]);
    expect(sixMeasures(c, { usd_month: 30, bought: 10, not_renewed: 2 }).map((m) => [m.key, m.value, m.of])).toEqual([
      ['weekly', 2, 3],
      ['kept', 1, 1],
      ['outside', 1, 2],
      ['sent', 1, 2],
      ['cost', c.monthUsd / c.monthPeople, undefined],
      ['seats', 2, 10],
    ]);

    await deleteConversations(db, { orgId: org, userId: bob.principal.userId }, [b.id]);
    expect((await measureCounts(db, monthStart(), org)).get(org)).toEqual(c);
    await db.close();
  });

});
