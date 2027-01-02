/** The wake of started work says where each open item stands: who moves it, or who moves each item it waits on, and it never disagrees with the items' cards on whose move it is (ORC-4026, VAN-3211). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from './access.ts';
import { listsFor } from './projects.ts';
import { cardOf } from './read.ts';
import { beat, endRun } from './liveness.ts';
import { SHAPED } from './footing-kit.ts';
import { actorOf, link, move, put } from './write.ts';
import { itemTransaction } from './feed.ts';
import { giveGo } from './go-give.ts';
import { claim } from './work.ts';
import { listenerBeat } from './wake.ts';
import { answerQuestion, ask } from './questions.ts';
import { askedIn } from '../sprout/asked.ts';
import { chiefNews } from '../sprout/chief-news.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { shippedTold } from '../sprout/shipped.ts';
import { proveItems } from './commits.ts';
import { append, createConversation } from '../sprout/store.ts';
import { goNet, goPass } from './go-check.ts';
import { workOut } from './go-work.ts';
import type { Goal } from './go-goals.ts';
import { fromLabel, type Go, type GoNews } from './go.ts';
import { wakeWords } from './wake-words.ts';
import { readDesk } from '../desk/read.ts';
import { snooze, unsnooze } from '../desk/snooze.ts';


/** A go as the fold keeps it, for the pure tests. */
const GO: Go = { by: 'u1', at: '2026-12-01T00:00:00.000Z', position: 1 };

const SEAT = { machine: 'laptop-1', app: 't3', thread: 'thread-1', session: 'session-1', dir: '/work/shop' };
const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

