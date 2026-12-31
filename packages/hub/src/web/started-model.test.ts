/** Started work (VAN-3211): each list of work says who started it and whose move it is, as its own reader is told of it. */
import { expect, test } from 'bun:test';
import { asRequest } from '../load/testing.ts';
import { settleModels, world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { ask } from '../tracking/questions.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { actorOf, put } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { startItem } from '../tracking/start.ts';
import { listsFor } from '../tracking/projects.ts';
import { keepGo } from '../tracking/go-give.ts';
import { readDesk } from '../desk/read.ts';
import { rowFacts } from '../tracking/row-facts.ts';
import { startedOn } from '../tracking/started.ts';
import { startedText } from './go-words.ts';
import { foundBy } from './orchestrate-found.ts';
import { link } from '../tracking/link-write.ts';
import { nextUp } from '../floor/next.ts';
import { buildersAtWork, type AtWork } from '../tracking/fuse.ts';
import { beat } from '../tracking/liveness.ts';
import { AskBody, openAsk } from '../tracking/run-asks.ts';
import { move } from '../tracking/move-write.ts';
import { heldEnds, type WalkItem } from '../tracking/held-up.ts';
import { atWorkNow, planLines } from './orchestrate-plans.ts';
import { startedOf, startedView } from './started-model.ts';
import { bringActions, withAlong } from './plan-along.ts';
import { planPageOf } from './plan-page.ts';
import { planNeeds } from '../tracking/plan-along.ts';
import { findItem } from '../tracking/access.ts';
import { goPass } from '../tracking/go-check.ts';

const planPage = asRequest(planPageOf);

const WORK = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

/** Ada starts two builds in a space Bob reads too, and leaves a third alone. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const p = ada.principal;
  const spaces = (await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[];
  const own = spaces.find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const made = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) })).body as { id?: string; slug?: string; workspace?: { id: string; slug: string } };
  const { id, slug } = made.workspace ?? (made as { id: string; slug: string });
  await t.json(`/api/v1/workspaces/${slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) });
  await t.json(`/api/v1/workspaces/${slug}/members`, { method: 'PUT', headers: ada.headers, body: JSON.stringify({ members: [{ who: 'bob@example.com', role: 'viewer' }] }) });
  const one = (await put(t.ctx, p, { kind: 'SB', title: 'Cache the prices', owner: 'me' }, 'g1')).key;
  const two = (await put(t.ctx, p, { kind: 'SB', title: 'Show the prices', owner: 'me' }, 'g2')).key;
  const three = (await put(t.ctx, p, { kind: 'SB', title: 'Weigh the basket', owner: 'me' }, 'g3')).key;
  await startItem(t.ctx, p, one, true, 's1', 'Ship the price cache');
  await startItem(t.ctx, p, two, true, 's2');
  return { p, bob: bob.principal, own: own.slug, shop: id, one, two, three };
});

test("several spaces' started work read together is each space's own, and names who started it", async () => {
  const w = await shop();
  const { p, bob, shop: here } = w.made;
  const alone = await startedView(w.ctx, p, here);
  expect(alone.rows.map((r) => [r.title, r.started?.by]).sort()).toEqual([['Cache the prices', 'you'], ['Show the prices', 'you']]);
  const both = await startedOf(w.ctx, p, [here, 'none']);
  expect([both.get(here), both.get('none')!.rows]).toEqual([alone, []]);
  const theirs = (await startedView(w.ctx, bob, here)).rows.map((r) => r.started);
  expect(theirs).toHaveLength(2);
  for (const s of theirs) expect([s?.by === 'you', s?.yours]).toEqual([false, undefined]);
});

test("a list never tells one reader that another person's move is theirs: each says who started the work and whose move it is", async () => {
  const w = await shop();
  const { p, bob, own, shop: here, one, two, three } = w.made;
  const { ctx } = w;
  const id = (await ctx.db.query<{ id: string }>('select id from items where key = $1', [one]))[0]!.id;
  await itemTransaction(ctx.db, (tx) => keepGo(tx, p.orgId, id, { move: 'machine' }, actorOf(p)));
  await ask(ctx, p, two, 'Which region holds the prices?', 'q1', { header: 'A question', why: 'The work waits on it.', words: true, asks: 'yours' });
  await settleModels(ctx);
  const lines = async (who: typeof p) => new Map([...(await startedOn(ctx, who, [one, two, three]))].map(([k, s]) => [k, startedText(s)]));
  const mine = await lines(p);
  expect(mine).toEqual(new Map([[one, 'Started by you, waits on your machine'], [two, 'Started by you, waits on you']]));
  // Another person is named as they go by, never by their address.
  await ctx.db.query("update users set display_name = 'Ada Example' where id = $1", [p.userId]);
  await settleModels(ctx);
  const name = (await startedOn(ctx, bob, [one])).get(one)!.by;
  expect(name).toBe('Ada Example');
  expect(await lines(bob)).toEqual(new Map([[one, `Started by ${name}, waits on ${name}'s machine`], [two, `Started by ${name}, waits on an answer`]]));
  // The List, the Inbox, and Orchestrate's At work now read the same fact.
  expect((await rowFacts(ctx, p, [one, three])).get(one)?.started?.by).toBe('you');
  const { desk } = await readDesk(ctx, p, (s) => s);
  expect(desk.rows.find((r) => r.key === two)?.started).toBe(mine.get(two)!);
  const seen = await atWorkNow(ctx, bob, [], [here]);
  expect([seen.at, seen.you.rows]).toEqual([[], []]);
  expect(seen.waiting.rows.map((r) => [r.key, r.by, r.says]).sort()).toEqual([[one, name, `waits on ${name}'s machine`], [two, name, 'waits on an answer']]);
  // Work that stops until its reader acts never stands among the builders at work, and its question is on it, in a running plan too.
  const now = await atWorkNow(ctx, p, [{ key: one } as AtWork], [here]);
  expect([now.at.flatMap((g) => g.rows.map((r) => r.key)), now.you.rows.map((r) => [r.key, r.asks]), now.waiting.rows]).toEqual([[one], [[two, 'A question']], []]);
  const plan = (await put(ctx, p, { kind: `${own}/plans`, title: 'Price week', owner: 'me' }, 'pl')).key;
  await put(ctx, p, { item: two, plan }, 'pl-2');
  await ctx.db.query("update items set class = 'in-progress' where key = $1", [plan]);
  expect((await atWorkNow(ctx, p, [], [here])).you.rows.find((r) => r.key === two)).toMatchObject({ asks: 'A question', plan: 'Price week' });
  expect((await atWorkNow(ctx, bob, [], [here])).waiting.plans.map((x) => x.n)).toEqual([1]);
  // A row a filter reads apart, such as an epic, says it too.
  const found = await foundBy(ctx, bob, { spaces: [here], query: 'state:open', drawn: new Set(), tops: new Set(), kinds: new Map(), laneOf: () => undefined, roots: 'work', most: 200, today: '2026-01-02' });
  expect(found.extra?.find((r) => r.key === one)?.go).toBe(`Started by ${name}, waits on ${name}'s machine`);
  // A builder at it now is the move, before the check's next pass writes so.
  const agent = await createAgent(ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  await claim(ctx, { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' }, one, undefined, 'c1');
  expect((await lines(p)).get(one)).toBe('Started by you, an agent works it');
  // Work that waits on other work says what it starts after, and names it only to a reader who may see it, there and on the day.
  const secret = (await put(ctx, p, { kind: `${own}/tasks`, title: 'Name the buyer', owner: 'me' }, 'g4')).key;
  await startItem(ctx, p, three, true, 's3');
  await link(ctx, p, three, { rel: 'waits-on', target: secret }, 'l1');
  await settleModels(ctx);
  const told = async (who: typeof p) => {
    const next = (await nextUp(ctx, who, {}, Date.now())).items.find((x) => x.key === three);
    return [(await atWorkNow(ctx, who, [], [here])).waiting.rows.find((r) => r.key === three)?.says, next?.after, next?.waits];
  };
  expect([await told(p), await told(bob)]).toEqual([[`starts after ${secret}`, { name: secret, open: 'idle' }, [secret]], ['starts after other work', { open: 'idle' }, []]]);
  // A wait on what is no item says so in words, never by its id.
  await ctx.db.query("update item_links set target = 'run:orrery#f82d7800' where rel = 'waits-on' and item_id = (select id from items where key = $1)", [three]);
  await settleModels(ctx);
  expect((await told(p))[0]).toBe('starts after a run in Orrery');
  // Work in a space the page does not draw is not listed.
  expect(await atWorkNow(ctx, bob, [], [])).toEqual({ at: [], you: { rows: [] }, waiting: { rows: [], plans: [] } });
});

const held = (id: string, next: readonly string[], more: Partial<WalkItem> = {}): WalkItem => ({ id, key: id, title: id, parent_id: null, workspace: 'shop', workspace_id: 'ws', type: null, size: null, class: 'not-started', owner_kind: null, owner_id: null, by: null, started: false, asked: false, blocked: next.length > 0, builds: true, aside: false, next, plan: null, ...more });
const goal = (id: string, next: readonly string[]): WalkItem => held(id, next, { by: 'ada', started: true });

test('started work is followed to the last thing that holds it, through a chain, a question, an epic, and a loop of waits', () => {
  const said = (items: readonly WalkItem[]): unknown => heldEnds(items).map((e) => [e.item.key, e.stands, e.behind.map((b) => b.key), e.between.map((b) => b.key)]);
  // Down a chain to its root, and each unstarted link between needs a start too, the deepest first.
  expect(said([goal('a', ['b']), goal('z', ['root']), held('b', ['c']), held('c', ['root']), held('root', [])])).toEqual([['root', 'unstarted', ['a', 'z'], ['c', 'b']]]);
  // A question ends the walk where it is asked, and what is under it still counts.
  expect(said([goal('a', ['q']), held('q', ['r'], { asked: true, started: true }), held('r', [])])).toEqual([['q', 'asks', ['a'], []], ['r', 'unstarted', ['a'], []]]);
  // An epic is held by its open parts, and is never itself a thing to start first.
  expect(said([goal('a', ['epic']), held('epic', ['p1', 'p2']), held('p1', [], { parent_id: 'epic' }), held('p2', [], { parent_id: 'epic', started: true })])).toEqual([['p1', 'unstarted', ['a'], []], ['p2', 'other', ['a'], []]]);
  expect(said([goal('a', ['b']), held('b', ['a'])])).toEqual([]);
});

test('work nobody started that started work waits for is its reader\'s move, in one press, and leaves once it is started', async () => {
  const w = await shop();
  const { ctx } = w;
  const { p, bob, own, shop: here, one, two, three } = w.made;
  const plan = (await put(ctx, p, { kind: `${own}/plans`, title: 'Prices week' }, 'h1')).key;
  await put(ctx, p, { item: one, plan }, 'h2');
  await move(ctx, p, plan, { to: 'running' }, 'h3');
  await link(ctx, p, one, { rel: 'waits-on', target: three }, 'h4');
  await link(ctx, p, two, { rel: 'waits-on', target: three }, 'h5');
  await settleModels(ctx);
  const now = await atWorkNow(ctx, p, [], [here]);
  expect(now.you.rows).toEqual([expect.objectContaining({ key: three, says: '2 wait on it', frees: 2, idle: {}, holds: 'Prices week', add: { plan, title: 'Prices week', keys: [three], before: one } })]);
  expect(now.waiting.plans).toEqual([expect.objectContaining({ key: plan, n: 1, behind: [expect.objectContaining({ key: three, n: 1 })] })]);
  // The Inbox holds the one card, for the work to start and never for the work that waits.
  const asks = async (who: typeof p): Promise<string[]> => (await readDesk(ctx, who, (s) => s)).desk.rows.filter((r) => r.lane !== 'start' && [one, two, three].includes(r.key)).map((r) => r.key);
  expect(await asks(p)).toEqual([three]);
  expect(await asks(bob)).toEqual([]);
  const line = async () => (await planLines(ctx, p, [], true, '2026-12-30')).find((x) => x.key === plan)!;
  expect(await line()).toMatchObject({ you: 0, outside: 1 });
  await put(ctx, p, { item: three, plan, place: { before: one } }, 'h6');
  await settleModels(ctx);
  expect((await atWorkNow(ctx, p, [], [here])).you.rows).toEqual([]);
  expect(await asks(p)).toEqual([]);
  expect((await line()).outside).toBeUndefined();
});

test('an agent that asks its person in its own app is that person\'s move alone, first by what waits behind it, and opens its panel', async () => {
  const w = await shop();
  const { ctx } = w;
  const { p, bob, own, shop: here, one, two } = w.made;
  const agent = await createAgent(ctx.db, { orgId: p.orgId, userId: p.userId, name: 'claude', client: 'claude-code', host: 'laptop-1' });
  const a = { ...p, agent: { id: agent.id, label: 'claude on laptop-1' }, surface: 'mcp' as const, run: 'run-a' };
  await beat(ctx, a, undefined, { machine: 'laptop-1', app: 't3', thread: 'thread-1' });
  await claim(ctx, a, one, undefined, 'k1');
  await link(ctx, p, two, { rel: 'waits-on', target: one }, 'k2');
  await openAsk(ctx.db, a, 'run-a', AskBody.parse({ call: 'toolu_1', kind: 'question', questions: [{ question: 'Did the seed run?\n\nRun it first.' }] }));
  await settleModels(ctx);
  // It is not at work while it waits, so no builder's place is counted for it.
  const work = await buildersAtWork(ctx.db, p.orgId);
  expect(work.map((x) => x.key)).toEqual([]);
  expect((await atWorkNow(ctx, p, work, [here])).you.rows).toEqual([expect.objectContaining({ key: one, says: '1 waits on it', asks: 'Did the seed run?', waits: 'Its agent is open in T3 Code on laptop-1, and waits', run: '/runs/run-a' })]);
  expect(JSON.stringify(await atWorkNow(ctx, bob, work, [here]))).not.toContain('Did the seed run?');
  // Its running plan's own page says the same, and never that nobody is on it.
  const plan = (await put(ctx, p, { kind: `${own}/plans`, title: 'Prices week' }, 'p1')).key;
  for (const item of [one, two]) await put(ctx, p, { item, plan }, `in-${item}`);
  await move(ctx, p, plan, { to: 'running' }, 'p2');
  await settleModels(ctx);
  const { sprint } = await planPage(ctx, p, await findItem(ctx, p, plan), { slug: own, name: own });
  expect(sprint.rows.find((r) => r.key === one)).toMatchObject({ group: 'you', note: 'Asks: Did the seed run?', answer: '/runs/run-a' });
  expect(sprint.head.counts).toMatchObject({ you: 1, building: 0, waiting: 1 });
});

test("a plan's start brings along the unstarted work outside it that its work waits behind, less what its person leaves out, so nothing in it waits for work nobody started", async () => {
  const w = await shop();
  const { ctx } = w;
  const { p, own } = w.made;
  const plans = async (title: string): Promise<string> => (await put(ctx, p, { kind: `${own}/plans`, title }, title)).key;
  const [plan, other] = [await plans('Sprint 1'), await plans('Later work')];
  const made = async (title: string, more: Record<string, unknown> = {}): Promise<string> => (await put(ctx, p, { kind: 'SB', title, owner: 'me', ...more }, title)).key;
  const root = await made('Read the price feed');
  const mid = await made('Keep one price list', { plan: other });
  const first = await made('Show one price', { plan });
  const last = await made('Show every price', { plan });
  await link(ctx, p, mid, { rel: 'waits-on', target: root }, 'l1');
  await link(ctx, p, first, { rel: 'waits-on', target: mid }, 'l2');
  await link(ctx, p, last, { rel: 'waits-on', target: first }, 'l3');
  const read = async () => planPage(ctx, p, await findItem(ctx, p, plan), { slug: own, name: own });
  const m = await read();
  const said = (left: readonly string[]): unknown => {
    const x = withAlong(m, new Set(left));
    return [x.come.map((r) => r.key), x.open, x.rows.filter((r) => r.along).map((r) => [r.key, r.group, r.note, r.along])];
  };
  expect(said([])).toEqual([[root, mid], { now: 1, waits: 2, outside: 0 }, [[root, 'ready', '2 wait on it', 'Comes along when you start. In no plan now.'], [mid, 'waiting', `waits on ${root}`, 'Comes along when you start. In Later work now.']]]);
  // Left out, the one between takes what only it needs with it.
  expect(said([mid])).toEqual([[], { now: 0, waits: 1, outside: 1 }, []]);
  for (const [i, { verb: _verb, ...a }] of bringActions(plan, withAlong(m, new Set()).come, m.sprint.rows.map((r) => r.key)).entries()) await put(ctx, p, a, `b${i}`);
  await move(ctx, p, plan, { to: 'running' }, 'run');
  await goPass(ctx, p.orgId);
  expect((await ctx.db.query<{ key: string }>('select key from items where key = any($1::text[]) and go is not null order by key', [[root, mid, first, last]])).map((r) => r.key)).toEqual([root, mid, first, last].sort());
  expect((await read()).along).toBeUndefined();
});

test('what a start brings along stops at work someone started or set aside, and an epic stands for its open parts', () => {
  const at = (key: string, next: readonly string[], more: object = {}) => ({ id: key, key, title: key, parent_id: null, workspace: 'shop', workspace_id: 'ws', type: null, size: null, class: 'not-started' as const, owner_kind: null, owner_id: null, by: null, started: false, asked: false, blocked: false, builds: true, aside: false, next, plan: null, ...more });
  const n = planNeeds([at('A', ['epic', 'busy', 'aside'], { by: 'plan' }), at('epic', ['p1', 'p2']), at('p1', [], { parent_id: 'epic' }), at('p2', [], { parent_id: 'epic', started: true }), at('busy', ['under'], { started: true }), at('aside', ['under'], { aside: true }), at('under', [])]);
  expect(n.along.map((x) => [x.item.key, x.behind, x.holds, x.epics])).toEqual([['p1', ['A'], ['A'], ['epic']]]);
  expect(n.aside.map((x) => x.item.key)).toEqual(['aside']);
});
