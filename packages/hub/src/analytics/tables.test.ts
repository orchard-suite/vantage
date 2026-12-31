/** The counted facts as summarised tables for Orrery datasets (VAN-3081): { columns, rows }, at the reader's reach, under what one tool call carries. */
import { describe, expect, test } from 'bun:test';
import { world, type TestApp } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { createAgent } from '../auth/agents.ts';
import { put, move } from '../tracking/write.ts';
import { claim, finish } from '../tracking/work.ts';
import { dayOf } from '../day.ts';
import { weekStart } from '../insights/work-facts.ts';
import { countPass } from './count.ts';
import { TABLE_BYTES } from './tables.ts';

const kind = (prefix: string): string => `title: ${prefix} work\nkind: { prefix: ${prefix}, name: ${prefix} work, base: work-item }\nviews: []\n`;

/** Three people, each with a work kind in their own space; ada's agent shipped one item and bob's two. */
const shipping = world(async (t) => {
  const boss = await t.bearer('boss', { admin: true });
  const ada = await t.bearer('ada', { admin: false });
  const bob = await t.bearer('bob', { admin: false });
  for (const [who, prefix] of [[ada, 'SW'], [bob, 'BW']] as const) {
    expect((await t.json(`/api/v1/workspaces/${who.principal.subject}/documents`, { method: 'POST', headers: who.headers, body: JSON.stringify({ yaml: kind(prefix) }) })).status).toBe(201);
  }
  const agent = async (who: typeof ada, run: string): Promise<Principal> => {
    const a = await createAgent(t.ctx.db, { orgId: who.principal.orgId, userId: who.principal.userId, name: `${who.principal.subject}-agent`, client: 'claude-code', host: 'laptop-1' });
    return { ...who.principal, agent: { id: a.id, label: `${who.principal.subject}-agent on laptop-1` }, surface: 'mcp', run };
  };
  const ship = async (p: Principal, owner: Principal, prefix: string, n: number): Promise<void> => {
    const key = (await put(t.ctx, owner, { kind: prefix, title: `Item ${n}` }, `p-${prefix}${n}`)).key;
    await claim(t.ctx, p, key, undefined, `c-${key}`);
    await move(t.ctx, p, key, { to: 'doing' }, `d-${key}`);
    await finish(t.ctx, p, key, { move: 'done', run: { summary: 'Done.', proof: ['commit abc1234'] } }, `f-${key}`);
  };
  await ship(await agent(ada, 'run-ada'), ada.principal, 'SW', 1);
  const bobs = await agent(bob, 'run-bob');
  await ship(bobs, bob.principal, 'BW', 1);
  await ship(bobs, bob.principal, 'BW', 2);
  await countPass(t.ctx.db);
  return { boss, ada, bob };
});

type Bearer = Awaited<ReturnType<TestApp['bearer']>>;

/** A viewer automation token over every workspace its maker belongs to (*), or over the whole estate, as an estate's runner holds. */
async function token(t: TestApp, who: Bearer, workspace = '*'): Promise<Record<string, string>> {
  const r = await t.json('/api/v1/tokens', { method: 'POST', headers: who.headers, body: JSON.stringify({ name: 'orrery datasets', kind: 'automation', workspace, role: 'viewer' }) });
  expect(r.status).toBe(201);
  return { authorization: `Bearer ${String(r.body['token'])}` };
}

