/** A commit meets the Done when lines it names, and the hub finishes an item whose every line is met (VAN-3128). */
import { afterEach, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { createWorker } from '../worker/loop.ts';
import type { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { linkCommits } from './commits.ts';
import { criteriaOf } from './criteria.ts';
import { beat } from './liveness.ts';
import { bodyOf } from './read.ts';
import { tick } from './tick.ts';
import { claim } from './work.ts';
import { move, put } from './write.ts';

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
const commit = (c: string, work: string[], meets: string[], release?: typeof V1) => ({ sha: sha(c), at: '2026-11-02T10:00:00Z', title: `change ${c}`, files: [{ path: `src/${c}.ts` }], work, meets, ...(release ? { release } : {}) });
const BODY = '## Done when\n\n- Prices answer from the cache.\n- The cache empties on a price change.\n- (live) A price shows in under a second on the running shop.\n';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

async function seeded() {
  const t = await testApp();
  opened.push(t);
  const me = await t.bearer('author', { admin: true });
  const checker = await t.bearer('checker');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  await t.ctx.db.query(`insert into grants (id, org_id, workspace_id, subject_kind, subject_id, role) select 'g1', org_id, id, 'user', $1, 'author' from workspaces where slug = $2`, [checker.principal.userId, ws]);
  for (const yaml of [KINDS, TEAM]) expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const created = await t.json(`/api/v1/workspaces/${ws}/connectors`, { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'push', clientId: 'c-git' }) });
  const sourceId = created.body['id'] as string;
  const push = async (commits: { sha: string }[]): Promise<void> => {
    const res = await t.json(`/api/v1/connector/${sourceId}/batches`, { method: 'POST', headers: await t.connector('c-git'), body: JSON.stringify({ partial: true, entities: [], changes: [{ repository: REPO, branch: 'main', head: commits.at(-1)!.sha, commits }] }) });
    expect(res.status).toBe(202);
    await createWorker(t.ctx).drain();
  };
  const row = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const agent = { ...me.principal, agent: { id: row.id, label: 'vantage on laptop-1' } };
  return { t, p: me.principal, checker: checker.principal, agent, push };
}

async function lines(t: TestApp, p: Parameters<typeof findItem>[1], ref: string) {
  const { item } = await findItem(t.ctx, p, ref);
  return criteriaOf(await bodyOf(t.ctx, item), item.ticks);
}

describe('commits meet lines, and the hub finishes', () => {
  test('a Meets line ticks its code line with the commit; a live line stays open and holds the item until a check meets it, then it ships', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await push([commit('a', ['PLAN-1'], ['PLAN-1#1'])]);
    let list = await lines(t, p, 'PLAN-1');
    expect(list.map((c) => c.tick?.evidence)).toEqual([{ commit: `${REPO}@${sha('a').slice(0, 8)}` }, undefined, undefined]);
    // A met line is progress; nobody holds the item, so it stays where it starts (VAN-3136).
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('planned');

    // A release carries both commits; the live line is still open, so the item is not finished.
    await push([commit('a', ['PLAN-1'], ['PLAN-1#1'], V1), commit('b', ['PLAN-1'], ['PLAN-1#2'], V1)]);
    list = await lines(t, p, 'PLAN-1');
    expect(list.map((c) => !!c.tick)).toEqual([true, true, false]);
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('planned');

    // The check meets the last line: the hub reports it done, and the release it already has ships it.
    await tick(t.ctx, p, 'PLAN-1', { criterion: 3, check: 'https://shop.example.com/health' }, 't1');
    const item = (await findItem(t.ctx, p, 'PLAN-1')).item;
    expect(item.state).toBe('shipped');
  });

  test('every line met before the release waits for it, and the release finishes it', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: '## Done when\n\n- Prices answer from the cache.\n' }, 'r1');
    await push([commit('a', ['PLAN-1'], ['PLAN-1#1'])]);
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('planned');
    await push([commit('a', ['PLAN-1'], ['PLAN-1#1'], V1)]);
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('shipped');
  });

  test('a planned item whose first commits arrive released, meeting every line, ships in one pass, held or not', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: '## Done when\n\n- Prices answer from the cache.\n- The cache empties on a price change.\n' }, 'r1');
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('planned');
    await push([commit('a', ['PLAN-1'], ['PLAN-1#1', 'PLAN-1#2'], V1)]);
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('shipped');
  });

  test('an item with no Done when is never finished by the hub', async () => {
    const { t, p, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: 'The shop reads prices from a cache.' }, 'r1');
    await push([commit('a', ['PLAN-1'], [], V1)]);
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.state).toBe('planned');
  });

  test('agentic work whose lines are met and released passes its check by proof and ships (VAN-3135)', async () => {
    const { t, p, checker, push } = await seeded();
    await put(t.ctx, p, { kind: 'TW', title: 'Cache the prices', owner: 'me', labels: { size: 'small' }, body: '## Done when\n\n- A price shows in a second.\n' }, 'p1');
    await move(t.ctx, p, 'TW-1', { to: 'shaping' }, 'm1');
    await move(t.ctx, p, 'TW-1', { to: 'ready' }, 'm2');
    await move(t.ctx, checker, 'TW-1', { to: 'building' }, 'm3');
    await push([commit('a', ['TW-1'], ['TW-1#1'], V1)]);
    const moves = (await t.ctx.db.query<{ m: string }>("select (data->>'from') || ' > ' || (data->>'to') || ': ' || coalesce(data->>'note', '') as m from item_events where type = 'moved' and item_id = (select id from items where key = 'TW-1') order by position")).map((r) => r.m);
    expect(moves).toContain('building > verifying: every line of its Done when is met');
    expect(moves.some((m) => m.startsWith('verifying > shipping: its proof passed the check'))).toBe(true);
    expect((await findItem(t.ctx, p, 'TW-1')).item.state).toBe('done');
  });

  test('a line the commit cannot meet is a warning for the run: a place the list lacks, a live line, a person line', async () => {
    const { t, p } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: `${BODY}- (person) The shop's owner likes the new speed.\n` }, 'r1');
    const out = await linkCommits(t.ctx, p.orgId, [{ repository: REPO, branch: 'main', head: sha('a'), commits: [commit('a', ['PLAN-1'], ['PLAN-1#9', 'PLAN-1#3', 'PLAN-1#4'])] }], '2026-11-02T10:00:00Z');
    expect(out.unknown).toEqual([
      `commit ${REPO}@${sha('a').slice(0, 8)} says it meets PLAN-1#9, and PLAN-1 has 4 lines in its Done when`,
      `commit ${REPO}@${sha('a').slice(0, 8)} says it meets PLAN-1#3, a live line: a check against a running system meets it`,
      `commit ${REPO}@${sha('a').slice(0, 8)} says it meets PLAN-1#4, a person line: only a person ticks it`,
    ]);
    expect((await lines(t, p, 'PLAN-1')).every((c) => !c.tick)).toBe(true);
  });
});

