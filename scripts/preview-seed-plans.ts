/**
 * The preview hub's plans (VAN-3211): Beacon's sprints, two its cadence
 * finished the day after their end with work carried on (one item twice), one running, and the next as a
 * draft, each with stories, bugs, and a task, so the plan page draws its
 * three states and Orchestrate opens on the one that runs. Small and medium work is measured from finished runs, so
 * its rows read in hours and the fit line adds them up.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { goPass } from '../packages/hub/src/tracking/go-check.ts';
import { proveItems } from '../packages/hub/src/tracking/commits.ts';
import { endPlans } from '../packages/hub/src/tracking/plan-run.ts';
import { seedReviewWork } from './preview-seed-review.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** How many hours each piece of the finished sprint was built for, in the order they shipped. */
const BUILT_HOURS = [22, 9, 27, 20, 31, 14, 7] as const;

/**
 * Spreads a sprint's history over its two weeks, so its burndown falls day by day and its clock shows where the time
 * went: what it held at the start, what joined on its third day, a ship every day and a half, each built in the hours
 * before it, and a question that waited until its work could begin.
 */
async function backdate(t: TestApp, plan: string, done: readonly string[], joins: readonly string[], asked: string): Promise<void> {
  const at = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString();
  const set = (keys: readonly string[], when: string, which: string): Promise<unknown> => t.ctx.db.query(`update item_events e set at = $2 from items i where i.id = e.item_id and i.org_id = $3 and i.key = any($1::text[]) and ${which}`, [[...keys], when, DEFAULT_ORG]);
  await t.ctx.db.query("select item_event_months(now() - interval '1 month', now())");
  await set(done, at(-15), "e.type = 'created'");
  await set(done, at(-14.1), "e.type = 'planned'");
  await set(joins, at(-12), "e.type = 'planned'");
  await set([plan], at(-14), "e.type = 'moved'");
  for (const [i, key] of done.entries()) {
    const shipped = -11.5 + i * 1.5;
    const began = shipped - BUILT_HOURS[i % BUILT_HOURS.length]! / 24;
    await set([key], at(began), "e.type = 'claimed'");
    await t.ctx.db.query("update item_events e set data = e.data - 'began' from items i where i.id = e.item_id and i.org_id = $1 and i.key = $2 and e.type = 'claimed'", [DEFAULT_ORG, key]);
    await set([key], at(shipped), "e.type in ('ran', 'released', 'moved', 'linked')");
    if (key !== asked) continue;
    await set([key], at(began - 0.7), "e.type = 'asked'");
    await set([key], at(began - 0.05), "e.type = 'answered'");
    // The ask moved it to wait, and the answer moved it back.
    await set([key], at(began - 0.7), "e.type = 'moved' and e.data ->> 'class' = 'waiting'");
  }
}

