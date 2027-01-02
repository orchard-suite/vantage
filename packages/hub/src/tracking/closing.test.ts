/** A commit meets the Done when lines it names, and the hub finishes an item whose every line is met (VAN-3128). */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createWorker } from '../worker/loop.ts';
import type { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { claimMade } from './commit-claim.ts';
import { linkCommits } from './commits.ts';
import { criteriaOf } from './criteria.ts';
import { buildersAtWork } from './fuse.ts';
import { beat, reportCommits } from './liveness.ts';
import { bodyOf } from './read.ts';
import { fileStep } from './step-ask.ts';
import { tick } from './tick.ts';
import { claim } from './work.ts';
import { link, move, put, release } from './write.ts';
import { itemThing } from '../text/items.ts';
import { retirePersonLines } from './person-lines.ts';

const KINDS = `title: Platform roadmap
kind: { prefix: PLAN, name: Platform roadmap, base: roadmap-item }
views: []
`;
const TEAM = `title: Team work
kind: { prefix: TW, name: Team work, base: agentic-work }
views: []
`;
const REPO = 'github.com/acme/shop';
const sha = (c: string): string => c.repeat(40);
const V1 = { tag: 'v1.0.0', at: '2026-11-03T09:00:00Z' };
const commit = (c: string, work: string[], meets: string[], release?: typeof V1, closes: string[] = []) => ({ sha: sha(c), at: '2026-11-02T10:00:00Z', title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, meets, ...(closes.length ? { closes } : {}), ...(release ? { release } : {}) });
const BODY = '## Done when\n\n- Prices answer from the cache.\n- The cache empties on a price change.\n- (live) A price shows in under a second on the running shop.\n';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const shop = world(async (t) => {
  const me = await t.bearer('author', { admin: true });
  const checker = await t.bearer('checker');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2`, [checker.principal.userId, ws]);
  for (const yaml of [KINDS, TEAM]) expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const row = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  return { p: me.principal, checker: checker.principal, sourceId: created.body['id'] as string, agentId: row.id };
});

async function seeded() {
  const t = await shop();
  const { p, checker, sourceId, agentId } = t.made;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', counted: true, head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const agent = { ...p, agent: { id: agentId, label: 'vantage on laptop-1' } };
  return { t, p, checker, agent, push };
}

async function lines(t: TestApp, p: Parameters<typeof findItem>[1], ref: string) {
  const { item } = await findItem(t.ctx, p, ref);
  return criteriaOf(await bodyOf(t.ctx, item), item.ticks);
}

describe('commits meet lines, and the hub finishes', () => {
  test('a Meets line ticks its code line with the commit; a live line stays open and holds the item until a check meets it, then it ships', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await push([commit('a', ['AUTH-1'], ['AUTH-1#1'])]);
    let list = await lines(t, p, 'AUTH-1');
    expect(list.map((c) => c.tick?.evidence)).toEqual([{ commit: `${REPO}@${sha('a').slice(0, 8)}` }, undefined, undefined]);
    // A met line is work that landed; nobody holds the item, so it rests, started (VAN-3136, VAN-3164).
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('resting');

    // A release carries both commits; the live line is still open, so the item is not finished.
    await push([commit('a', ['AUTH-1'], ['AUTH-1#1'], V1), commit('b', ['AUTH-1'], ['AUTH-1#2'], V1)]);
    list = await lines(t, p, 'AUTH-1');
    expect(list.map((c) => !!c.tick)).toEqual([true, true, false]);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('resting');

    // The check meets the last line: the hub reports it done, and the release it already has ships it.
    await tick(t.ctx, p, 'AUTH-1', { criterion: 3, check: 'https://shop.example.com/health' }, 't1');
    const item = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(item.state).toBe('shipped');
  });

  test('every line met waits for the release, which finishes it; first commits that arrive released ship in one pass; no Done when, never finished', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices empty on a change', body: '## Done when\n\n- Prices answer from the cache.\n- The cache empties on a price change.\n' }, 'r2');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices read from a cache', body: 'The shop reads prices from a cache.' }, 'r3');
    const state = async (key: string) => (await findItem(t.ctx, p, key)).item.state;
    // Every line met and waiting on its release is under way, held or not (VAN-3136).
    await push([commit('a', ['AUTH-1'], ['AUTH-1#1'])]);
    expect(await state('AUTH-1')).toBe('building');
    await push([commit('a', ['AUTH-1'], ['AUTH-1#1'], V1)]);
    expect(await state('AUTH-1')).toBe('shipped');
    expect(await state('AUTH-2')).toBe('planned');
    await push([commit('b', ['AUTH-2'], ['AUTH-2#1', 'AUTH-2#2'], V1)]);
    expect(await state('AUTH-2')).toBe('shipped');
    await push([commit('c', ['AUTH-3'], [], V1)]);
    expect(await state('AUTH-3')).toBe('resting');
  });

  test('an epic that waits on another epic finished before it: it stays open, whatever met its lines, and finishes with the work it waits on (VAN-3211)', async () => {
    const { t, p, push } = await seeded();
    const body = '## Done when\n\n- It works.\n';
    await put(t.ctx, p, { kind: 'PLAN', title: 'Teams leave the old tracker', body }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Work moves over', body, parent: 'AUTH-1' }, 'r2');
    await put(t.ctx, p, { kind: 'PLAN', title: 'The help desk runs here', body }, 'r3');
    await link(t.ctx, p, 'AUTH-1', { rel: 'waits-on', target: 'AUTH-3', why: 'A team with a help desk cannot leave without it.' }, 'w1');
    const state = async (key: string) => (await findItem(t.ctx, p, key)).item.state;
    await push([commit('a', ['AUTH-1', 'AUTH-2'], ['AUTH-1#1', 'AUTH-2#1'], V1, ['AUTH-1'])]);
    expect(await state('AUTH-2')).toBe('shipped');
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.class).toBe('in-progress');
    await push([commit('b', ['AUTH-3'], ['AUTH-3#1'], V1)]);
    expect(await state('AUTH-3')).toBe('shipped');
    expect(await state('AUTH-1')).toBe('shipped');
  });

  test('a closing commit leaves the line a person\'s open step blocks, and the item, open', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n- The till reads the cache.\n' }, 'r1');
    await fileStep(t.ctx, p, 'AUTH-1', { steps: [{ title: 'Turn the cache on in the ops console', needs: 'sign-in', because: 'No tool signs in there as them.', body: 'Sign in with your own account, then turn it on.', blocks: 2, unseen: 'The console has no API.', verify: 'Read a price at the till, and see it come from the cache.' }] }, 's1');
    await push([commit('a', ['AUTH-1'], [], V1, ['AUTH-1'])]);
    expect((await lines(t, p, 'AUTH-1')).map((c) => !!c.tick)).toEqual([true, false]);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.class).toBe('in-progress');
  });

  test('agentic work whose lines are met and released passes its check by proof and ships, on a tag or a landing branch (VAN-3135)', async () => {
    const { t, p, checker, push } = await seeded();
    await put(t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: '## Done when\n\n- A price shows in a second.\n' }, 'p1');
    await move(t.ctx, p, 'AUTH-1', { to: 'shaping' }, 'm1');
    await move(t.ctx, p, 'AUTH-1', { to: 'ready' }, 'm2');
    await move(t.ctx, checker, 'AUTH-1', { to: 'building' }, 'm3');
    await push([commit('a', ['AUTH-1'], ['AUTH-1#1'], V1)]);
    const moves = (await t.ctx.db.query<{ m: string }>("select (data->>'from') || ' > ' || (data->>'to') || ': ' || coalesce(data->>'note', '') as m from item_events where type = 'moved' and item_id = (select id from items where key = 'AUTH-1') order by position")).map((r) => r.m);
    expect(moves).toContain('building > verifying: Everything it had to do is done.');
    expect(moves.some((m) => m.startsWith('verifying > shipping: It passed its check'))).toBe(true);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.state).toBe('done');
    // In a repository that releases by landing, it reaches done on the release named after its branch.
    await put(t.ctx, p, { kind: 'TW', title: 'Empty the cache', owner: 'me', labels: { size: 'small' }, body: '## Done when\n\n- A price change empties it.\n' }, 'p2');
    await move(t.ctx, p, 'AUTH-2', { to: 'shaping' }, 'm4');
    await move(t.ctx, p, 'AUTH-2', { to: 'ready' }, 'm5');
    await move(t.ctx, checker, 'AUTH-2', { to: 'building' }, 'm6');
    await push([commit('b', ['AUTH-2'], ['AUTH-2#1'], { tag: 'main', at: '2026-11-02T10:00:00Z' })]);
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.state).toBe('done');
    // A closing commit is all a builder writes: it starts a Ready item, meets every code line still open, and the release ships it.
    await put(t.ctx, p, { kind: 'TW', title: 'Warm the cache', owner: 'me', labels: { size: 'small' }, body: '## Done when\n\n- The cache warms on deploy.\n- A cold read still answers.\n' }, 'p3');
    await move(t.ctx, p, 'AUTH-3', { to: 'shaping' }, 'm7');
    await move(t.ctx, p, 'AUTH-3', { to: 'ready' }, 'm8');
    await push([commit('c', ['AUTH-3'], [], V1, ['AUTH-3'])]);
    expect((await lines(t, p, 'AUTH-3')).map((c) => !!c.tick)).toEqual([true, true]);
    expect((await findItem(t.ctx, p, 'AUTH-3')).item.state).toBe('done');
  });

  test('checks on every line do not finish work whose code is not merged: a live run with no commit, and a commit it made, each hold it (VANW-1456)', async () => {
    const { t, p, agent, push } = await seeded();
    const body = '## Done when\n\n- Prices answer from the cache.\n';
    const state = async (key: string) => (await findItem(t.ctx, p, key)).item.state;
    for (const [i, title] of ['Prices answer from a cache', 'Prices empty on a change', 'The shop turned caching on'].entries()) await put(t.ctx, p, { kind: 'PLAN', title, owner: 'me', body }, `r${i}`);
    const run = { ...agent, run: 'run-a' };
    // A repository whose landings the hub reads, with nothing for these items yet.
    await push([commit('e', [], [])]);
    await beat(t.ctx, run, { repository: REPO, branch: 'main', commit: sha('e') });
    const made = (c: string, key: string) => reportCommits(t.ctx, run, [sha(c).slice(0, 9)], [{ sha: sha(c).slice(0, 9), message: `feat(shop): cache\n\nWork: ${key}`, files: [], repository: REPO }]);
    for (const key of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await claim(t.ctx, run, key, undefined, `c-${key}`);
    await made('a', 'AUTH-1');
    await made('b', 'AUTH-2');
    for (const key of ['AUTH-1', 'AUTH-2', 'AUTH-3']) {
      await tick(t.ctx, run, key, { criterion: 1, check: 'the tests pass here' }, `t-${key}`);
      expect(await state(key)).toBe('building');
    }
    for (const key of ['AUTH-1', 'AUTH-2', 'AUTH-3']) await release(t.ctx, run, key, undefined, `l-${key}`);
    // Work with no code is done once its run lets go; work with a commit waits for the merge, and says so.
    expect(await state('AUTH-3')).toBe('reported');
    expect(await state('AUTH-1')).toBe('resting');
    expect((await itemThing(t.ctx, p, 'AUTH-1')).text).toContain(`to merge commit ${sha('a').slice(0, 9)}`);
    // It lands with its release; the second landed amended, under another hash and after.
    await push([commit('a', ['AUTH-1'], [], V1), { ...commit('c', ['AUTH-2'], [], V1), at: new Date(Date.now() + 60_000).toISOString() }]);
    expect(await state('AUTH-1')).toBe('shipped');
    expect(await state('AUTH-2')).toBe('shipped');
  });

  test('a line the commit cannot meet is a warning for the run: a place the list lacks, a live line', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    const out = await linkCommits(t.ctx, p.orgId, [{ repository: REPO, branch: 'main', head: sha('a'), commits: [commit('a', ['AUTH-1'], ['AUTH-1#9', 'AUTH-1#3'])] }], '2026-11-02T10:00:00Z');
    expect(out.unknown).toEqual([
      `commit ${REPO}@${sha('a').slice(0, 8)} says it meets AUTH-1#9, and AUTH-1 has 3 lines in its Done when`,
      `commit ${REPO}@${sha('a').slice(0, 8)} says it meets AUTH-1#3, a live line: a check against a running system meets it`,
    ]);
    expect((await lines(t, p, 'AUTH-1')).every((c) => !c.tick)).toBe(true);
  });
});