describe('a commit claims for its session', () => {
  test('a commit a beating run stands on claims the item nobody holds for that run; one held stays with its holder', async () => {
    const { t, p, agent, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices empty on a change', body: BODY }, 'r2');
    const other = { ...agent, run: 'run-b' };
    await beat(t.ctx, other, { repository: REPO, commit: sha('c') });
    await claim(t.ctx, other, 'PLAN-2', undefined, 'c1');
    const session = { ...agent, run: 'run-a' };
    await beat(t.ctx, session, { repository: REPO, branch: 'main', commit: sha('b') });
    await push([commit('a', ['PLAN-1', 'PLAN-2'], []), commit('b', ['PLAN-1', 'PLAN-2'], [])]);
    expect((await findItem(t.ctx, p, 'PLAN-2')).item.claim?.run).toBe('run-b');
    const claimed = (await findItem(t.ctx, p, 'PLAN-1')).item;
    expect(claimed.claim?.run).toBe('run-a');
    expect(claimed.claim?.agentId).toBe(agent.agent.id);
  });

  test('a commit no live run stands on claims nothing', async () => {
    const { t, p, agent, push } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', body: BODY }, 'r1');
    await beat(t.ctx, { ...agent, run: 'run-a' }, { repository: REPO, commit: sha('f') });
    await push([commit('a', ['PLAN-1'], [])]);
    expect((await findItem(t.ctx, p, 'PLAN-1')).item.claim).toBeNull();
  });
});

describe('a person line', () => {
  test('only its owner ticks an unnamed one, never an agent', async () => {
    const { t, p, checker, agent } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- (person) The shop owner likes the speed.\n- Prices answer from the cache.\n' }, 'r1');
    expect((await refusal(tick(t.ctx, agent, 'PLAN-1', { criterion: 1, note: 'they said so' }, 't1'))).message).toContain('never an agent');
    expect((await refusal(tick(t.ctx, checker, 'PLAN-1', { criterion: 1, note: 'they said so' }, 't2'))).message).toContain("the owner's to tick");
    await tick(t.ctx, agent, 'PLAN-1', { criterion: 2, commit: sha('a') }, 't3');
    await tick(t.ctx, p, 'PLAN-1', { criterion: 1, note: 'I tried it; it is fast' }, 't4');
    expect((await lines(t, p, 'PLAN-1')).every((c) => !!c.tick)).toBe(true);
  });

  test('a named one is ticked by that person alone, not even the owner', async () => {
    const { t, p, checker } = await seeded();
    await put(t.ctx, p, { kind: 'PLAN', title: 'Prices answer from a cache', owner: 'me', body: '## Done when\n\n- (person: checker@example.com) The prices look right.\n' }, 'r1');
    expect((await refusal(tick(t.ctx, p, 'PLAN-1', { criterion: 1, note: 'looks right' }, 't1'))).message).toContain("checker@example.com's to tick");
    await tick(t.ctx, checker, 'PLAN-1', { criterion: 1, note: 'checked the list' }, 't2');
    expect((await lines(t, p, 'PLAN-1'))[0]!.tick).toBeDefined();
  });
});
