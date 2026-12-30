/** What a chat on its person's own machine costs, and whose limit it counts on. */
import { afterEach, describe, expect, test } from 'bun:test';
import { ASKS } from '@vantage/host';
import { ANA, hostBench } from './hosted-bench.ts';
import { SPROUT_AGENT } from './agent.ts';
import { allowance } from '../revise/limits.ts';
import { liveSpent } from '../tracking/budget.ts';
import { placeRun } from '../tracking/spend-place.ts';
import { monthStart } from '../day.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

describe("what a chat on a person's own machine spends", () => {
  test("a chat on a person's own machine spends their allowance, once, and stops at it as one on the shared host does", async () => {
    const h = (bench = await hostBench());
    const { ctx } = h.t;
    const line = h.connect(ANA, { costUsd: 3, can: ['limits'] });
    const c = await h.open(ANA);
    await h.say(ANA, c.id, ASKS.reply('PLUM'));
    await h.when(c.id, (e) => h.ended(e).length === 1);
    const ana = (await ctx.db.query<{ id: string }>("select id from users where email = 'ana@example.com'"))[0]!.id;
    expect((await allowance(ctx.db, ctx.config, h.orgId, ana)).today).toBe(3);
    // Its session on that machine reports the same turn as a run: that counts nowhere a second time.
    await ctx.db.query("insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, seat) select $1, 'run-a', $2, $3, now(), now(), 0, jsonb_build_object('session', session) from sprout_hosted where conversation_id = $4", [h.orgId, ana, SPROUT_AGENT.id, c.id]);
    await ctx.db.query("insert into run_spend (org_id, run, usage, tokens, usd) values ($1, 'run-a', '[]', 1, 3)", [h.orgId]);
    await placeRun(ctx.db, h.orgId, 'run-a');
    expect((await liveSpent(ctx.db, h.orgId, { house: true }, monthStart(new Date()))).usd).toBe(0);
    // Two dollars are left of five, so the next turn may take no more; at the limit, no message goes.
    await ctx.db.query('insert into ai_user_limits (org_id, user_id, daily_usd, blocked, updated_by) values ($1, $2, 5, false, $2)', [h.orgId, ana]);
    await h.say(ANA, c.id, ASKS.recall);
    await h.when(c.id, (e) => h.ended(e).length === 2);
    expect(line.down.at(-1)).toMatchObject({ do: 'send', limits: { usd: 2 } });
    expect((await h.say(ANA, c.id, ASKS.recall)).status).toBe(429);
  });
});