describe('a commit claims for its session', () => {
  test('a commit claims the item nobody holds for the run that said it made it, never a run that only stands on it; one held stays with its holder', async () => {
    const { t, p, agent, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices empty on a change', body: BODY }, 'r2');
    const other = { ...agent, run: 'run-b' };
    await beat(t.ctx, other, { repository: REPO, commit: sha('c') });
    await claim(t.ctx, other, 'AUTH-2', undefined, 'c1');
    // An idle session in the same checkout: its folder stands on the commit another session made.
    const idle = { ...agent, run: 'run-idle' };
    await beat(t.ctx, idle, { repository: REPO, branch: 'main', commit: sha('b') });
    const session = { ...agent, run: 'run-a' };
    await beat(t.ctx, session, { repository: 'github.com/acme/other', branch: 'main', commit: sha('e') });
    await reportCommits(t.ctx, session, [sha('b').slice(0, 9)]);
    await beat(t.ctx, idle, { repository: REPO, branch: 'main', commit: sha('b') });
    await push([commit('a', ['AUTH-1', 'AUTH-2'], []), commit('b', ['AUTH-1', 'AUTH-2'], [])]);
    expect((await findItem(t.ctx, p, 'AUTH-2')).item.claim?.run).toBe('run-b');
    const claimed = (await findItem(t.ctx, p, 'AUTH-1')).item;
    expect(claimed.claim?.run).toBe('run-a');
    expect(claimed.claim?.agentId).toBe(agent.agent.id);
    // The claim gives the item a go, so its builder is counted at work.
    expect((await buildersAtWork(t.ctx.db, p.orgId)).map((b) => b.key)).toContain('AUTH-1');
  });

  test('a commit claims its item the moment it is made, long before it lands; an item another holds or one its session cannot open stays as it is', async () => {
    const { t, p, checker, agent } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices empty on a change', body: BODY }, 'r2');
    await claim(t.ctx, checker, 'AUTH-2', undefined, 'c1');
    const made = (key: string) => [{ sha: sha('a').slice(0, 9), message: `feat(shop): cache\n\nWork: ${key}\nWork: AUTH-2`, files: [], repository: REPO }];
    const stranger = (await t.bearer('stranger')).principal;
    expect(await claimMade(t.ctx, { ...stranger, agent: agent.agent, run: 'run-x' }, made('AUTH-1'))).toEqual([]);
    const session = { ...agent, run: 'run-a' };
    await beat(t.ctx, session, { repository: REPO, branch: 'main', commit: sha('e') });
    expect(await claimMade(t.ctx, session, made('AUTH-1'))).toEqual(['AUTH-1']);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item).toMatchObject({ class: 'in-progress', claim: { run: 'run-a' } });
    expect((await buildersAtWork(t.ctx.db, p.orgId)).map((b) => b.key)).toEqual(['AUTH-1']);
    // Its next commit claims nothing more.
    expect(await claimMade(t.ctx, session, made('AUTH-1'))).toEqual([]);
    // On the agentic base the start is an agent's own move, and the builder never makes it: its commit does, and the end of its claim takes it back.
    await put(t.ctx, p, { kind: 'TW', title: 'Warm the cache', owner: 'me', labels: { size: 'small' }, body: BODY }, 'r3');
    for (const to of ['shaping', 'ready']) await move(t.ctx, p, 'AUTH-3', { to }, `s-${to}`);
    expect(await claimMade(t.ctx, session, made('AUTH-3'))).toEqual(['AUTH-3']);
    expect((await findItem(t.ctx, p, 'AUTH-3')).item).toMatchObject({ state: 'building', claim: { run: 'run-a' } });
    await release(t.ctx, session, 'AUTH-3', undefined, 'x3');
    expect((await findItem(t.ctx, p, 'AUTH-3')).item.state).toBe('ready');
    // A claim by hand starts nothing until its first commit.
    await claim(t.ctx, session, 'AUTH-3', undefined, 'c3');
    expect((await findItem(t.ctx, p, 'AUTH-3')).item.state).toBe('ready');
    expect(await claimMade(t.ctx, session, made('AUTH-3'))).toEqual([]);
    expect((await findItem(t.ctx, p, 'AUTH-3')).item.state).toBe('building');
  });

  test('a commit no live run said it made claims nothing, though a run stands on it', async () => {
    const { t, p, agent, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await beat(t.ctx, { ...agent, run: 'run-a' }, { repository: REPO, commit: sha('a') });
    await push([commit('a', ['AUTH-1'], [])]);
    expect((await findItem(t.ctx, p, 'AUTH-1')).item.claim).toBeNull();
  });
});

describe('a person line retires (VAN-3138)', () => {
  test('a write that adds one is refused, naming the three ways to ask instead; an agent ticks any line', async () => {
    const { t, p, agent } = await seeded();
    const made = await refusal(put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- (person) The shop owner likes the speed.\n' }, 'r1'));
    expect(made.message).toContain('never by a person\'s tick');
    for (const way of ['(ask)', 'waits-on run:', 'check level']) expect(made.message).toContain(way);
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'r2');
    expect((await refusal(put(t.ctx, p, { item: 'AUTH-1', edits: [{ old: '- Prices', new: '- (person: checker@example.com) The prices look right.\n- Prices' }] }, 'r3'))).status).toBe(400);
    await tick(t.ctx, agent, 'AUTH-1', { criterion: 1, note: 'the owner said so in the session' }, 't1');
    expect((await lines(t, p, 'AUTH-1'))[0]!.tick).toBeTruthy();
  });

  test('the pass asks each open one of the person it names, or the owner, in its words, takes it out of the Done when, and runs once', async () => {
    const { t, p, checker } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'r1');
    // As an item stood before VAN-3138, written when the mark was allowed.
    const legacy = '## Done when\n\n- (person) The shop owner likes the speed.\n- Prices answer from the cache.\n- (person: checker@example.com) The prices look right.\n';
    await t.ctx.db.query("insert into item_bodies (id, item_id, text) select 'legacy', id, $1 from item_rows where key = 'AUTH-1'", [legacy]);
    await t.ctx.db.query("update item_rows set body_id = 'legacy' where key = 'AUTH-1'");
    expect(await retirePersonLines(t.ctx.db)).toBe(2);
    const { item } = await findItem(t.ctx, p, 'AUTH-1');
    expect(item.questions.map((q) => [q.text, q.to])).toEqual([
      ['The shop owner likes the speed.', [{ kind: 'user', id: p.userId }]],
      ['The prices look right.', [{ kind: 'user', id: checker.userId }]],
    ]);
    expect((await lines(t, p, 'AUTH-1')).map((c) => c.text)).toEqual(['Prices answer from the cache.']);
    expect(await retirePersonLines(t.ctx.db)).toBe(0);
  });
});
