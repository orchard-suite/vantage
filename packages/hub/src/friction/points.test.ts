/** Friction points (VAN-3196): one write adds a point, the worker and the hub's judge count it into a person's days, and only its writer or a Friction room admin changes it. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { write } from '../text/change.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { ask } from '../tracking/questions.ts';
import { link, put } from '../tracking/write.ts';
import type { JsonAsk } from '../writing/title-judge.ts';
import { keepHistory, scorePass } from './days.ts';
import { pointsWorse } from './point-watch.ts';
import { readPoints } from './point-reads.ts';
import { keepWatched } from './watched.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const SHAPE = { header: 'Region', why: 'The deploy waits on it.', words: true, asks: 'yours' } as const;

let t: TestApp;
let ada: Principal;
let ben: Principal;
let agent: Principal;

beforeAll(async () => {
  t = await testApp();
  const a = await t.bearer('ada');
  ada = a.principal;
  ben = (await t.bearer('ben')).principal;
  const ws = ((await t.json('/api/v1/workspaces', { headers: a.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: a.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, ada, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
  await put(t.ctx, ada, { kind: 'SW', title: 'Show the cached prices', owner: 'me' }, 'p2');
  const laptop = await createAgent(t.ctx.db, { orgId: ada.orgId, userId: ada.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  agent = { ...ada, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
});
afterAll(() => t.ctx.db.close());

const writePoint = async (p: Principal, slug: string, text: string) => (await write(t.ctx, p, [{ address: `friction/points/${slug}`, text }], undefined, { surface: 'mcp' }))[0]!;
const read = async (p: Principal, slug: string) => (await readThing(t.ctx, p, parseAddress(`friction/points/${slug}`))).text;

describe('a friction point', () => {
  test('counted from history or by the judge, it reaches its person\'s days; one the judge has not read reads missing, never zero', async () => {
    const filed = await writePoint(ada, 'filed-by-me', 'costs: Items a person files\ncounted: { from: history, event: created, whose: by }\nbetter: lower\nnamed by: SHOP-2001\n');
    expect(filed.status).toBe('created');
    const judged = await writePoint(ada, 'region-asks', 'costs: Questions about a region an agent could look up\ncounted: { from: judge, of: questions, question: Could the agent have looked this up? }\nbetter: lower\nnamed by: SHOP-2001\n');
    expect(judged.status).toBe('created');
    await ask(t.ctx, agent, 'ADA-1', 'Which region holds the cache?', 'a1', SHAPE);
    await ask(t.ctx, agent, 'ADA-2', 'Which page shows the prices?', 'a2', { ...SHAPE, header: 'Page' });
    await keepHistory(t.ctx.db, ada.orgId, ada.userId, new Date(Date.now() - 86_400_000));
    expect(await read(ada, 'filed-by-me')).toContain('today: "2"');
    expect(await read(ada, 'region-asks')).toContain('today: missing');
    // The judge says yes to the first card alone, and each card is read once.
    const judge: JsonAsk = async (r) => ({ verdicts: [...r.prompt.matchAll(/<card n="(\d+)">\n([^\n]*)/g)].map((m) => ({ n: Number(m[1]), yes: m[2]!.includes('ADA-1'), why: 'it names a region' })) });
    expect(await readPoints(t.ctx, judge)).toBe(2);
    expect(await readPoints(t.ctx, judge)).toBe(0);
    await keepHistory(t.ctx.db, ada.orgId, ada.userId, new Date(Date.now() - 86_400_000));
    expect(await read(ada, 'region-asks')).toContain('today: 1 of 2');
    // Another person reads their own number, never ada's.
    expect(await read(ben, 'filed-by-me')).toContain('today: "0"');
    // A wait between two items one conversation filed is late only when its person spoke there again before it was linked (VAN-3218).
    const [count, chart, remind] = [await put(t.ctx, agent, { kind: 'SW', title: 'Count the carts', owner: 'me' }, 'p3'), await put(t.ctx, agent, { kind: 'SW', title: 'Chart the carts', owner: 'me' }, 'p4'), await put(t.ctx, agent, { kind: 'SW', title: 'Send the cart reminder', owner: 'me' }, 'p5')];
    await link(t.ctx, agent, chart.key, { rel: 'waits-on', target: count.key }, 'w1');
    await t.ctx.db.query(
      `insert into journal_turns (id, org_id, user_id, workspace_id, source, conversation, started_at, ended_at, words, chars, woken, areas)
       select 'turn-2', $1, $2, (select id from workspaces where org_id = $1 limit 1), 'laptop', 'run-1', max(at) + interval '1 microsecond', max(at) + interval '1 microsecond', '', 0, false, '{}' from item_events where org_id = $1`,
      [ada.orgId, ada.userId],
    );
    await link(t.ctx, agent, remind.key, { rel: 'waits-on', target: count.key }, 'w2');
    await keepHistory(t.ctx.db, ada.orgId, ada.userId, new Date(Date.now() - 86_400_000));
    expect(await read(ada, 'unheld-dependencies')).toContain('today: "1"');
    // A count added later reads its real number on the days before it, never zero: the pass works every kept day out again.
    await scorePass(t.ctx.db);
    await t.ctx.db.query(
      `insert into journal_turns (id, org_id, user_id, workspace_id, source, conversation, started_at, ended_at, words, chars, woken, areas)
       select 'turn-old', $1, $2, (select id from workspaces where org_id = $1 limit 1), 'laptop', 'old', now() - interval '10 days', now() - interval '10 days', '', 0, false, '{}'`,
      [ada.orgId, ada.userId],
    );
    const before = async (): Promise<number> => (await t.ctx.db.query<{ n: number }>(`select coalesce(sum(n), 0)::int as n from person_days where user_id = $1 and measure = 'typed' and day < current_date - 5`, [ada.userId]))[0]!.n;
    await scorePass(t.ctx.db);
    expect(await before()).toBe(0);
    await writePoint(ada, 'links-by-me', 'costs: Links a person makes\ncounted: { from: history, event: linked, whose: by }\nbetter: lower\nnamed by: SHOP-2001\n');
    await scorePass(t.ctx.db);
    expect(await before()).toBe(1);
  });

  test('a watched number of the hub itself is kept by day, raised only once three days break its target, names the release that did it, and stops on its last day', async () => {
    const day = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    for (const [n, errors] of [[0, 0], [1, 9], [2, 9], [3, 9], [4, 0]] as const) await t.ctx.db.query("insert into load_days (day, kind, name, calls, errors) values ($1, 'job', 'stock-count', 100, $2)", [day(n), errors]);
    await t.ctx.db.query("insert into hub_releases (version, at) values ('9.1.0', $1::date + interval '12 hours')", [day(3)]);
    const unknown = await writePoint(ada, 'stock-none', 'costs: x\ncounted: { from: load, of: job, name: stock-c, number: errors }\nbetter: lower\nnamed by: SHOP-2001\n');
    expect([unknown.status, unknown.message]).toEqual(['refused', expect.stringContaining('it has stock-count')]);
    const made = await writePoint(ada, 'stock-fails', 'costs: Stock counts that fail\ncounted: { from: load, of: job, name: stock-count, number: errors }\nbetter: lower\ntarget: 0.05\nnamed by: SHOP-2001\n');
    expect(made.status).toBe('created');
    expect(await pointsWorse(t.ctx.db, ada.orgId)).toEqual([]);
    await t.ctx.db.query("update friction_points set start_day = $1 where slug = 'stock-fails'", [day(5)]);
    await t.ctx.db.query("insert into watch_days (org_id, slug, day, n, of) values ($1, 'stock-fails', $2, 9, 100), ($1, 'stock-fails', $3, 0, 100) on conflict do nothing", [ada.orgId, day(3), day(4)]);
    expect(await keepWatched(t.ctx)).toBeGreaterThan(0);
    const [worse, ...more] = await pointsWorse(t.ctx.db, ada.orgId);
    expect(more).toEqual([]);
    expect(worse).toMatchObject({ slug: 'stock-fails', now: '27 of 300', watch: { heldTo: 'held to 5% of calls', turned: day(3), release: '9.1.0' } });
    await t.ctx.db.query("update friction_points set watch_until = $1 where slug = 'stock-fails'", [day(1)]);
    expect(await pointsWorse(t.ctx.db, ada.orgId)).toEqual([]);
    expect(await keepWatched(t.ctx)).toBe(0);
  });

  test('only its writer or a Friction room admin changes it, and a point Vantage ships keeps how it is counted', async () => {
    await writePoint(ada, 'my-point', 'costs: Something\ncounted: { from: not yet, why: nothing keeps it }\nbetter: lower\nnamed by: SHOP-2001\n');
    const theirs = await writePoint(ben, 'my-point', 'costs: Something else\ncounted: { from: not yet, why: nothing keeps it }\nbetter: lower\nnamed by: SHOP-2001\n');
    expect([theirs.status, theirs.message]).toEqual(['refused', expect.stringContaining('whoever added it')]);
    const admin = (await t.bearer('cy', { admin: true })).principal;
    const shipped = await writePoint(admin, 'machine-steps', 'costs: Steps handed to a person that a machine could have done, where their part was only a yes or a fact\ncounted: { from: not yet, why: x }\nbetter: lower\nnamed by: ORC-2007\n');
    expect([shipped.status, shipped.message]).toEqual(['refused', expect.stringContaining('ships with Vantage')]);
    expect(await read(ada, 'machine-steps')).toContain('n: 29');
  });
});
