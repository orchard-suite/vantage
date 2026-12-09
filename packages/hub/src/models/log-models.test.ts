/** The models that answer questions across items (VAN-3122, VAN-3123): a read is exact before a worker folds, and a fold, a rebuild, and the migration's fill agree. */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { settleModels, testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { hold, move, put } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { logTime } from '../time/log.ts';
import { eventOf, keyed } from './event-keys.ts';
import { acts } from './agent-acts.ts';
import { firstAt, tallies } from './event-tallies.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** Two runs of an agent, one priced; a person's hold, time, and a move into done. */
async function seeded(): Promise<{ t: TestApp; me: Principal }> {
  const t = await testApp();
  const author = await t.bearer('author');
  const me = author.principal;
  const ws = ((await t.json('/api/v1/workspaces', { headers: author.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: author.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  for (const [i, title] of ['Cache the prices', 'Read through the cache', 'Warm the cache'].entries()) await put(t.ctx, me, { kind: 'SW', title, owner: 'me' }, `p${i}`);
  const agent = await createAgent(t.ctx.db, { orgId: me.orgId, userId: me.userId, name: 'shop', client: 'claude-code', host: 'laptop-1' });
  const run = (id: string): Principal => ({ ...me, agent: { id: agent.id, label: 'shop on laptop-1' }, surface: 'mcp', run: id });
  await claim(t.ctx, run('run-a'), 'AUTH-1', undefined, 'c1');
  await finish(t.ctx, run('run-a'), 'AUTH-1', { run: { summary: 'Prices come from the cache.', proof: ['commit 4242abc'], cost: { amount: 1.5, currency: 'USD', tokens: 900 } } }, 'f1');
  await claim(t.ctx, run('run-b'), 'AUTH-2', undefined, 'c2');
  await finish(t.ctx, run('run-b'), 'AUTH-2', { run: { summary: 'Reads go through the cache.', proof: ['commit 5151bcd'] } }, 'f2');
  await hold(t.ctx, me, 'AUTH-3', undefined, 'h3');
  await logTime(t.ctx, me, [{ day: '2026-11-16', hours: 2, item: 'AUTH-3' }]);
  await move(t.ctx, me, 'AUTH-3', { to: 'doing' }, 'g3');
  await move(t.ctx, me, 'AUTH-3', { to: 'done' }, 'd3');
  return { t, me };
}

const SNAPSHOTS = {
  keys: 'select org_id, key, position::text, at, item_id from event_keys order by key, position',
  acts: 'select position::text, org_id, at, item_id, kind_id, type, run, agent_id, actor_id, claim_agent, back, priced, amount::text, currency, tokens::text from agent_acts order by position',
  tallies: 'select org_id, hour, kind_id, type, actor_kind, n::text, bytes::text, first_at from event_tallies order by org_id, hour, kind_id, type, actor_kind',
};

const snapshot = async (t: TestApp): Promise<Record<string, unknown[]>> =>
  Object.fromEntries(await Promise.all(Object.entries(SNAPSHOTS).map(async ([k, sql]) => [k, await t.ctx.db.query(sql)] as const)));

/** What each model answers for the house: a run's events, its spend, and the log's counts and start. */
const answers = async (t: TestApp, orgId: string): Promise<unknown[]> => [
  await t.ctx.db.query(`select e.type, e.run from ${keyed('$1', "'run:run-a'")} k ${eventOf('k', 'e')} order by e.position`, [orgId]),
  await t.ctx.db.query(`select e.type from ${keyed('$1', "'done'")} k ${eventOf('k', 'e')}`, [orgId]),
  await t.ctx.db.query(`select a.run, a.priced, a.amount::text, a.tokens::text from ${acts('$1')} a where a.type = 'ran' order by a.position`, [orgId]),
  await t.ctx.db.query(`select type, sum(n)::int as n from ${tallies('$1')} t group by type order by type`, [orgId]),
  await t.ctx.db.query(`select ${firstAt('$1')} as at`, [orgId]),
];

describe('the models of the log', () => {
  test('a read is the same before a worker folds and after, and a rebuild and the migration fill what the folds kept', async () => {
    const { t, me } = await seeded();
    const before = await answers(t, me.orgId);
    const ofRun = before[0] as { type: string; run: string }[];
    expect(ofRun.map((e) => e.type)).toEqual(expect.arrayContaining(['claimed', 'ran']));
    expect(ofRun.every((e) => e.run === 'run-a')).toBe(true);
    expect(before[1]).toEqual([{ type: 'moved' }]);
    expect(before[2]).toEqual([{ run: 'run-a', priced: true, amount: '1.5', tokens: '900' }, { run: 'run-b', priced: false, amount: null, tokens: null }]);
    await settleModels(t.ctx);
    expect(await answers(t, me.orgId)).toEqual(before);
    const folded = await snapshot(t);
    expect(folded['keys']!.length).toBeGreaterThan(0);
    expect(folded['acts']).toHaveLength(4);

    // A model whose shape moved is built again from the whole log.
    await t.ctx.db.query("update feed_bookmarks set version = -1 where name in ('event-keys', 'agent-acts', 'event-tallies')");
    await settleModels(t.ctx);
    expect(await snapshot(t)).toEqual(folded);

    // The migration fills each table as its model builds it.
    const sql = readFileSync(join(import.meta.dir, '../../migrations/0138_event_reads.sql'), 'utf8');
    const fill = sql.slice(sql.indexOf('insert into event_keys'), sql.indexOf('insert into feed_bookmarks'));
    for (const table of ['event_keys', 'agent_acts', 'event_tallies']) await t.ctx.db.query(`delete from ${table}`);
    for (const statement of fill.split(/;\s*\n/).filter((s) => s.trim())) await t.ctx.db.query(statement);
    expect(await snapshot(t)).toEqual(folded);
    expect(await answers(t, me.orgId)).toEqual(before);
  });
});
