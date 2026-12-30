/**
 * The preview hub's Sprout conversations: Ada's conversation for today, her
 * chief of staff, with two finished turns (thinking, calls to hub tools and their answers, and words),
 * so Sprout's conversation view has something to draw where no model is set
 * up. The first answers, then works on and signs off, and names a record
 * that waits on Ada, so its answer, its sources, and the record's card all
 * show under the fold. Each turn is written as its host tells it, through
 * the hub's own writers, on the shared host. Beside it, yesterday's in her
 * history, a one-off, and two quiet ones the hub put away.
 */
import { clockIn } from '../packages/hub/src/day.ts';
import { dayTitle } from '../packages/hub/src/sprout/day.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { append, createConversation, dayConversation, enqueue, type Owner } from '../packages/hub/src/sprout/store.ts';
import { keepTurnThings } from '../packages/hub/src/sprout/turn-things.ts';
import { recordTurn } from '../packages/hub/src/sprout/usage.ts';
import { keepSkillUse } from '../packages/hub/src/sprout/skills/store.ts';
import { keepPersona } from '../packages/hub/src/sprout/personas.ts';
import { tidyConversations } from '../packages/hub/src/sprout/tidy.ts';
import { personaLayer, saveLayer } from '../packages/hub/src/sprout/layers.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';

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

const SECOND = 'Take **BCN-35** first. It is the smallest, Cy is done with it, and approving it moves it to Done with no run to start. The roadmap change on BCN-10 can wait until you have read its parts.\n\nYour own **BCN-9** is about the same keys, and it has not moved in two weeks. It is a good one to start next.';

/** What reading two of them answers: each head links its item, as a read does. */
const READ = [
  '=== BCN-35#card  version 7  lines 1-4 of 30  link [BCN-35 (A key chip opens its hover card on focus)](http://localhost/w/beacon/work/BCN-35) ===',
  'state: in review',
  '=== BCN-23#card  version 4  lines 1-4 of 26  link [BCN-23 (The Room groups a space by who holds what)](http://localhost/w/beacon/work/BCN-23) ===',
  'state: in review',
].join('\n');

/** One tool call and its answer, as a host tells them. */
const tool = (turn: string, call: string, name: string, input: unknown, output: string): EventBody[] => [
  { kind: 'tool.started', turn, call, name, input },
  { kind: 'tool.ended', call, output, error: false },
];

/** Each turn as its host tells it: the first reads the hub, answers with a table, reads on, and signs off; the second answers in words. */
const turns = (record: string): ((turn: string) => EventBody[])[] => [
  (turn) => [
    { kind: 'thinking', turn, block: 0, delta: 'The person asks what waits on them in one space. Their own work, narrowed to Beacon, answers it.' },
    ...tool(turn, 'seed-1', 'mcp__vantage__vantage_outline', { address: '@me' }, WAITING),
    ...tool(turn, 'seed-2', 'mcp__vantage__vantage_read', { addresses: ['BCN-35#card', 'BCN-23#card'] }, READ),
    { kind: 'text', turn, block: 1, delta: FIRST },
    ...tool(turn, 'seed-3', 'mcp__vantage__vantage_find', { query: 'budget', in: 'BEA' }, `[${record} (Spend is shown against the budget a person set)](http://localhost/w/beacon/decisions/${record})\n  12: Each run shows its spend beside its budget.`),
    { kind: 'text', turn, block: 2, delta: signOff(record) },
    { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 2100, output: 180, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.04, ms: 6200 },
  ],
  (turn) => [
    { kind: 'text', turn, block: 0, delta: SECOND },
    { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 2400, output: 60, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.02, ms: 2100 },
  ],
];

