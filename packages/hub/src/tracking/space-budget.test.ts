/** What agents may spend building in a space: what counts on it, what it stops, and what it leaves alone. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { put } from './write.ts';
import { claim } from './work.ts';
import { queue } from './queue.ts';
import { beat, reportCommits } from './liveness.ts';
import { fusesFor } from './fuse.ts';
import { liveSpent, putBudget } from './budget.ts';
import { readBudgets, writeBudgets } from './budget-text.ts';
import { reportSpend } from './spend.ts';
import { placesOf, type Evidence } from './spend-place.ts';
import { spaceUse } from './space-budget.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** Input alone, $4 a million. */
const usd = (n: number) => [{ model: 'claude-opus-5-5', input: n * 250_000, output: 0, cacheRead: 0, cacheWrite: 0 }];

const shop = world(async (t) => {
  const me = await t.bearer('admin');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string; id: string }[])[0]!;
  await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) });
  const id = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws.slug]))[0]!.id;
  const keys: string[] = [];
  for (const [i, title] of ['Cache the prices', 'Read through the cache'].entries()) keys.push((await put(t.ctx, me.principal, { kind: 'SW', title, owner: 'me', delegate: true }, `p${i}`)).key);
  const agent = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const run = (name: string): Principal => ({ ...me.principal, agent: { id: agent.id, label: `vantage on ${agent.host}` }, surface: 'mcp', run: name });
  return { me, slug: ws.slug, id, one: keys[0]!, two: keys[1]!, a: run('run-a'), b: run('run-b') };
});

const none: Evidence = { held: [], commits: [], spaces: new Map([['payments', 'pay'], ['storefront', 'store']]) };
const at = (n: number, changed?: { repository: string; workspace?: string; marks: number }[]) => ({ at: n, ...(changed ? { changed } : {}) });

describe('where a run’s spend goes', () => {
  test('a talk that touched a file or two builds nothing, and a build carries its reading and the item it held', () => {
    expect(placesOf([at(1), at(2, [{ repository: 'r', workspace: 'payments', marks: 2 }])], none)).toEqual([{ kind: 'talking', space: null }, { kind: 'talking', space: null }]);
    const pay = (marks: number) => ({ repository: 'pay', workspace: 'payments', marks });
    const store = (marks: number) => ({ repository: 'store', workspace: 'storefront', marks });
    // Read first, build in one repository, then more in the other, then talk about it.
    expect(placesOf([at(1), at(2, [pay(5)]), at(3, [pay(6), store(9)]), at(4, [pay(6), store(9)])], none).map((p) => p.space)).toEqual(['pay', 'pay', 'store', 'store']);
    // The item it held says more than the repository it changed.
    expect(placesOf([at(1, [pay(5)]), at(9, [pay(9)])], { ...none, held: [{ from: 0, until: 5, space: 'store' }] }).map((p) => p.space)).toEqual(['store', 'store']);
    // A repository no space claims pays from none, and a commit that names an item says where.
    expect(placesOf([at(1, [{ repository: 'tools', marks: 9 }])], none)).toEqual([{ kind: 'building', space: null }]);
    expect(placesOf([at(1)], { ...none, commits: [{ at: 1, space: 'pay' }] })).toEqual([{ kind: 'building', space: 'pay' }]);
  });
});

describe('a space at its limit for builders', () => {
  test('stops new builders there and nobody else, and lets go when the limit goes up', async () => {
    const t = await shop();
    const { me, id, slug, one, two, a, b } = t.made;
    const db = t.ctx.db;
    const org = me.principal.orgId;
    await writeBudgets(t.ctx, me.principal, `- every space: 50 USD a day\n- every space: 500 USD a month\n- space ${slug}: 10 USD a day`);
    await beat(t.ctx, a, undefined);
    // Talk counts on no space, whatever it cost.
    expect((await reportSpend(t.ctx, me.principal, 'run-a', { usage: usd(12), changed: [] })).kept).toBe(true);
    expect((await liveSpent(db, org, { space: id }, new Date(0))).usd).toBe(0);
    // The same run took an item, so all of it was building there.
    await claim(t.ctx, a, one, undefined, 'c1');
    await reportSpend(t.ctx, me.principal, 'run-a', { usage: usd(13), changed: [] });
    expect((await liveSpent(db, org, { space: id }, new Date(0))).usd).toBe(13);
    expect((await spaceUse(db, org)).map((s) => [s.slug, s.today, s.month])).toEqual([[slug, 13, 13]]);

    await beat(t.ctx, b, undefined);
    await expect(claim(t.ctx, b, two, undefined, 'c2')).rejects.toThrow('10 USD today, and 13 USD is used');
    const held = await queue(t.ctx, b);
    expect([held.cards.map((c) => c.key), held.spent]).toEqual([[], 1]);
    // The run at work keeps its item, and is told to finish its step.
    expect((await queue(t.ctx, a)).cards.map((c) => c.key)).toEqual([one]);
    const told = await db.query("select 1 from item_events where type = 'noted' and data ->> 'to' = 'run-a' and data ->> 'text' like 'The limit on what agents may spend building%'");
    expect(told.length).toBe(1);
    const fuses = await fusesFor(t.ctx, org, me.principal.userId);
    expect(fuses.hold({ id: 'x', scope: null, space: id })?.limit).toBe('spend');
    expect(fuses.hold({ id: 'y', scope: null, space: 'another' })).toBeUndefined();

    // A line saved again as it reads changes nothing; the space's own line taken out leaves the one every space gets.
    const text = await readBudgets(t.ctx, me.principal);
    expect(text).toContain(`- space ${slug}: 10 USD a day; 13 USD is used`);
    expect((await writeBudgets(t.ctx, me.principal, text)).status).toBe('unchanged');
    await writeBudgets(t.ctx, me.principal, text.replace(/^- space .*\n/m, ''));
    expect((await claim(t.ctx, b, two, undefined, 'c3')).key).toBe(two);
    // Lifting the day leaves the month.
    await putBudget(db, org, { subject: { space: '*' }, measure: 'money', amount: null, span: 'day' });
    expect(await readBudgets(t.ctx, me.principal)).toContain('- every space: 500 USD a month');
  });

  test('a commit that names an item moves a run that took none to its space', async () => {
    const t = await shop();
    const { me, id, one, a } = t.made;
    await beat(t.ctx, a, undefined);
    await reportSpend(t.ctx, me.principal, 'run-a', { usage: usd(3) });
    const sha = 'a'.repeat(40);
    await reportCommits(t.ctx, { ...a, run: 'run-a' }, [sha], [{ sha, message: 'feat(shop): cache the prices\n\nWork: ' + one, files: ['prices.ts'] }]);
    expect((await liveSpent(t.ctx.db, me.principal.orgId, { space: id }, new Date(0))).usd).toBe(3);
  });
});
