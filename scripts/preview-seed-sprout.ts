/**
 * The preview hub's Sprout conversations: Ada's conversation for today, her
 * chief of staff, with two finished turns (thinking, a call to a hub tool and its answer, and words),
 * so Sprout's conversation view has something to draw where no model is set
 * up. The turns go through the real run; a scripted session stands in for
 * Claude Code. Beside it, yesterday's in her history and a one-off.
 */
import { clockIn } from '../packages/hub/src/day.ts';
import { dayTitle } from '../packages/hub/src/sprout/day.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { NO_LAYERS, withPage } from '../packages/hub/src/sprout/instructions.ts';
import { ConversationRun } from '../packages/hub/src/sprout/run.ts';
import { createConversation, dayConversation, enqueue, eventsAfter, ownConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { FakeClaude, blockStart, done, messageStart, textDelta, thinkingDelta, toolCall, toolResult, until, type Step } from '../packages/hub/src/sprout/testing.ts';

const RUNNER = 'preview';

/** What Ada asks, in order. */
const ASKS = ['What waits on me in Beacon today?', 'Which one should I take first?'] as const;

const WAITING = ['BCN-35  A key chip opens its hover card on focus  In review, waits on your approval', 'BCN-23  The Room groups a space by who holds what  In review, waits on your approval', 'BCN-10  Move BCN-10 to now and split it into parts  A plan change, waits on your yes'].join('\n');

const FIRST = [
  'Three things in Beacon wait on you.',
  '',
  '| Item | What it needs |',
  '|---|---|',
  '| BCN-35 A key chip opens its hover card on focus | Your approval. Cy finished it. |',
  '| BCN-23 The Room groups a space by who holds what | Your approval. |',
  '| BCN-10 Move to now and split into parts | A yes or a no on the plan change. |',
  '',
  'Nothing else in Beacon is stopped on you.',
].join('\n');

const SECOND = 'Take **BCN-35** first. It is the smallest, Cy is done with it, and approving it moves it to Done with no run to start. The plan change on BCN-10 can wait until you have read its parts.';

/** The script: the first ask reads the hub and answers with a table, the second answers in words. */
const STEPS: Step[] = [
  async ({ say }) => {
    say(messageStart());
    say(blockStart(0, 'thinking'));
    say(thinkingDelta(0, 'The person asks what waits on them in one space. Their own work, narrowed to Beacon, answers it.'));
    say(toolCall('seed-1', 'mcp__vantage__vantage_outline', { address: '@me' }));
    say(toolResult('seed-1', WAITING));
    say(messageStart());
    say(blockStart(0, 'text'));
    say(textDelta(0, FIRST));
    say(done(0.04, 2100, 180));
  },
  async ({ say }) => {
    say(messageStart());
    say(blockStart(0, 'text'));
    say(textDelta(0, SECOND));
    say(done(0.02, 2400, 60));
  },
];

export async function seedSprout(t: TestApp, owner: Owner, name: string): Promise<void> {
  const { ctx } = t;
  // Today's and yesterday's, in the estate's zone (VAN-5042 points 4 and 5), and a one-off.
  const [today, yesterday] = [Date.now(), Date.now() - 86_400_000].map((at) => clockIn(ctx.config.TIME_ZONE, at).day) as [string, string];
  await dayConversation(ctx.db, owner, '', yesterday, dayTitle(yesterday));
  const once = await createConversation(ctx.db, owner, '');
  await ctx.db.query("update sprout_conversations set title = 'Price list page for the shop' where id = $1", [once.id]);
  const { row: created } = await dayConversation(ctx.db, owner, '', today, dayTitle(today));
  await ctx.db.query("update sprout_conversations set runner = $2, runner_until = now() + interval '5 minutes' where id = $1", [created.id, RUNNER]);
  const run = new ConversationRun(
    {
      ctx,
      // The scripted session calls no tool, so the door opens on no server.
      door: async () => ({ servers: {}, close: async () => undefined }),
      person: { name, admin: true, standing: '', layers: NO_LAYERS },
      words: (text, from) => withPage(text, from.page),
      start: new FakeClaude(STEPS).start,
      runner: RUNNER,
      idleMs: 600_000,
      allow: async () => ({ steps: 40, usd: 2, from: 'cost' }),
      closed: () => undefined,
      ended: () => undefined,
    },
    await ownConversation(ctx.db, owner, created.id),
  );
  for (const [i, text] of ASKS.entries()) {
    await enqueue(ctx.db, created.id, text);
    await run.pump();
    await until(
      () => eventsAfter(ctx.db, created.id, 0, 1000),
      (es) => es.filter((e) => e.kind === 'turn.ended').length > i,
      10_000,
    );
  }
  await run.close();
}