export async function seedSprout(t: TestApp, owner: Owner, record: string): Promise<void> {
  const { ctx } = t;
  // Today's and yesterday's, in the estate's zone (VAN-5042 points 4 and 5), and a one-off, each on the shared host.
  const [today, yesterday] = [Date.now(), Date.now() - 86_400_000].map((at) => clockIn(ctx.config.TIME_ZONE, at).day) as [string, string];
  const place = { host: SHARED_HOST };
  await dayConversation(ctx.db, owner, '', yesterday, dayTitle(yesterday), place);
  const once = await createConversation(ctx.db, owner, '', SHARED_HOST);
  await ctx.db.query("update sprout_conversations set title = 'Price list page for the shop' where id = $1", [once.id]);
  // Two nobody touched for a while, which the hub puts away by itself (VAN-5087), so the list's notice and labels show.
  for (const title of ['Sizes for the winter boxes', 'Supplier call notes']) {
    const quiet = await createConversation(ctx.db, owner, '', SHARED_HOST);
    await ctx.db.query("update sprout_conversation_rows set title = $2, created_at = now() - interval '9 days', updated_at = now() - interval '9 days' where id = $1", [quiet.id, title]);
  }
  await tidyConversations(ctx);
  const { row: created } = await dayConversation(ctx.db, owner, '', today, dayTitle(today), place);
  for (const [i, text] of ASKS.entries()) {
    const turn = `trn_seed_${i + 1}`;
    await append(ctx.db, created.id, [{ kind: 'sent', id: `msg_seed_${i + 1}`, text }, { kind: 'state', state: 'working' }, { kind: 'turn.started', turn, model: 'claude-sonnet' }, ...turns(record)[i]!(turn), { kind: 'state', state: 'done' }]);
    await keepTurnThings(ctx, { userId: owner.userId, conversationId: created.id, turn });
  }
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
  const skills = [['ops', 'house-style'], ['ops', 'release-notes'], ['space-beacon', 'triage']] as const;
  for (const [p, person] of people.entries()) {
    const owner = { orgId, userId: person.id };
    const c = await createConversation(db, owner, '', SHARED_HOST);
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
  // A third of the turns were asked of the day's chief of staff, by the people who open it.
  await db.query('update sprout_turn_rows set chief = true where org_id = $1 and user_id = any($2::text[]) and abs(hashtext(id)) % 5 < 2', [orgId, people.slice(0, 3).map((p) => p.id)]);
}

/** What people correct Sprout on, by kind, over the last weeks (ORC-4024), and the thumbs up beside it. */
export async function seedCorrections(t: TestApp, people: readonly { readonly id: string }[]): Promise<void> {
  const kinds: readonly (readonly [string, number, number, readonly string[]])[] = [
    ['It answers for the wrong space', 9, 4, ['It listed the bugs of Comet, and they wanted the ones of Beacon.', 'It counted the items of every space, and they wanted only the one on the page.', 'It planned the work in Platform, and they had the Payments page open.']],
    ['The answer is too long', 6, 7, ['It wrote a page about one price, and they wanted the price.', 'It listed every step it took, and they wanted the result.']],
    ['It says done before it is', 3, 0, ['It said the label page was live, and the release was still running.']],
  ];
  let n = 0;
  const add = (said: string | null, group: string | null, days: number, rating: string | null) => {
    n += 1;
    return t.ctx.db.query('insert into sprout_corrections (conversation_id, turn, org_id, user_id, at, rating, rated_at, read_at, corrects, said, group_id) values ($1, $2, $3, $4, now() - make_interval(days => $5), $6, now(), now(), $7, $8, $9)', [`cnv_seen_${n}`, `trn_seen_${n}`, DEFAULT_ORG, people[n % people.length]!.id, days, rating, said !== null, said, group]);
  };
  for (const [i, [label, now, before, said]] of kinds.entries()) {
    const id = `cor_seed_${i}`;
    await t.ctx.db.query('insert into sprout_correction_groups (id, org_id, label) values ($1, $2, $3)', [id, DEFAULT_ORG, label]);
    for (let k = 0; k < now; k++) await add(said[k % said.length]!, id, 1 + k * 2, k % 3 === 0 ? 'down' : null);
    for (let k = 0; k < before; k++) await add(said[k % said.length]!, id, 32 + k * 2, null);
  }
  for (let k = 0; k < 24; k++) await add(null, null, k, 'up');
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
  await saveLayer(db, orgId, personaLayer('support'), 'Answer as to a customer: plain words, one step at a time.', author, { called: 'Juniper' });
}