/** Ada with a session on her laptop, her task list, and a Shop space whose builds Bob may own. */
const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const made = await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop' }) });
  const shop = (made.body['slug'] ?? (made.body['workspace'] as { slug: string } | undefined)?.slug) as string;
  expect((await t.json(`/api/v1/workspaces/${shop}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: AGENTIC }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  await beat(t.ctx, session, undefined, SEAT);
  return { bob, own: { id: own.id, slug: own.slug }, p, session };
});

async function seeded() {
  const t = await base();
  const { bob, own, p, session } = t.made;
  let n = 0;
  /** A task of Ada's. */
  const task = async (title: string) => (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title, owner: 'me' }, `t${n++}`)).key;
  /** A build with an approved plan, handed to `owner` once approved. */
  const build = async (title: string, owner?: string) => {
    const { key } = await put(t.ctx, p, { kind: 'SB', title, owner: 'me', labels: { size: 'small' }, body: SHAPED }, `b${n++}`);
    await move(t.ctx, p, key, { to: 'shaping' }, `s${n++}`);
    await move(t.ctx, p, key, { to: 'ready' }, `r${n++}`);
    if (owner) await put(t.ctx, p, { item: key, owner }, `o${n++}`);
    return key;
  };
  const waitsOn = (key: string, target: string) => link(t.ctx, p, key, { rel: 'waits-on', target }, `w-${key}-${target}`);
  /** Ada's session gives each item a go, in her words, as a running plan does: each waits on what it waits on. */
  const start = async (goals: readonly string[]) => {
    const ids: string[] = [];
    for (const g of goals) ids.push((await findItem(t.ctx, p, g)).item.id);
    await itemTransaction(t.ctx.db, async (tx) => {
      for (const id of ids) await giveGo(tx, p.orgId, id, { by: p.userId, from: fromLabel(session)!, words: 'Ship the price cache' }, actorOf(session));
    });
    return goals;
  };
  const pass = () => goPass(t.ctx, p.orgId);
  /** The words the newest pass would wake the conversation that started the work with, part by part. */
  const wake = async (keys: readonly string[]) => {
    const r = (await t.ctx.db.query<{ parts: GoNews }>("select e.data -> 'parts' as parts from item_events e join items i on i.id = e.item_id where i.key = any($1::text[]) and e.type = 'told' and e.data ? 'parts' order by e.position desc limit 1", [[...keys]]))[0]!;
    const [, shipped, next, waits] = wakeWords('Ship the price cache', r.parts).split('\n');
    return { shipped, next, waits };
  };
  /** The wake names what waits on its person, and a started item's own card never says it is theirs for the go alone: what waits on them is a card of its own (VAN-3188). */
  const agree = async (keys: readonly string[]) => {
    for (const key of keys) {
      const mover = (await cardOf(t.ctx, p, await findItem(t.ctx, p, key))).moving;
      const own = (await findItem(t.ctx, p, key)).item;
      if (own.class !== 'in-progress' || own.claim) continue;
      expect(mover?.kind === 'person' && mover.who === p.userId && own.go?.move !== 'person').toBe(false);
    }
  };
  return { t, p, bob: bob.principal, task, build, waitsOn, start, pass, wake, agree };
}

describe("the wake of started work says where each open item stands", () => {
  test('a goal that waits on items names each one you move under Waits on you, and who moves the rest under Next', async () => {
    const w = await seeded();
    const price = await w.task('Pick the price source');
    const theirs = await w.build('Open the price feed', 'bob@example.com');
    const cache = await w.build('Cache the prices');
    const show = await w.build('Show the prices');
    await w.waitsOn(cache, price);
    await w.waitsOn(show, theirs);
    const key = await w.start([cache, show]);
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.waits).toMatch(new RegExp(`^Waits on you: ${cache} \\(Cache the prices\\) waits on \\[${price} \\(Pick the price source\\)\\]\\([^)]*/work/${price}\\), which is yours to move\\.$`));
    expect(wake.next).toMatch(new RegExp(`^Next: ${show} \\(Show the prices\\) waits on \\[${theirs} \\(Open the price feed\\)\\]\\([^)]*/work/${theirs}\\), which \\S*bob\\S* moves next\\.$`, 'i'));
    await w.agree(key);
    // It is news to the session that started it: a step of its person's that no wake said yet.
    const [heard] = await listenerBeat(w.t.ctx.db, { orgId: w.p.orgId, userId: w.p.userId, machine: 'laptop-1', apps: ['t3'] });
    expect(heard?.message).toContain(`which is yours to move`);
    // The Inbox asks for the step alone: the started items have no move of their own to offer beside it.
    const { desk } = await readDesk(w.t.ctx, w.p, (slug) => slug);
    expect(desk.rows.map((r) => r.key)).toEqual([price]);
  });

  test('an item that waits only on work others move says who moves it, as work its person started', async () => {
    const w = await seeded();
    const theirs = await w.build('Open the price feed', 'bob@example.com');
    const show = await w.build('Show the prices');
    await w.waitsOn(show, theirs);
    const key = await w.start([show]);
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.waits).toMatch(new RegExp(`^Waits on you: ${show} \\(Show the prices\\) waits on \\[${theirs} .*, which \\S*bob\\S* moves next\\.$`, 'i'));
    expect(wake.next).toBe(`Next: No new item starts until ${show} (Show the prices) ships.`);
    await w.agree(key);
  });

  test('started work whose last item is built and waits on you reads it under Waits on you, and Next says no new item starts until it ships', async () => {
    const w = await seeded();
    const first = await w.task('Pick the price source');
    const last = await w.build('Cache the prices');
    const key = await w.start([first, last]);
    await w.pass();
    // The first goal is under way on the machine; nothing waits on its person.
    expect((await w.wake(key)).waits).toBe('Waits on you: nothing.');
    expect((await w.wake(key)).next).toBe(`Next: ${first} (Pick the price source) starts. Open a worker on it on this machine. ${last} (Cache the prices) starts. Open a worker on it on this machine.`);
    await w.agree(key);
    await move(w.t.ctx, w.p, first, { to: 'done' }, 'd1');
    // Its person built the last goal themselves and holds it.
    await move(w.t.ctx, w.p, last, { to: 'building' }, 'b-last');
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.shipped).toBe(`Shipped: ${first} (Pick the price source) is done.`);
    expect(wake.next).toBe(`Next: No new item starts until ${last} (Cache the prices) ships.`);
    expect(wake.waits).toBe(`Waits on you: ${last} (Cache the prices) waits on you.`);
    await w.agree(key);
  });

  test("a question is news once: a new wording, and the item its wake was kept on closing, never tell its person of it again", async () => {
    const w = await seeded();
    const { session } = w.t.made;
    const first = await w.task('Pick the price source');
    const second = await w.task('Show the prices');
    const keys = await w.start([first, second]);
    await w.pass();
    /** The lines each wake drew for its person, oldest first. */
    const spoke = async () => (await w.t.ctx.db.query<{ parts: GoNews }>("select e.data -> 'parts' as parts from item_events e join item_rows i on i.id = e.item_id where i.key = any($1::text[]) and e.type = 'told' and e.data ? 'parts' and not (e.data ? 'quiet') order by e.position", [[...keys]])).map((r) => r.parts.lines ?? []);
    const before = (await spoke()).length;
    const shape = { header: 'Units', why: 'The page waits on it.', asks: 'choice', choices: [{ label: 'Cents', line: 'Prices show cents.', pick: true, because: 'Every till prints them.' }, { label: 'Whole', line: 'Prices are rounded.' }] } as const;
    await ask(w.t.ctx, session, second, '**Which units do the prices use?**', 'q1', shape);
    await w.pass();
    const question = (await findItem(w.t.ctx, w.p, second)).item.questions[0]!.id;
    expect((await spoke()).slice(before)).toEqual([[{ what: 'asks', key: second, title: 'Show the prices', question }]]);
    await ask(w.t.ctx, session, second, '**Do the prices show cents?**', 'q2', { ...shape, reword: true });
    await w.pass();
    expect((await spoke()).length).toBe(before + 1);
    await move(w.t.ctx, w.p, first, { to: 'done' }, 'd1');
    await w.pass();
    expect((await spoke()).length).toBe(before + 1);
  });

  test("a question a wake asked is read back whole while it waits, and as its person's own answer after", async () => {
    const w = await seeded();
    const { session } = w.t.made;
    const { ctx } = w.t;
    const key = await w.task('Show the prices');
    await ask(ctx, session, key, 'The price page is built. **Which units do the prices use?**', 'q1', { header: 'Units', why: 'The page waits on it.', asks: 'choice', choices: [{ label: 'Cents', line: 'Prices show cents.', pick: true, because: 'Every till prints them.' }, { label: 'Whole', line: 'Prices are rounded.' }] });
    const question = (await findItem(ctx, w.p, key)).item.questions[0]!.id;
    const c = await createConversation(ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-test', SHARED_HOST);
    // Told of twice, it is one question at the place that asked first.
    for (const id of ['m1', 'm2']) await append(ctx.db, c.id, [{ kind: 'sent', id, text: 'It moved.', hub: true, news: [{ what: 'asks', key, title: 'Show the prices', question }, { what: 'needs', key, title: 'Show the prices' }] }]);
    const open = await askedIn(ctx, w.p, c.id);
    // Whose move it is reads at the newest place that said it, while it holds.
    expect(open).toMatchObject([{ id: question, key, places: ['m1', 'm2'], state: 'open', card: { header: 'Units' } }, { id: `move:m1:${key}`, state: 'gone' }, { id: `move:m2:${key}`, state: 'open' }]);
    expect(open[0]?.snooze).toContain('Tomorrow');
    // Its person's snooze, made on any page, holds here: it asks nothing until it comes back.
    await snooze(ctx, w.p, key, 'Tomorrow');
    expect((await askedIn(ctx, w.p, c.id)).map((q) => [q.state, !!q.snoozed, !!q.snooze])).toEqual([['open', true, false], ['gone', false, false], ['open', true, false]]);
    expect((await chiefNews(ctx, w.p, c.id)).lines.some((l) => l.what === 'asks')).toBe(false);
    await unsnooze(ctx, w.p, key);
    // The dock's menu says the same: what waits, then the last thing that happened to each item, never a stop that is over.
    const other = await w.task('Pick the price source');
    const over = await w.task('Open the price feed');
    await append(ctx.db, c.id, [{ kind: 'sent', id: 'm3', text: 'It moved.', hub: true, news: [{ what: 'stopped', key: other, title: 'Pick the price source' }, { what: 'stopped', key: over, title: 'Open the price feed' }] }]);
    await move(ctx, w.p, over, { to: 'done' }, 'd0');
    expect((await chiefNews(ctx, w.p, c.id)).lines).toEqual([{ what: 'asks', key, text: 'The price page is built. Which units do the prices use?' }, { what: 'stopped', key: other, text: 'Pick the price source' }]);
    await append(ctx.db, c.id, [{ kind: 'sent', id: 'm4', text: 'It moved.', hub: true, news: [{ what: 'shipped', key: other, title: 'Pick the price source' }] }]);
    await answerQuestion(ctx, w.p, key, { option: 'Cents' }, 'a1');
    const [after] = await askedIn(ctx, w.p, c.id);
    expect(after).toMatchObject({ id: question, state: 'answered', answer: 'Cents', mine: true });
    expect(after?.card).toBeUndefined();
    await move(ctx, w.p, key, { to: 'done' }, 'd1');
    expect((await askedIn(ctx, w.p, c.id)).map((q) => q.state)).toEqual(['answered', 'gone', 'gone']);
    expect((await chiefNews(ctx, w.p, c.id)).lines).toEqual([{ what: 'shipped', key: other, text: 'Pick the price source' }]);
  });

  test('an item that ships while others go on shows in the chat and starts no turn, and the next message there tells it once', async () => {
    const w = await seeded();
    const { ctx } = w.t;
    const c = await createConversation(ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-test', SHARED_HOST);
    const first = await w.task('Pick the price source');
    const second = await w.task('Show the prices');
    for (const key of [first, second]) {
      const { id } = (await findItem(ctx, w.p, key)).item;
      await itemTransaction(ctx.db, (tx) => giveGo(tx, w.p.orgId, id, { by: w.p.userId, from: fromLabel({ conversation: c.id })!, words: 'Ship the price cache' }, actorOf(w.p)));
    }
    await w.pass();
    const events = (kind: string) => ctx.db.query<{ body: { news?: unknown } }>("select body from sprout_events where conversation_id = $1 and body ->> 'kind' = $2 order by seq", [c.id, kind]);
    const woke = (await events('queued')).length;
    await move(ctx, w.p, first, { to: 'done' }, 'd1');
    await w.pass();
    expect((await events('news')).map((e) => e.body.news)).toEqual([[{ what: 'shipped', key: first, title: 'Pick the price source' }]]);
    expect((await events('queued')).length).toBe(woke);
    const at = { id: c.id, org_id: w.p.orgId };
    await append(ctx.db, c.id, [{ kind: 'sent', id: 'm1', text: 'What is left?' }]);
    expect(await shippedTold(ctx.db, at, 'm1')).toContain(`${first} "Pick the price source"`);
    await append(ctx.db, c.id, [{ kind: 'sent', id: 'm2', text: 'And now?' }]);
    expect(await shippedTold(ctx.db, at, 'm2')).toBeUndefined();
    // Done by hand or not, its release alone says it is live, and a commit no release carried says it is not.
    const { id } = (await findItem(ctx, w.p, first)).item;
    const commit = { repository: 'git.example.com/shop/api', at: '2026-01-05T09:00:00.000Z' };
    await proveItems(ctx, w.p.orgId, new Map([[id, [{ ...commit, sha: 'a'.repeat(40), release: { tag: 'v2.1.0', at: commit.at } }]]]));
    expect(await shippedTold(ctx.db, at, 'm1')).toContain('live in version 2.1.0');
    await proveItems(ctx, w.p.orgId, new Map([[id, [{ ...commit, sha: 'b'.repeat(40) }]]]));
    expect(await shippedTold(ctx.db, at, 'm1')).toContain('not live yet');
    // A message handed again says the same.
    expect(await shippedTold(ctx.db, at, 'm1')).toContain(first);
    await move(ctx, w.p, second, { to: 'done' }, 'd2');
    await w.pass();
    expect((await events('queued')).length).toBe(woke + 1);
  });

  test('two items that wait on nothing both start, whatever their place', async () => {
    const w = await seeded();
    const one = await w.task('Pick the price source');
    const two = await w.task('Show the prices');
    const key = await w.start([one, two]);
    await w.pass();
    const wake = await w.wake(key);
    expect(wake.next).toBe(`Next: ${one} (Pick the price source) starts. Open a worker on it on this machine. ${two} (Show the prices) starts. Open a worker on it on this machine.`);
    expect(wake.waits).toBe('Waits on you: nothing.');
    await w.agree(key);
  });
  test('two checks at once that find the same start tell the Sprout conversation it came from once', async () => {
    const w = await seeded();
    const { ctx } = w.t;
    const c = await createConversation(ctx.db, { orgId: w.p.orgId, userId: w.p.userId }, 'claude-test', SHARED_HOST);
    const { id } = (await findItem(ctx, w.p, await w.task('Pick the price source'))).item;
    await itemTransaction(ctx.db, (tx) => giveGo(tx, w.p.orgId, id, { by: w.p.userId, from: fromLabel({ conversation: c.id })!, words: 'Ship the price cache' }, actorOf(w.p)));
    await Promise.all([w.pass(), goNet(ctx, w.p.orgId), w.pass()]);
    expect(await ctx.db.query("select 1 from sprout_events where conversation_id = $1 and body ->> 'kind' = 'queued'", [c.id])).toHaveLength(1);
  });

  test('a goal that waits, held and let go by the session on it each turn, never wakes that session: it takes nothing back, and the move stays', async () => {
    const w = await seeded();
    const { session } = w.t.made;
    const theirs = await w.build('Open the price feed', 'bob@example.com');
    const show = await w.build('Show the prices');
    await w.waitsOn(show, theirs);
    await w.start([show]);
    await w.pass();
    const woke = async () => (await w.t.ctx.db.query("select 1 from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'woke'", [show])).length;
    const moveOf = async () => (await findItem(w.t.ctx, w.p, show)).item.go?.move;
    const [wokeBefore, moveBefore] = [await woke(), await moveOf()];
    // The session that waits on the goal holds it, then its turn ends, then a wake resumes it: three times over.
    await claim(w.t.ctx, session, show, undefined, 'c-show');
    for (let i = 0; i < 3; i++) {
      await w.pass();
      expect(await moveOf()).toBe(moveBefore);
      await endRun(w.t.ctx, session);
      await w.pass();
      expect((await beat(w.t.ctx, session, undefined, SEAT)).back).toEqual([]);
      await w.pass();
    }
    expect(await woke()).toBe(wokeBefore);
    expect(await moveOf()).toBe(moveBefore);
  });

  test('a goal its waiting session resumes is never started beside it, and starts once that session is gone', () => {
    const goal: Goal = { id: 'g1', key: 'SB-1', title: 'Cache the prices', class: 'in-progress', go: GO, space: 'w1', held: false, busy: false, asked: false, gated: false, questions: [], waits: false, run: 'run-a', ordered: false, mark: null, lapsed: true, settling: false, starts: 0, resumes: true, parts: [], doneStates: ['done'], paused: false, fused: null, scope: null, stands: [] };
    const group = {};
    expect(workOut(group, [goal], [], new Set(), 'laptop-1').start).toEqual([]);
    expect(workOut(group, [{ ...goal, resumes: false }], [], new Set(), 'laptop-1').start.map((g) => g.key)).toEqual(['SB-1']);
  });

  test('an item only its proof moves, whose run let go, never gets a worker, and its move is the hub\'s, not its person\'s', () => {
    const proof = 'the hub, to released once its proof arrives: no person or agent moves it on';
    const stand = { self: true, link: 'SB-1', key: 'SB-1', title: 'Cache the prices', url: '/work/SB-1', mine: false, working: false, hub: true, said: { self: `waits on ${proof}`, item: `which waits on ${proof}` } };
    const goal: Goal = { id: 'g1', key: 'SB-1', title: 'Cache the prices', class: 'in-progress', go: GO, space: 'w1', held: false, busy: false, asked: false, gated: false, questions: [], waits: false, run: 'run-a', ordered: false, mark: null, lapsed: true, settling: false, starts: 0, resumes: false, parts: [], doneStates: ['done'], paused: false, fused: null, scope: null, stands: [stand] };
    const out = workOut({}, [goal], [], new Set(), 'laptop-1');
    expect(out.start).toEqual([]);
    expect(out.moves.get('g1')).toBe('proof');
    expect(out.parts.waits).toEqual([]);
    expect(out.parts.next).toEqual([`SB-1 (Cache the prices) waits on ${proof}.`]);
  });

  test('work says it is done once: proof that reaches a done item later wakes nobody', () => {
    const goal: Goal = { id: 'g1', key: 'SB-1', title: 'Cache the prices', class: 'done', go: GO, space: 'w1', held: false, busy: false, asked: false, gated: false, questions: [], waits: false, run: null, ordered: false, mark: null, lapsed: false, settling: false, starts: 0, resumes: false, parts: [], doneStates: ['done'], paused: false, fused: null, scope: null, stands: [] };
    const group = {};
    const shipped = workOut(group, [goal], [{ item_id: 'g1', position: '1', data: { type: 'moved', from: 'doing', to: 'done', class: 'done' } }], new Set(), 'laptop-1');
    expect([shipped.speaks, shipped.done, shipped.parts.shipped]).toEqual([true, true, ['SB-1 (Cache the prices) is done.', 'Every item you started is done.']]);
    const later = workOut(group, [goal], [{ item_id: 'g1', position: '2', data: { type: 'linked', rel: 'proof', target: 'release:git.example.com/shop/api@v1' } }], new Set(), 'laptop-1');
    expect([later.speaks, later.done, later.log]).toEqual([false, true, []]);
  });
});
