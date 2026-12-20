/**
 * The preview hub's Sprout conversations: Ada's conversation for today, her
 * chief of staff, with two finished turns (thinking, calls to hub tools and their answers, and words),
 * so Sprout's conversation view has something to draw where no model is set
 * up. The first answers, then works on and signs off, and names a record
 * that waits on Ada, so its answer, its sources, and the record's card all
 * show under the fold. The turns go through the real run; a scripted session stands in for
 * Claude Code. Beside it, yesterday's in her history and a one-off.
 */
import { clockIn } from '../packages/hub/src/day.ts';
import { dayTitle } from '../packages/hub/src/sprout/day.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import { NO_LAYERS, withPage } from '../packages/hub/src/sprout/instructions.ts';
import { ConversationRun } from '../packages/hub/src/sprout/run.ts';
import { createConversation, dayConversation, enqueue, eventsAfter, ownConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { recordTurn } from '../packages/hub/src/sprout/usage.ts';
import { keepSkillUse } from '../packages/hub/src/sprout/skills/store.ts';
import { keepPersona } from '../packages/hub/src/sprout/personas.ts';
import { personaLayer, saveLayer } from '../packages/hub/src/sprout/layers.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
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
  '| BCN-10 Move to now and split into parts | A yes or a no on the roadmap change. |',
  '',
  'Nothing else in Beacon is stopped on you.',
].join('\n');

/** What the first turn says once it worked on after its answer: a thin sign-off that naming the record adds. */
const signOff = (record: string): string => `${record} also waits on your ruling.`;

const SECOND = 'Take **BCN-35** first. It is the smallest, Cy is done with it, and approving it moves it to Done with no run to start. The roadmap change on BCN-10 can wait until you have read its parts.';

/** What reading two of them answers: each head links its item, as a read does. */
const READ = [
  '=== BCN-35#card  version 7  lines 1-4 of 30  link [BCN-35 (A key chip opens its hover card on focus)](http://localhost/w/beacon/work/BCN-35) ===',
  'state: in review',
  '=== BCN-23#card  version 4  lines 1-4 of 26  link [BCN-23 (The Room groups a space by who holds what)](http://localhost/w/beacon/work/BCN-23) ===',
  'state: in review',
].join('\n');

/** The script: the first ask reads the hub, answers with a table, reads on, and signs off; the second answers in words. */
const steps = (record: string): Step[] => [
  async ({ say }) => {
    say(messageStart());
    say(blockStart(0, 'thinking'));
    say(thinkingDelta(0, 'The person asks what waits on them in one space. Their own work, narrowed to Beacon, answers it.'));
    say(toolCall('seed-1', 'mcp__vantage__vantage_outline', { address: '@me' }));
    say(toolResult('seed-1', WAITING));
    say(toolCall('seed-2', 'mcp__vantage__vantage_read', { addresses: ['BCN-35#card', 'BCN-23#card'] }));
    say(toolResult('seed-2', READ));
    say(messageStart());
    say(blockStart(0, 'text'));
    say(textDelta(0, FIRST));
    say(toolCall('seed-3', 'mcp__vantage__vantage_find', { query: 'budget', in: 'BEA' }));
    say(toolResult('seed-3', `[${record} (Spend is shown against the budget a person set)](http://localhost/w/beacon/decisions/${record})\n  12: Each run shows its spend beside its budget.`));
    say(messageStart());
    say(blockStart(1, 'text'));
    say(textDelta(1, signOff(record)));
    say(done(0.04, 2100, 180));
  },
  async ({ say }) => {
    say(messageStart());
    say(blockStart(0, 'text'));
    say(textDelta(0, SECOND));
    say(done(0.02, 2400, 60));
  },
];

export async function seedSprout(t: TestApp, owner: Owner, name: string, record: string): Promise<void> {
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
      person: async () => ({ name, admin: true, standing: '', layers: NO_LAYERS }),
      words: (text, from) => withPage(text, from.page),
      start: new FakeClaude(steps(record)).start,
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

/**
 * Sprout's use over the last weeks, for its admin page: turns from several
 * people on several workspaces' pages and two models, some cut short, and
 * the skills they loaded. Each goes through the hub's own writers, then is
 * dated back to the day it stands for.
 */
export async function seedSproutUse(t: TestApp, people: readonly { readonly id: string }[], workspaces: readonly string[]): Promise<void> {
  const { db } = t.ctx;
  const orgId = DEFAULT_ORG;
  const skills = [['estate', 'house-style'], ['estate', 'release-notes'], ['beacon', 'triage']] as const;
  for (const [p, person] of people.entries()) {
    const owner = { orgId, userId: person.id };
    const c = await createConversation(db, owner, '');
    for (let day = 0; day < 24; day++) {
      const turns = (day * 7 + p * 3) % 5;
      for (let n = 0; n < turns; n++) {
        const slug = workspaces[(day + n + p) % (workspaces.length + 1)];
        const message = await enqueue(db, c.id, 'seeded', slug ? { page: { href: `/w/${slug}`, title: slug } } : {});
        const big = (day + n) % 4 === 0;
        const tokens = { input: 900 + 300 * n, output: 400 + 90 * day, cacheRead: 12_000 + 800 * n, cacheWrite: big ? 4_000 : 0 };
        const stopped = (day + p + n) % 11 === 0;
        await recordTurn(db, { ...owner, conversationId: c.id, model: big ? 'claude-opus-5-5' : 'claude-sonnet-5-5', outcome: stopped ? 'stopped' : 'done', tokens, costUsd: big ? 0.42 + 0.03 * n : 0.08 + 0.01 * n, message, ...(stopped ? { limit: 'cost' as const } : {}) });
        await db.query("update sprout_turns set created_at = now() - make_interval(days => $2, hours => $3) where id = (select id from sprout_turns where conversation_id = $1 order by created_at desc limit 1)", [c.id, day, n]);
        if (n % 2 === 0) {
          const [namespace, name] = skills[(day + p) % skills.length]!;
          await keepSkillUse(db, { orgId, conversationId: c.id, userId: person.id, namespace, name });
          await db.query("update sprout_skill_uses set created_at = now() - make_interval(days => $2) where id = (select id from sprout_skill_uses where conversation_id = $1 order by created_at desc limit 1)", [c.id, day]);
        }
      }
    }
    await db.query("update sprout_queue set state = 'done' where conversation_id = $1", [c.id]);
  }
}

/**
 * Two personas beside the default, so the admin page and the composer have
 * some to show: engineer, open to one team, with two versions, and support,
 * open to everyone.
 */
export async function seedPersonas(t: TestApp, orgId: string, author: string, team: string): Promise<void> {
  const db = t.ctx.db;
  const id = (await db.query<{ id: string }>('select id from workspaces where org_id = $1 and slug = $2', [orgId, team]))[0]!.id;
  await keepPersona(db, orgId, { name: 'engineer', active: true, teams: [id] });
  await keepPersona(db, orgId, { name: 'support', active: true, teams: [] });
  await saveLayer(db, orgId, personaLayer('engineer'), 'Speak as to an engineer. Name the file and the line.', author);
  await saveLayer(db, orgId, personaLayer('engineer'), 'Speak as to an engineer. Name the file, the line, and the test.', author);
  await saveLayer(db, orgId, personaLayer('support'), 'Answer as to a customer: plain words, one step at a time.', author);
}