describe('analytics tables', () => {
  test("a table is { columns, rows } at the token's reach: a member's never counts a space they cannot open, an admin's reads the estate", async () => {
    const t = await shipping();
    const { ada, boss } = t.made;
    const read = async (h: Record<string, string>, id: string, q = '') => t.json(`/api/v1/analytics/tables/${id}${q}`, { headers: h });
    const mine = await read(await token(t, ada), 'vantage_runs_weekly');
    expect(mine.status).toBe(200);
    expect(Object.keys(mine.body)).toEqual(['columns', 'rows']);
    const cols = (mine.body['columns'] as { id: string }[]).map((c) => c.id);
    expect(cols).toEqual(['week', 'agent', 'machine', 'person', 'runs', 'items_worked', 'shipped', 'came_back']);
    const rows = mine.body['rows'] as unknown[][];
    expect(rows.map((r) => [r[1], r[4], r[6]])).toEqual([['ada-agent', 1, 1]]);
    expect(String(rows[0]![0])).toBe(new Date(Date.parse(`${weekStart(dayOf())}T00:00:00Z`)).toISOString());
    // An admin's token over the whole estate reads every workspace; their * token only the workspaces they belong to.
    const total = async (h: Record<string, string>): Promise<number> => ((await read(h, 'vantage_shipped_weekly')).body['rows'] as unknown[][]).reduce((n, r) => n + Number(r[2]), 0);
    expect(await total(await token(t, boss, 'estate'))).toBe(3);
    expect(await total(await token(t, boss))).toBe(0);
    // Only a Platform admin or an org reader makes one, and only as a viewer.
    const refused = async (who: typeof ada, role: string) => (await t.json('/api/v1/tokens', { method: 'POST', headers: who.headers, body: JSON.stringify({ name: 'x', kind: 'automation', workspace: 'estate', role }) })).status;
    expect(await refused(ada, 'viewer')).toBe(403);
    expect(await refused(boss, 'author')).toBe(403);
    const carol = await t.bearer('carol', { admin: false });
    await t.ctx.db.query('update users set is_reader = true where id = $1', [carol.principal.userId]);
    const readers = await token(t, carol, 'estate');
    // A reader's estate never counts a person's own space (VAN-3203); Bob's counts once it is a team's.
    expect(await total(readers)).toBe(0);
    await t.ctx.db.query("update workspaces set kind = 'team' where slug = 'bob'");
    expect(await total(readers)).toBe(2);
    // It writes nothing, and it stops reaching the estate once its maker no longer reads it.
    expect((await t.json('/api/v1/items/ADA-1/notes', { method: 'POST', headers: readers, body: JSON.stringify({ text: 'x' }) })).status).toBeGreaterThanOrEqual(400);
    await t.ctx.db.query('update users set is_reader = false where id = $1', [carol.principal.userId]);
    expect(await total(readers)).toBe(0);
    // A member cannot ask for the estate.
    expect((await read(await token(t, ada), 'vantage_runs_weekly', '?zoom=estate')).status).toBe(403);
    expect((await read(ada.headers, 'vantage_nothing')).status).toBe(404);
    expect((await read(ada.headers, 'vantage_runs_weekly', '?weeks=53')).status).toBe(400);
  });

  test('a table stays under what one tool call carries, keeping the newest weeks that fit', async () => {
    const t = await shipping();
    const { boss } = t.made;
    const org = boss.principal.orgId;
    await t.ctx.db.query(`insert into agents (id, org_id, user_id, name, client, host) select 'agx' || g, $1, $2, 'agent-' || g, 'claude-code', 'host-' || g from generate_series(1, 120) g`, [org, boss.principal.userId]);
    const ws = (await t.ctx.db.query<{ id: string }>("select id from workspaces where slug = 'boss'"))[0]!.id;
    await t.ctx.db.query(`insert into work_facts (org_id, day, fact, workspace_id, user_id, agent_id, ref) select $1, current_date - 7 - (g % 300), 'run', $2, $3, 'agx' || (1 + (g / 300) % 120), 'r' || g from generate_series(1, 30000) g`, [org, ws, boss.principal.userId]);
    const r = await t.app.request('/api/v1/analytics/tables/vantage_runs_weekly?weeks=52&zoom=estate', { headers: boss.headers });
    const text = await r.text();
    expect(text.length).toBeLessThan(TABLE_BYTES);
    const [kept, asked] = (r.headers.get('x-vantage-weeks') ?? '').split(' of ').map(Number);
    expect(asked).toBe(52);
    expect(kept).toBeLessThan(52);
    expect(kept).toBeGreaterThan(3);
  });
});

describe('what AI cost, as tables', () => {
  test('building stands on the space that pays and talking on none; a member never reads the spend of a space they cannot open, or what stands on none', async () => {
    const t = await shipping();
    const { ada, boss } = t.made;
    const spent = (run: string, kind: string, usd: number, space: string | null) =>
      t.ctx.db.query("insert into run_spend (org_id, run, usage, tokens, usd, spent, kind, workspace_id, paid) select $1, $2, '[]', 1, $3, $3, $4, (select id from workspaces where slug = $5), 'subscription'", [boss.principal.orgId, run, usd, kind, space]);
    await spent('run-ada', 'building', 30, ada.principal.subject);
    await spent('run-bob', 'building', 12, 'bob');
    // Another report of bob's run, the same day: nobody's space.
    await Bun.sleep(1);
    await spent('run-bob', 'talking', 5, null);
    const rows = async (h: Record<string, string>, id: string): Promise<unknown[][]> => (await t.json(`/api/v1/analytics/tables/${id}`, { headers: h })).body['rows'] as unknown[][];
    const estate = await token(t, boss, 'estate');
    expect((await rows(estate, 'vantage_spend_weekly')).map((r) => [r[1], r[3], r[4], r[5], r[6], r[7], r[8], r[9]])).toEqual([
      ['building', null, 30, 0, 1, 'Not shown by name', 30, 0],
      ['building', null, 12, 0, 1, 'Not shown by name', 12, 0],
      ['talking', null, 5, 0, 1, 'Not shown by name', 0, 5],
    ]);
    expect((await rows(estate, 'vantage_spend_daily')).map((r) => r.slice(1))).toEqual([[42, 5, 47, 0]]);
    expect((await rows(estate, 'vantage_spend_totals')).map((r) => r.slice(1))).toEqual([[42, 5, 47, 10.6, 0]]);
    const mine = await token(t, ada);
    expect((await rows(mine, 'vantage_spend_weekly')).map((r) => [r[1], r[4]])).toEqual([['building', 30]]);
    expect((await rows(mine, 'vantage_spend_daily')).map((r) => r.slice(1))).toEqual([[30, 0, 30, 0]]);
    // Beside a gateway, what no agent reported counts, a subscription's use does not, and a member reads none of it.
    await t.ctx.db.query("insert into gateway_reads (org_id, month, read_at) values ($1, '2026-12', now())", [boss.principal.orgId]);
    await t.ctx.db.query("insert into gateway_unreported (org_id, who, month, day, at, usd) values ($1, 'dee@example.com', '2026-12', now()::date, now(), 9)", [boss.principal.orgId]);
    expect((await rows(estate, 'vantage_spend_weekly')).map((r) => [r[1], r[2], r[4], r[10]])).toEqual([['unreported', 'Not reported', 9, 9]]);
    expect(await rows(mine, 'vantage_spend_weekly')).toEqual([]);
  });
});