export async function seedPlans(t: TestApp, call: Call, ada: { readonly headers: Record<string, string>; readonly email: string }, sam: { readonly headers: Record<string, string>; readonly email: string }, agent: Record<string, string>, space: string): Promise<void> {
  const work = async (title: string, type: string, size: string, owner = ada.email): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'BCN', title, owner, labels: { type, size } })) as { key: string }).key;
  // Finished work, timed, so a size says how long it takes.
  for (const [size, minutes] of [['S', 50], ['M', 170]] as const)
    for (let i = 0; i < 5; i++) {
      const k = await work(`Finished ${size} work ${i + 1}`, 'story', size);
      await call(agent, 'POST', `/items/${k}/hold`, { claim: 60 });
      await call(agent, 'POST', `/items/${k}/release`, { run: { summary: 'Built it.', proof: [], seconds: (minutes + i * 10) * 60 } });
      await call(ada.headers, 'POST', `/items/${k}/move`, { to: 'done', note: 'Shipped.' }).catch(() => undefined);
    }
  const plan = async (title: string, labels: Record<string, string>): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: `${space}/plans`, title, labels })) as { key: string }).key;
  const fill = async (key: string, items: readonly string[]): Promise<void> => {
    for (const k of items) await call(ada.headers, 'PUT', '/items', { item: k, plan: key });
  };
  const goal = 'A reader sees what waits on them the moment they sign in';
  const keyOf = async (title: string): Promise<string> => (await t.ctx.db.query<{ key: string }>('select key from items where org_id = $1 and title = $2', [DEFAULT_ORG, title]))[0]!.key;
  // Sprint 1 ended by its cadence with the proxy story open, so Sprint 2 took it on: by Sprint 3 it is carried twice.
  const proxy = await work('Sign in works behind the estate proxy', 'story', 'M');
  const one = await plan('Sprint 1', { goal: 'The Inbox reads true', start: day(-28), end: day(-15), cadence: 'every two weeks' });
  await fill(one, [proxy]);
  await call(ada.headers, 'POST', `/items/${one}/move`, { to: 'running' });
  await endPlans(t.ctx, DEFAULT_ORG, day(-14));
  await goPass(t.ctx, DEFAULT_ORG);
  const two = await keyOf('Sprint 2');
  // What it ships carries its pictures, so the review it opens as it finishes has something to show.
  const review = await seedReviewWork(t, call, ada, sam, space);
  const twoDone = [...review.start, ...review.joins];
  const twoLeft = [await work('The Inbox count stays at 17 after a read', 'bug', 'S', sam.email), proxy];
  await fill(two, [...review.start, twoLeft[0]!]);
  await call(ada.headers, 'POST', `/items/${two}/move`, { to: 'running' });
  await fill(two, review.joins);
  await call(agent, 'POST', `/items/${review.asks.item}/move`, review.asks.ask);
  await call(ada.headers, 'POST', `/items/${review.asks.item}/answer`, { option: review.asks.answer });
  // Each shipped item reports its builder's time, so the review splits where the time went.
  for (const [i, k] of twoDone.entries()) {
    await call(agent, 'POST', `/items/${k}/hold`, { claim: 60 });
    await call(agent, 'POST', `/items/${k}/release`, { run: { summary: 'Built it.', proof: [], seconds: (90 + i * 40) * 60 } });
    await review.meet(k);
    await call(ada.headers, 'POST', `/items/${k}/move`, { to: 'done', note: 'Shipped.' }).catch(() => undefined);
    // Its commit and the release that carried it, as a git connector reports them.
    const at = new Date(Date.now() + (-11.5 + i * 1.5) * 86_400_000).toISOString();
    const id = (await t.ctx.db.query<{ id: string }>('select id from items where org_id = $1 and key = $2', [DEFAULT_ORG, k]))[0]!.id;
    await proveItems(t.ctx, DEFAULT_ORG, new Map([[id, [{ repository: 'git.example.com/beacon/app', sha: String(i + 1).repeat(40), at, release: { tag: `v2.${14 + i}.0`, at } }]]]));
  }
  await backdate(t, two, twoDone, review.joins, review.asks.item);
  // Its end day passed, so its cadence finishes it, makes Sprint 3, and carries what is left there.
  await endPlans(t.ctx, DEFAULT_ORG, day(0));
  await goPass(t.ctx, DEFAULT_ORG);
  await review.after(two, one);
  const three = await keyOf('Sprint 3');
  await call(ada.headers, 'PUT', '/items', { item: three, labels: { goal } });
  // Sprint 3 runs under a limit of four builders, two of them on work outside it: one item shipped, one builds, one waits on an answer, one waits on work outside it, and two wait in line behind it (VAN-3211).
  const scope = (await t.ctx.db.query<{ scope: string | null }>('select scope from workspaces where slug = $1', [space]))[0]?.scope;
  if (scope) await t.ctx.db.query(`insert into steering (org_id, scope, rules, lineup) values ($1, $2, '{"builders": 4}', '{}') on conflict (org_id, scope) do update set rules = excluded.rules`, [DEFAULT_ORG, scope]);
  // Its program stated its hours a week, and its sprint holds more.
  await t.ctx.db.query(`insert into steering (org_id, scope, rules, lineup) select $1, program, '{"hours": 8}', '{}' from workspaces where slug = $2 and program is not null on conflict (org_id, scope) do update set rules = steering.rules || excluded.rules`, [DEFAULT_ORG, space]);
  const standard = await work('A standard is built from the accepted records that bind', 'story', 'M', sam.email);
  const reader = await work('A reader sees what waits on them the moment they sign in', 'story', 'L');
  const queue = await work('The first queue read', 'story', 'S');
  await call(ada.headers, 'POST', `/items/${proxy}/links`, { rel: 'waits-on', target: queue });
  const floor = await work('The store floor opens on Beacon', 'bug', 'S');
  const agents = await work('The Floor shows every agent at work with its step and time', 'story', 'M', sam.email);
  await call(ada.headers, 'POST', `/items/${floor}/links`, { rel: 'waits-on', target: proxy });
  await call(ada.headers, 'POST', `/items/${agents}/links`, { rel: 'waits-on', target: floor });
  await fill(three, [standard, reader, await work('Ask Payments for the proxy test address', 'task', 'S'), floor, agents]);
  await call(ada.headers, 'POST', `/items/${three}/move`, { to: 'running' });
  await goPass(t.ctx, DEFAULT_ORG);
  await call(agent, 'POST', `/items/${standard}/hold`, { claim: 60 });
  for (const to of ['doing', 'done']) await call(agent, 'POST', `/items/${standard}/move`, { to, note: 'Shipped.' });
  await call(agent, 'POST', `/items/${standard}/release`, { run: { summary: 'Built it.', proof: [], seconds: 160 * 60 } }).catch(() => undefined);
  await goPass(t.ctx, DEFAULT_ORG);
  // One hold, since a run works one item at a time: which of two it kept would change from start to start.
  await call(agent, 'POST', `/items/${reader}/hold`, { claim: 240 });
  // Sprint 4 is a draft with a graph (VAN-3211): two items start at once, and three wait: one by the hub's own rule (it changes a box another adds), one an agent set with its why, and one a person set on work outside the plan.
  const four = await plan('Sprint 4', { goal, start: day(14), end: day(27), cadence: 'every two weeks' });
  const boards = await work('Boards open by state and remember the display', 'story', 'M');
  const digest = await work('A reader gets one digest each morning of what waits', 'story', 'M');
  const quiet = await work('The digest keeps quiet hours', 'story', 'S');
  const unread = await work('The digest counts what is still unread', 'story', 'S', sam.email);
  const phone = await work('The board fits a phone', 'story', 'S');
  const box = `${space}/beacon-architecture#insight-service-2`;
  await call(ada.headers, 'POST', `/items/${digest}/links`, { rel: 'adds', target: box });
  await call(ada.headers, 'POST', `/items/${quiet}/links`, { rel: 'changes', target: box });
  await call(agent, 'POST', `/items/${unread}/links`, { rel: 'waits-on', target: digest, why: 'It reads the count the digest keeps.' });
  await call(ada.headers, 'POST', `/items/${phone}/links`, { rel: 'waits-on', target: boards });
  await fill(four, [await work('Records that clash are found when written', 'bug', 'M'), phone, unread, quiet, digest]);
  await call(ada.headers, 'PUT', '/items', { item: four, workout: true });
  // The backlog the page fills from: work in no plan.
  await work('Renew the carrier key', 'task', 'S');
}
