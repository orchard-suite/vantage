/** Plans (VAN-3211): a person puts any work in a plan, in their own order, and only they say it runs. */
import { describe, expect, test } from 'bun:test';
import { dayOf } from '../day.ts';
import { agent } from '../mcp/testing.ts';
import { SAMPLE_YAML, settleModels, world } from '../testing.ts';
import { asRequest } from '../load/testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { commitItem, itemPart as itemPartOf, itemThing as itemThingOf } from '../text/items.ts';
import { findItem as findItemOf } from './access.ts';
import { runCommand } from './command.ts';
import { listsFor } from './projects.ts';
import { runQuery as runQueryOf } from './query-read.ts';
import { undoRun } from './undo.ts';
import { move as moveOf, put as putOf } from './write.ts';
import { goPass } from './go-check.ts';
import { endPlans } from './plan-run.ts';
import { carriedCounts } from './plans.ts';
import { moveHorizons, nowPlanTitle } from './horizon-move.ts';
import { hubOrder, ranksFor, type Ranked } from './plan-graph.ts';
import { planReview } from './plan-review.ts';
import { planMeasures } from './plan-measures.ts';
import { buildersAtWork } from './fuse.ts';
import { link as linkOf } from './link-write.ts';
import { abort } from './abort.ts';
import { startItem as startItemOf } from './start.ts';
import { readDesk } from '../desk/read.ts';
import { planPageOf as planPageRead } from '../web/plan-page.ts';
import { bringActions, withAlong } from '../web/plan-along.ts';
import { planNeeds } from './plan-along.ts';
import { planRefresh } from '../web/plan-refresh.ts';
import { planLines } from '../web/orchestrate-plans.ts';
import { orchestratePage as orchestratePageOf } from '../web/orchestrate-page.ts';
import { viewAt } from '../web/orchestrate-page-model.ts';
import { runAction as runActionOf } from '../mcp/item-tools.ts';
import { rowFacts } from './row-facts.ts';

// What a person or an agent asks for runs as a request, as it does on a hub; a pass (goPass) runs as the worker's.
const findItem = asRequest(findItemOf);
const itemPart = asRequest(itemPartOf);
const itemThing = asRequest(itemThingOf);
const link = asRequest(linkOf);
const move = asRequest(moveOf);
const orchestratePage = asRequest(orchestratePageOf);
const planPageOf = asRequest(planPageRead);
const put = asRequest(putOf);
const runAction = asRequest(runActionOf);
const runQuery = asRequest(runQueryOf);
const startItem = asRequest(startItemOf);

/** Work builders take, in a list of its own. */
const BUILT = 'title: Built work\nkind: { prefix: BW, name: Built work, base: agentic-work, parts: [BW] }\nviews: []\n';

/** A person with their space's lists, a list of built work, an agent of theirs in a conversation they opened, four tasks, and a draft plan. */
const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; name: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  await t.json(`/api/v1/workspaces/${own.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: BUILT }) });
  const agent = await createAgent(t.ctx.db, { orgId: p.orgId, userId: p.userId, name: 'vantage', client: 'vantage', host: 'laptop-1' });
  const session: Principal = { ...p, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp', run: 'run-a' };
  const tasks = `${own.slug}/tasks`;
  const keys: string[] = [];
  for (const title of ['Cache the prices', 'Show the prices', 'Weigh the basket', 'Ship the basket']) keys.push((await put(t.ctx, p, { kind: tasks, title, owner: 'me' }, `t-${title}`)).key);
  const plan = (await put(t.ctx, p, { kind: `${own.slug}/plans`, title: 'Sprint 1', labels: { goal: 'Prices come from one cache' } }, 'plan-1')).key;
  return { ada, p, own, session, tasks, keys, plan };
});

async function seeded() {
  const t = await desk();
  const { p } = t.made;
  const [one, two, three, four] = t.made.keys as [string, string, string, string];
  const inPlan = async (plan: string): Promise<string[]> => (await runQuery(t.ctx, p, `plan: ${plan}`)).rows.map((r) => r.key);
  const refusal = (act: Promise<unknown>): Promise<string> => act.then(() => 'not refused', (e: Error) => e.message);
  return { t, ...t.made, one, two, three, four, inPlan, refusal };
}

describe('a plan', () => {
  test("work joins a plan by its name at the place a person gave, a query reads it back in that order, and leaving takes it out", async () => {
    const w = await seeded();
    expect((await findItem(w.t.ctx, w.p, w.plan)).item.owner).toEqual({ kind: 'user', id: w.p.userId });
    expect((await put(w.t.ctx, w.p, { item: w.one, plan: 'sprint 1' }, 'a1')).line).toContain(`in ${w.plan} (Sprint 1), last of 1`);
    await put(w.t.ctx, w.p, { item: w.two, plan: w.plan }, 'a2');
    expect((await put(w.t.ctx, w.p, { item: w.three, plan: w.plan, place: { before: w.two } }, 'a3')).line).toContain(`before ${w.two} of 3`);
    expect(await w.inPlan(w.plan)).toEqual([w.one, w.three, w.two]);
    // The same place again changes nothing; a new place in the same plan is a move, never a second join.
    expect((await put(w.t.ctx, w.p, { item: w.three, plan: w.plan, place: { after: w.one } }, 'a4')).status).toBe('unchanged');
    expect((await put(w.t.ctx, w.p, { item: w.two, plan: w.plan, place: 'first' }, 'a5')).line).toContain(`moved in ${w.plan} (Sprint 1), first of 3`);
    expect(await w.inPlan(w.plan)).toEqual([w.two, w.one, w.three]);
    const card = (await itemThing(w.t.ctx, w.p, w.three)).text;
    expect(card).toContain(`plan: ${w.plan}\n`);
    expect(card).toContain(`planned: 3 of 3 in ${w.plan} (Sprint 1), draft`);
    // A draft with no start day is no ask on its owner's Inbox; one whose day came is.
    const asked = async (): Promise<boolean> => (await readDesk(w.t.ctx, w.p, (s) => s)).desk.rows.some((r) => r.key === w.plan);
    expect(await asked()).toBe(false);
    await put(w.t.ctx, w.p, { item: w.plan, labels: { start: dayOf() } }, 'day1');
    expect(await asked()).toBe(true);
    const backlog = async (): Promise<string[]> => (await runQuery(w.t.ctx, w.p, `kind: ${w.tasks} plan: none`)).rows.map((r) => r.key).sort();
    expect(await backlog()).toEqual([w.four]);
    expect((await runQuery(w.t.ctx, w.p, `kind: ${w.tasks} plan: * columns: plan sort: key`)).rows.map((r) => r.columns?.['plan'])).toEqual([w.plan, w.plan, w.plan]);
    // A plan is not work: it is in no plan's list, and never joins one.
    expect(await w.refusal(put(w.t.ctx, w.p, { item: w.plan, plan: w.plan }, 'a6'))).toContain('a plan holds work, never another plan');
    expect((await put(w.t.ctx, w.p, { item: w.one, plan: null }, 'a7')).line).toContain(`out of ${w.plan} (Sprint 1)`);
    expect([await w.inPlan(w.plan), await backlog()]).toEqual([[w.two, w.three], [w.one, w.four].sort()]);
    const said = (await w.t.ctx.db.query<{ data: { named: string; plan: unknown } }>("select e.data from item_events e join items i on i.id = e.item_id where i.key = $1 and e.type = 'planned' order by e.position", [w.one])).map((r) => [r.data.named, r.data.plan === null]);
    expect(said).toEqual([[`${w.plan} (Sprint 1)`, false], [`${w.plan} (Sprint 1)`, true]]);
  });

  test('a command plans what a query finds, an item text moves by its plan line, and an epic is refused with the command that adds its work', async () => {
    const w = await seeded();
    const a = await runCommand(w.t.ctx, w.p, `kind: ${w.tasks} prices | plan: ${w.plan}`, 'c1');
    expect([a.changed, a.refused]).toEqual([2, 0]);
    expect(await w.inPlan(w.plan)).toEqual([w.one, w.two]);
    const next = (await put(w.t.ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Sprint 2' }, 'plan-2')).key;
    const text = (await itemThing(w.t.ctx, w.p, w.two)).text;
    await commitItem(w.t.ctx, w.p, { create: false, key: w.two }, text.replace(`plan: ${w.plan}\n`, `plan: ${next}\n`), undefined);
    expect([await w.inPlan(w.plan), await w.inPlan(next)]).toEqual([[w.one], [w.two]]);
    await put(w.t.ctx, w.p, { item: w.four, parent: w.three }, 'part');
    expect(await w.refusal(put(w.t.ctx, w.p, { item: w.three, plan: w.plan }, 'e1'))).toContain(`an epic is never in a plan: its work is (VAN-3211). Add its work: {"command": "parent: ${w.three} state: open | plan: ${w.plan}"}`);
    expect((await put(w.t.ctx, w.p, { item: w.four, plan: w.plan }, 'e2')).status).toBe('done');
    // The Plan menu reads the same rule before it writes: an epic offers only its parts in no plan, so it never sends what the hub refuses.
    const facts = await rowFacts(w.t.ctx, w.p, [w.three, w.four]);
    expect(facts.get(w.three)).toMatchObject({ type: { text: 'Epic' }, epic: { free: [], planned: 1 } });
    expect(facts.get(w.four)?.plan).toMatchObject({ key: w.plan, place: 2, of: 2, state: 'draft' });
    // The item tool takes the same change, with its place.
    const hub = await agent(w.t, w.ada.headers);
    expect(await hub.call('vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: w.four, plan: w.plan, place: 'first' }, { item: w.one, plan: 'none' }] } })).toContain('out of');
    expect(await w.inPlan(w.plan)).toEqual([w.four]);
  });

  test("a running plan takes work only from its owner's own hand, a closed plan takes none, and an agent working by itself changes no plan", async () => {
    const w = await seeded();
    // An agent in a conversation its person opened fills a draft on their word, and its run's change is undone as one.
    expect((await put(w.t.ctx, w.session, { item: w.one, plan: w.plan }, 's1')).status).toBe('done');
    await undoRun(w.t.ctx, w.p, 'run-a', {}, 'u1');
    expect(await w.inPlan(w.plan)).toEqual([]);
    await put(w.t.ctx, w.session, { item: w.one, plan: w.plan }, 's2');
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    expect(await w.refusal(put(w.t.ctx, alone, { item: w.two, plan: w.plan }, 'b1'))).toContain('an agent working by itself changes no plan');
    expect(await w.refusal(put(w.t.ctx, alone, { item: w.one, plan: null }, 'b2'))).toContain('an agent working by itself changes no plan');
    // Only a person runs a plan: their agent, even in a conversation they opened, never does.
    expect(await w.refusal(move(w.t.ctx, w.session, w.plan, { to: 'running' }, 'srun'))).toContain('run is for people only');
    await move(w.t.ctx, w.p, w.plan, { to: 'running' }, 'run');
    expect(await w.refusal(put(w.t.ctx, w.session, { item: w.two, plan: w.plan }, 's3'))).toContain("a running plan takes work only from its owner's own hand");
    expect((await put(w.t.ctx, w.p, { item: w.two, plan: w.plan }, 'o1')).status).toBe('done');
    // What is in it already still moves and leaves on the agent's word: the order is the person's to hand over.
    expect((await put(w.t.ctx, w.session, { item: w.two, plan: w.plan, place: 'first' }, 's4')).status).toBe('done');
    for (const k of [w.one, w.two]) await move(w.t.ctx, w.p, k, { to: 'done' }, `done-${k}`);
    await move(w.t.ctx, w.p, w.plan, { to: 'closed' }, 'close');
    expect(await w.refusal(put(w.t.ctx, w.p, { item: w.three, plan: w.plan }, 'o2'))).toContain('is finished; a finished plan keeps its history and takes no work');
    // A closed plan no longer answers to its name, so the next sprint may take it.
    expect(await w.refusal(put(w.t.ctx, w.p, { item: w.three, plan: 'Sprint 1' }, 'o3'))).toContain('no open plan is named Sprint 1');
    expect(await w.inPlan(w.plan)).toEqual([w.two, w.one]);
  });

  test('the horizon is worked out from plans and nobody sets it; the labels from before move into a draft named for their space that starts nothing', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const horizons = async (...keys: string[]): Promise<string[]> => Promise.all(keys.map(async (k) => /^horizon: (\w+)/m.exec((await itemThing(ctx, w.p, k)).text)?.[1] ?? 'none'));
    const kept = async (...keys: string[]): Promise<(string | null)[]> => {
      await settleModels(ctx);
      const rows = await ctx.db.query<{ key: string; horizon: string | null }>('select i.key, f.horizon from items i join item_facts f on f.item_id = i.id where i.key = any($1::text[])', [keys]);
      return keys.map((k) => rows.find((r) => r.key === k)?.horizon ?? null);
    };
    const now = async (): Promise<string[]> => (await runQuery(ctx, w.p, `kind: ${w.tasks} horizon: now`)).rows.map((r) => r.key).sort();
    // An epic is as near as its nearest open work: a draft holds it next, and no plan leaves work later.
    await put(ctx, w.p, { item: w.two, parent: w.one }, 'part');
    await put(ctx, w.p, { item: w.two, plan: w.plan }, 'h1');
    expect(await horizons(w.one, w.two, w.three, w.plan)).toEqual(['next', 'next', 'later', 'none']);
    expect(await kept(w.one, w.two, w.three)).toEqual(['next', 'next', 'later']);
    expect(await now()).toEqual([]);
    // Its plan running reaches its work and the epic over it, and a search for now answers them.
    await move(ctx, w.p, w.plan, { to: 'running' }, 'run');
    expect(await kept(w.one, w.two)).toEqual(['now', 'now']);
    expect(await now()).toEqual([w.one, w.two].sort());
    expect(await w.refusal(put(ctx, w.p, { item: w.three, labels: { horizon: 'now' } }, 'h2'))).toContain('horizon is worked out, never set');
    // The labels from before: work marked now joins a draft named for its space, next takes priority high, and every label goes.
    await ctx.db.query(`update item_rows set labels = labels || jsonb_build_object('horizon', case key when $1 then 'now' when $2 then 'next' else 'now' end) where key = any($3::text[])`, [w.three, w.four, [w.one, w.three, w.four]]);
    expect(await moveHorizons(ctx, w.p.orgId)).toBe(4);
    const nowPlan = (await ctx.db.query<{ key: string }>("select i.key from items i join item_kinds k on k.id = i.kind_id where k.root = 'plan' and i.title = $1", [nowPlanTitle(w.own.name)])).map((r) => r.key);
    expect(nowPlan).toHaveLength(1);
    expect(await w.inPlan(nowPlan[0]!)).toEqual([w.three]);
    const [planned, four, three] = await Promise.all([findItem(ctx, w.p, nowPlan[0]!), findItem(ctx, w.p, w.four), findItem(ctx, w.p, w.three)]);
    expect([planned.item.state, planned.item.owner?.id, three.item.go ?? null, four.item.labels['priority']]).toEqual(['draft', w.p.userId, null, 'high']);
    expect((await ctx.db.query<{ n: number }>("select count(*)::int as n from item_rows where labels ? 'horizon'"))[0]!.n).toBe(0);
    expect(await kept(w.three, w.four)).toEqual(['next', 'later']);
    expect(await moveHorizons(ctx, w.p.orgId)).toBe(0);
  });

  test("a planner's draft moves no plan until its person accepts it, then makes the plan and puts its work there in the order drafted", async () => {
    const w = await seeded();
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    const draft = (changes: string): string => `Plan the prices.\n\n\`\`\`proposal\nreason: The goal names the prices.\nchanges:\n${changes}\n\`\`\`\n`;
    const plans = `${w.own.slug}/plans`;
    const filed = await put(w.t.ctx, alone, { kind: `${w.own.slug}/proposals`, title: 'Plan the prices', body: draft(`  - { id: p1, do: create, kind: ${plans}, title: Prices week, labels: { goal: Prices come from one cache } }\n  - { id: c1, do: plan, item: ${w.three}, plan: p1 }\n  - { id: c2, do: plan, item: ${w.one}, plan: p1 }\n  - { id: c3, do: plan, item: ${w.four}, plan: ${w.plan} }\n  - { id: c4, do: plan, item: ${w.two}, plan: ${w.plan} }`) }, 'd1');
    expect(await w.inPlan(w.plan)).toEqual([]);
    expect(await w.refusal(runAction(w.t.ctx, alone, { item: filed.key, accept: true }))).toContain('an agent never accepts a proposal');
    await runAction(w.t.ctx, w.p, { item: filed.key, accept: true });
    const made = (await runQuery(w.t.ctx, w.p, `kind: ${plans} Prices week`)).rows[0]!.key;
    expect(await w.inPlan(made)).toEqual([w.three, w.one]);
    expect(await w.inPlan(w.plan)).toEqual([w.four, w.two]);
    expect((await findItem(w.t.ctx, w.p, made)).item.owner?.id).toBe(w.p.userId);
  });

  test('a plan read again takes one proposal that read all of it, moves nothing until its person applies it, and is checked by either answer', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    for (const k of [w.one, w.two, w.three]) await put(ctx, w.p, { item: k, plan: w.plan }, `r-${k}`);
    const answer = (n: string, read: readonly string[], changes: string) =>
      put(ctx, alone, { kind: `${w.own.slug}/proposals`, title: 'Read the prices plan again', body: `Read it.\n\n\`\`\`proposal\nreason: Two are one fix.\nrefresh: { plan: ${w.plan}, read: [${read.join(', ')}] }\nchanges:\n${changes}\n\`\`\`\n` }, n);
    const order = `  - { id: o, do: arrange, plan: ${w.plan}, items: [${w.four}, ${w.three}, ${w.one}] }`;
    expect(await w.refusal(answer('r1', [w.one, w.two], order))).toContain(`leaves out ${w.three}`);
    expect(await w.refusal(answer('r2', [w.one, w.two, w.three], order))).toContain(`${w.four} is no open work of`);
    const all = `  - { id: a, do: plan, item: ${w.four}, plan: ${w.plan} }\n  - { id: d, do: plan, item: ${w.two}, plan: null, why: It is not about prices. }\n${order}`;
    const checked = async (): Promise<unknown> => (await findItem(ctx, w.p, w.plan)).item.labels['checked'];
    const first = await answer('r3', [w.one, w.two, w.three], all);
    expect(await w.inPlan(w.plan)).toEqual([w.one, w.two, w.three]);
    await move(ctx, w.p, first.key, { to: 'declined', note: 'Left as it is.' }, 'r4');
    expect([await w.inPlan(w.plan), await checked()]).toEqual([[w.one, w.two, w.three], dayOf()]);
    await put(ctx, w.p, { item: w.plan, labels: { checked: null } }, 'r5');
    await runAction(ctx, w.p, { item: (await answer('r6', [w.one, w.two, w.three], all)).key, accept: true });
    expect([await w.inPlan(w.plan), await checked()]).toEqual([[w.four, w.three, w.one], dayOf()]);
    // A piece of work the refresh splits stays in the plan, where the order put the work it came from.
    const five = (await put(ctx, w.p, { kind: 'BW', title: 'Weigh the goods', owner: 'me', labels: { type: 'story' }, plan: w.plan }, 'r8')).key;
    const split = `  - { id: s, do: split, item: ${five}, into: [{ title: Weigh the fruit }, { title: Weigh the tins }] }\n  - { id: o, do: arrange, plan: ${w.plan}, items: [${w.three}, ${five}, ${w.one}, ${w.four}] }`;
    const cut = await runAction(ctx, w.p, { item: (await answer('r7', [w.one, w.three, w.four, five], split)).key, accept: true });
    const pieces = cut.line.match(/and made (\S+), ([A-Z]+-\d+)/)!.slice(1);
    expect((await w.inPlan(w.plan)).filter((k) => k !== five)).toEqual([w.three, ...pieces, w.one, w.four]);
  });

  test("a saved view shown in Plans gives its next batch in its own order and up to its limit, and moves on once that is planned", async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const built: string[] = [];
    for (const title of ['Cache the fruit', 'Cache the tins', 'Cache the bread']) built.push((await put(ctx, w.p, { kind: 'BW', title, owner: 'me' }, `v-${title}`)).key);
    const save = (body: object) => w.t.json('/api/v1/queries/old-cache', { method: 'PUT', headers: w.ada.headers, body: JSON.stringify(body) });
    expect((await save({ name: 'Old cache work', query: 'cache kind: BW sort: -created limit: 2', plans: true })).status).toBeLessThan(300);
    const view = async () => (await orchestratePage(ctx, w.p, w.own.slug, '/orchestrate', 'mine', { tab: 'plans', at: viewAt('old-cache') }));
    const first = await view();
    expect([first.views.map((x) => [x.name, x.n, x.says]), first.batch!.rows.map((r) => r.key), first.batch!.total]).toEqual([[['Old cache work', 2, 'Next 2 of 3, oldest first']], built.slice(0, 2), 3]);
    for (const k of built.slice(0, 2)) await put(ctx, w.p, { item: k, plan: w.plan }, `vp-${k}`);
    // Saved again by a caller that says nothing of Plans, it stays there.
    await save({ name: 'Old cache work', query: 'cache kind: BW sort: -created limit: 2' });
    const then = await view();
    expect([then.batch!.rows.map((r) => r.key), then.views.length]).toEqual([built.slice(2), 1]);
  });

  test('a refresh files the missing root cause in the plan with what waits on it, and leaves as it is an item that started since the read', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    const five = (await put(ctx, w.p, { kind: 'BW', title: 'Weigh the goods', owner: 'me', labels: { type: 'story' } }, 'n0')).key;
    const six = (await put(ctx, w.p, { kind: 'BW', title: 'Print the prices', owner: 'me', labels: { type: 'story' } }, 'n00')).key;
    const held = [w.one, w.two, w.three, five, six];
    for (const k of held) await put(ctx, w.p, { item: k, plan: w.plan }, `n-${k}`);
    const answer = (n: string, causes: string, changes: string) =>
      put(ctx, alone, { kind: `${w.own.slug}/proposals`, title: 'Read the prices plan again', body: `Read it.\n\n\`\`\`proposal\nreason: One cause is missing.\nrefresh: { plan: ${w.plan}, read: [${held.join(', ')}], causes: [${causes}] }\nchanges:\n${changes}\n\`\`\`\n` }, n);
    const changes = `  - { id: root, do: create, kind: BW, title: Keep one count of the prices, labels: { type: story }, plan: ${w.plan} }
  - { id: l1, do: link, item: ${w.one}, rel: waits-on, target: root, why: It shows the count. }
  - { id: l2, do: link, item: ${w.two}, rel: waits-on, target: root }
  - { id: cut, do: split, item: ${five}, into: [{ title: Weigh the fruit }, { title: Weigh the tins }] }
  - { id: l3, do: link, item: ${w.three}, rel: waits-on, target: cut.2 }
  - { id: end, do: drop, item: ${six}, note: Nobody prints them. }
  - { id: o, do: arrange, plan: ${w.plan}, items: [root, cut.2, ${w.three}, ${w.one}, ${w.two}] }`;
    const causes = `{ cause: Prices are counted twice, behind: [${w.one}, ${w.two}], fix: root }, { cause: Tins weigh wrong, behind: [${five}, ${w.three}], fix: cut.2 }, { cause: The cache is slow, behind: [${w.two}], fix: ${w.four} }`;
    expect(await w.refusal(answer('n1', `{ cause: Prices are counted twice, behind: [${w.four}], fix: root }`, changes))).toContain(`is behind ${w.four}`);
    expect(await w.refusal(answer('n2', '', changes.replace('target: root }', 'target: gone }')))).toContain('change l2');
    const filed = await answer('n3', causes, changes);
    const plan = (await findItem(ctx, w.p, w.plan)).item;
    const seen = await planRefresh(ctx, w.p, plan, held);
    if (seen?.state !== 'ready') throw new Error(`the refresh reads ${seen?.state}`);
    expect(seen.causes!.map((c) => [c.status, c.says])).toEqual([
      ['No item fixes this', `Behind ${w.one} and ${w.two}.`],
      ['Hidden in one item', `Found inside ${five}, and behind ${w.three}.`],
      ['Outside this plan', `Behind ${w.two}.`],
    ]);
    // One tick files the cause and sets every wait on it.
    expect(seen.rows.map((r) => [r.verb, r.ids])).toEqual([['New', ['root', 'l1', 'l2']], ['Drop', ['end']], ['Split', ['cut', 'l3']], ['Order', ['o']]]);
    await move(ctx, w.p, w.two, { to: 'doing' }, 'n4');
    await move(ctx, w.p, six, { to: 'declined', note: 'Nobody prints them.' }, 'n6');
    // Rows ticked by name, with one that closed since: the rest land, and the answer names both left out.
    const done = await move(ctx, w.p, filed.key, { to: 'accepted', accept: ['root', 'l1', 'l2', 'cut', 'l3', 'end', 'o'] }, 'n5');
    expect(done.left!.length).toBe(2);
    expect(done.left!.join('; ')).toMatch(new RegExp(`${w.two} started since the check; .*${six}`));
    const made = async (title: string): Promise<string> => (await ctx.db.query<{ key: string }>('select key from items where title = $1', [title]))[0]!.key;
    const [root, tins, fruit] = [await made('Keep one count of the prices'), await made('Weigh the tins'), await made('Weigh the fruit')];
    expect((await w.inPlan(w.plan)).filter((k) => ![five, fruit, six].includes(k))).toEqual([root, tins, w.three, w.one, w.two]);
    const waits = await ctx.db.query<{ line: string }>("select i.key || ' on ' || t.key as line from item_links l join items i on i.id = l.item_id join items t on t.id = l.target where l.rel = 'waits-on' order by i.key");
    expect(waits.map((r) => r.line)).toEqual([`${w.one} on ${root}`, `${w.three} on ${tins}`]);
  });

  test('work that joins a plan waits on the open item that adds its box or its feature, and says why; a wait a person took away stays away, and the hub orders a draft around a place a person gave', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    expect((await w.t.json(`/api/v1/workspaces/${w.own.slug}/documents`, { method: 'POST', headers: w.ada.headers, body: JSON.stringify({ yaml: SAMPLE_YAML }) })).status).toBe(201);
    const made = async (title: string, labels: Record<string, string> = {}): Promise<string> => (await put(ctx, w.p, { kind: 'BW', title, owner: 'me', labels }, `g-${title}`)).key;
    const page = await made('Show the cart', { feature: 'shop/cart' });
    const api = await made('Build the cart API');
    const tune = await made('Tune the cart API', { priority: 'highest' });
    const lone = await made('Fix a typo');
    const box = `${w.own.slug}/sample#shop-api`;
    await link(ctx, w.p, api, { rel: 'adds', target: box }, 'g1');
    await link(ctx, w.p, api, { rel: 'adds', target: 'feature:shop/cart' }, 'g2');
    await link(ctx, w.p, tune, { rel: 'changes', target: box }, 'g3');
    expect(await w.refusal(link(ctx, w.p, tune, { rel: 'changes', target: 'feature:shop/cart' }, 'g4'))).toContain('only adds names a feature');
    for (const k of [lone, page, tune, api]) await put(ctx, w.p, { item: k, plan: w.plan }, `gp-${k}`);
    await goPass(ctx, w.p.orgId);
    const waits = async (): Promise<string[]> =>
      (await ctx.db.query<{ line: string }>("select i.key || ' on ' || t.key as line from item_links l join items i on i.id = l.item_id join items t on t.id = l.target where l.rel = 'waits-on' and i.plan_id is not null order by i.key", [])).map((r) => r.line);
    expect(await waits()).toEqual([`${page} on ${api}`, `${tune} on ${api}`]);
    const why = await ctx.db.query<{ why: string; by: string }>("select e.data ->> 'why' as why, e.actor_kind as by from item_events e join items i on i.id = e.item_id where e.type = 'linked' and e.data ->> 'rel' = 'waits-on' order by i.key", []);
    expect(why).toEqual([
      { why: `It names the feature cart, which ${api} adds.`, by: 'system' },
      { why: `It changes ${box}, which ${api} adds.`, by: 'system' },
    ]);
    // The blocker goes first, then the most pressing, then the places they had.
    expect(await w.inPlan(w.plan)).toEqual([api, tune, lone, page]);
    // The plan's graph, as an agent reads it: what starts at once, in the plan's order, and each wait with who set it and why.
    const graph = (await itemPart(ctx, w.p, w.plan, 'frontier'))!;
    expect(graph.split('\n')[0]).toBe(`${w.plan} frontier: 2 start at once when it runs, 2 wait`);
    expect(graph.indexOf(`- ${api} `)).toBeLessThan(graph.indexOf(`- ${lone} `));
    expect(graph).toContain(`; waits on ${api} (the hub: It names the feature cart, which ${api} adds.)`);
    // A person frees the page and puts the typo first; work that joins later brings neither back.
    await link(ctx, w.p, page, { rel: 'waits-on', target: api, remove: true }, 'g5');
    await put(ctx, w.p, { item: page, plan: w.plan, place: 'first' }, 'g6');
    await put(ctx, w.p, { item: w.one, plan: w.plan }, 'g7');
    await goPass(ctx, w.p.orgId);
    expect(await waits()).toEqual([`${tune} on ${api}`]);
    expect(await w.inPlan(w.plan)).toEqual([page, api, tune, lone, w.one]);
    // The telemetry counts the wait a person took away against the one the hub still holds.
    expect((await planMeasures(ctx.db)).map((m) => m.hubWaits)).toEqual([{ kept: 1, removed: 1 }]);
    // A run working by itself, as the planner job is, never writes the wait a person took away.
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    expect(await w.refusal(link(ctx, alone, page, { rel: 'waits-on', target: api, why: 'It shows the cart the API serves.' }, 'g8'))).toContain('it stays away');
    // A wait on open work outside the plan still holds, and the graph says so with both fixes.
    await link(ctx, w.p, lone, { rel: 'waits-on', target: w.two }, 'g9');
    expect((await itemPart(ctx, w.p, w.plan, 'frontier'))!).toContain(`; waits on ${w.two} (outside this plan, so nothing here starts it; add it with {"item": "${w.two}", "plan": "${w.plan}"} or start past it with {"item": "${lone}", "start": "anyway"})`);
    // The plan's page draws the same graph: the line under its name, and each open row's place in it. A person's own work is no builder's start.
    const drawn = await planPageOf(ctx, w.p, await findItem(ctx, w.p, w.plan), { slug: w.own.slug, name: 'Own' });
    expect(drawn.open).toEqual({ now: 3, waits: 1, outside: 1 });
    expect(drawn.sprint.rows.map((r) => [r.key, r.starts, ...(r.waits ?? []).map((x) => `${x.name} ${x.by ?? 'person'}${x.outside ? ' outside' : ''}`)])).toEqual([[page, 'now'], [api, 'now'], [tune, 'waits', `${api} hub`], [lone, 'waits', `${w.two} person outside`], [w.one, 'own']]);
    // Work it out again is a person's, and what a person set stays: the page stays free of the API.
    expect((await runAction(ctx, w.session, { item: w.plan, workout: true })).line).toContain(`${w.plan} worked out again`);
    expect(await waits()).not.toContain(`${page} on ${api}`);
    expect(await w.refusal(runAction(ctx, alone, { item: w.plan, workout: true }))).toContain('never has a plan worked out again');
  });

  test('the hub orders only what no person placed and nothing closed, and gives a new rank only to what moves', () => {
    const item = (id: string, rank: string, more: Partial<Ranked> = {}): Ranked => ({ id, rank, open: true, pinned: false, priority: 2, waits: [], ...more });
    const items = [item('a', '1', { waits: ['d'] }), item('b', '2', { pinned: true }), item('c', '3', { priority: 0 }), item('d', '4'), item('e', '5', { open: false }), item('f', '6', { waits: ['d'] })];
    const order = hubOrder(items);
    expect(order).toEqual(['d', 'b', 'c', 'a', 'e', 'f']);
    expect(ranksFor(items, order)).toEqual([{ id: 'd', rank: '1' }, { id: 'a', rank: '4' }]);
  });

  test('running a plan gives its built work a go, which starts in the order given, skips people\'s work, takes what joins, and ends when its work does', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const built: string[] = [];
    for (const title of ['Cache the prices', 'Show the prices', 'Price the shipping']) built.push((await put(ctx, w.p, { kind: 'BW', title, owner: 'me' }, `bw-${title}`)).key);
    const [a, b, c] = built as [string, string, string];
    for (const k of [b, w.one, a]) await put(ctx, w.p, { item: k, plan: w.plan }, `in-${k}`);
    const pass = () => goPass(ctx, w.p.orgId);
    const gone = async (plan: string): Promise<string[]> => (await ctx.db.query<{ key: string }>("select x.key from items x join items p on p.id = x.go ->> 'plan' where p.key = $1 order by x.key", [plan])).map((r) => r.key);
    const classOf = async (key: string): Promise<string> => (await findItem(ctx, w.p, key)).item.class;
    const handed = async (keys: string[]) => Promise.all(keys.map(async (k) => Boolean((await findItem(ctx, w.p, k)).item.delegate)));
    await pass();
    expect(await gone(w.plan)).toEqual([]);
    await move(ctx, w.p, w.plan, { to: 'running' }, 'run');
    await pass();
    // Its built work gets a go, and a person's task none.
    expect(await gone(w.plan)).toEqual([a, b].sort());
    // Built work starts, at once, in the plan's order; a person's task waits for them.
    expect(await handed([b, a, w.one])).toEqual([true, true, false]);
    const ids = await Promise.all([b, a].map(async (k) => (await findItem(ctx, w.p, k)).item.id));
    const started = (await ctx.db.query<{ started: string[] }>("select e.data -> 'started' as started from item_events e where e.item_id = any($1::text[]) and e.type = 'told' and e.data ? 'started' order by e.position", [ids])).flatMap((r) => r.started);
    expect(started).toEqual(ids);
    // Its builders count against the limit.
    expect((await buildersAtWork(ctx.db, w.p.orgId)).map((g) => g.key)).toEqual(expect.arrayContaining([b, a]));
    // Work that joins the running plan gets its go; with every item done, the plan runs on.
    await put(ctx, w.p, { item: c, plan: w.plan }, 'in-c');
    await pass();
    expect(await handed([c])).toEqual([true]);
    for (const k of [a, b]) await move(ctx, w.p, k, { to: 'declined', note: 'Not needed now.' }, `drop-${k}`);
    await pass();
    expect(await classOf(w.plan)).toBe('in-progress');
    // Its last open work ships or leaves: the plan finishes, and what left it loses its go.
    const next = (await put(ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Sprint 2' }, 'plan-2')).key;
    await move(ctx, w.p, w.one, { to: 'done' }, 'done-one');
    await put(ctx, w.p, { item: c, plan: next }, 'c-leaves');
    await pass();
    expect([await classOf(w.plan), await gone(w.plan)]).toEqual(['done', [a, b].sort()]);
    expect([await w.inPlan(w.plan), await w.inPlan(next)]).toEqual([[b, w.one, a], [c]]);
    // Its review is read from the history: three promised at the start, one added while it ran and taken out again, one shipped, and two dropped, in the order that matters.
    const review = (await planPageOf(ctx, w.p, await findItem(ctx, w.p, w.plan), { slug: w.own.slug, name: 'Own' })).sprint.review!;
    expect([review.promised, review.added, review.removed, review.shipped, review.moved]).toEqual([3, 1, 1, 1, 0]);
    expect(review.work.map((x) => [x.key, x.outcome, x.added ?? false])).toEqual([[c, 'removed', true], [b, 'dropped', false], [a, 'dropped', false], [w.one, 'shipped', false]]);
    // A plan stopped back to a draft takes the go from work no builder holds; running it again gives it back.
    await move(ctx, w.p, next, { to: 'running' }, 'run-2');
    await pass();
    expect(await gone(next)).toEqual([c]);
    await move(ctx, w.p, next, { to: 'draft', note: 'The prices move first.' }, 'stop-2');
    await pass();
    expect(await gone(next)).toEqual([]);
    await move(ctx, w.p, next, { to: 'running' }, 'run-3');
    await pass();
    expect(await gone(next)).toEqual([c]);
  });

  test('a plan loses no work: a close with work open is refused, an end day that passes ends nothing, one put away comes back whole, and it finishes when its last work does', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const next = (await put(ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Sprint 2' }, 'plan-2')).key;
    await put(ctx, w.p, { item: w.plan, labels: { start: '2026-03-02', end: '2026-03-15' } }, 'dates');
    for (const k of [w.two, w.one, w.three]) await put(ctx, w.p, { item: k, plan: w.plan }, `in-${k}`);
    const state = async (): Promise<string> => (await findItem(ctx, w.p, w.plan)).item.state;
    await move(ctx, w.p, w.three, { to: 'done' }, 'done-three');
    expect(await w.refusal(move(ctx, w.p, w.plan, { to: 'closed' }, 'close'))).toContain('still holds open work');
    await move(ctx, w.p, w.plan, { to: 'aside' }, 'away');
    await goPass(ctx, w.p.orgId);
    expect([await state(), await w.inPlan(w.plan), await w.inPlan(next)]).toEqual(['aside', [w.two, w.one, w.three], []]);
    await move(ctx, w.p, w.plan, { to: 'draft' }, 'back');
    await move(ctx, w.p, w.plan, { to: 'running' }, 'run');
    expect(await endPlans(ctx, w.p.orgId, '2026-03-16')).toBe(0);
    await move(ctx, w.p, w.one, { to: 'done' }, 'done-one');
    await goPass(ctx, w.p.orgId);
    expect(await state()).toBe('running');
    // The last open item leaves for another plan: what is left has all shipped.
    await put(ctx, w.p, { item: w.two, plan: next }, 'moves-on');
    await goPass(ctx, w.p.orgId);
    expect([await state(), await w.inPlan(next)]).toEqual(['closed', [w.two]]);
    await move(ctx, w.p, w.plan, { to: 'draft' }, 'again');
    await put(ctx, w.p, { item: w.two, plan: w.plan }, 'home');
    await goPass(ctx, w.p.orgId);
    expect([await state(), await w.inPlan(w.plan)]).toEqual(['draft', [w.one, w.three, w.two]]);
  });

  test("a plan's start brings along the unstarted work outside it that its work waits behind, less what its person leaves out, so nothing in it waits for work nobody started", async () => {
    const w = await seeded();
    const { ctx } = w.t;
    const made = async (title: string, more: Record<string, unknown> = {}): Promise<string> => (await put(ctx, w.p, { kind: 'BW', title, owner: 'me', labels: { type: 'story' }, ...more }, title)).key;
    const other = (await put(ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Later work' }, 'other')).key;
    const root = await made('Read the price feed');
    const mid = await made('Keep one price list', { plan: other });
    const first = await made('Show one price', { plan: w.plan });
    const last = await made('Show every price', { plan: w.plan });
    await link(ctx, w.p, mid, { rel: 'waits-on', target: root }, 'l1');
    await link(ctx, w.p, first, { rel: 'waits-on', target: mid }, 'l2');
    await link(ctx, w.p, last, { rel: 'waits-on', target: first }, 'l3');
    const read = async () => planPageOf(ctx, w.p, await findItem(ctx, w.p, w.plan), { slug: w.own.slug, name: w.own.name });
    const m = await read();
    const said = (left: readonly string[]): unknown => {
      const x = withAlong(m, new Set(left));
      return [x.come.map((r) => r.key), x.open, x.rows.filter((r) => r.along).map((r) => [r.key, r.group, r.note, r.along])];
    };
    expect(said([])).toEqual([[root, mid], { now: 1, waits: 2, outside: 0 }, [[root, 'ready', '2 wait on it', 'Comes along when you start. In no plan now.'], [mid, 'waiting', `waits on ${root}`, 'Comes along when you start. In Later work now.']]]);
    // Left out, the one between takes what only it needs with it.
    expect(said([mid])).toEqual([[], { now: 0, waits: 1, outside: 1 }, []]);
    for (const [i, { verb: _verb, ...a }] of bringActions(w.plan, withAlong(m, new Set()).come, m.sprint.rows.map((r) => r.key)).entries()) await put(ctx, w.p, a, `b${i}`);
    await move(ctx, w.p, w.plan, { to: 'running' }, 'run');
    await goPass(ctx, w.p.orgId);
    expect((await ctx.db.query<{ key: string }>('select key from items where key = any($1::text[]) and go is not null order by key', [[root, mid, first, last]])).map((r) => r.key)).toEqual([root, mid, first, last].sort());
    expect((await read()).along).toBeUndefined();
  });

  test('what a start brings along stops at work someone started or set aside, and an epic stands for its open parts', () => {
    const at = (key: string, next: readonly string[], more: object = {}) => ({ id: key, key, title: key, parent_id: null, workspace: 'shop', workspace_id: 'ws', type: null, size: null, class: 'not-started' as const, owner_kind: null, owner_id: null, by: null, started: false, asked: false, blocked: false, builds: true, aside: false, next, plan: null, ...more });
    const n = planNeeds([at('A', ['epic', 'busy', 'aside'], { by: 'plan' }), at('epic', ['p1', 'p2']), at('p1', [], { parent_id: 'epic' }), at('p2', [], { parent_id: 'epic', started: true }), at('busy', ['under'], { started: true }), at('aside', ['under'], { aside: true }), at('under', [])]);
    expect(n.along.map((x) => [x.item.key, x.behind, x.holds, x.epics])).toEqual([['p1', ['A'], ['A'], ['epic']]]);
    expect(n.aside.map((x) => x.item.key)).toEqual(['aside']);
  });

  test('a sprint with a cadence ends the day after its end day and hands what is left to the next, dated after it', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    await put(ctx, w.p, { item: w.plan, labels: { start: '2026-03-02', end: '2026-03-15', cadence: 'every two weeks' } }, 'dates');
    for (const k of [w.two, w.one]) await put(ctx, w.p, { item: k, plan: w.plan }, `in-${k}`);
    await move(ctx, w.p, w.one, { to: 'done' }, 'done-one');
    await move(ctx, w.p, w.plan, { to: 'running' }, 'run');
    expect(await endPlans(ctx, w.p.orgId, '2026-03-15')).toBe(0);
    expect(await endPlans(ctx, w.p.orgId, '2026-03-16')).toBe(1);
    const closed = (await findItem(ctx, w.p, w.plan)).item;
    expect(closed.state).toBe('closed');
    await goPass(ctx, w.p.orgId);
    const made = (await runQuery(ctx, w.p, `kind: ${w.own.slug}/plans state: draft`)).rows.map((r) => r.key);
    expect(made).toHaveLength(1);
    const next = (await findItem(ctx, w.p, made[0]!)).item;
    expect([next.title, next.labels, next.owner]).toEqual(['Sprint 2', { start: '2026-03-16', end: '2026-03-29', cadence: 'every two weeks', goal: 'Prices come from one cache' }, { kind: 'user', id: w.p.userId }]);
    expect(await w.inPlan(next.key)).toEqual([w.two]);
    // The work it handed on counts the carry, and the one that shipped none (VAN-3211, Carried work).
    const ids = await Promise.all([w.two, w.one].map(async (k) => (await findItem(ctx, w.p, k)).item.id));
    expect([...(await carriedCounts(ctx.db, ids)).values()]).toEqual([1]);
    // The closed plan's page says where its work went, read from the history of items now in another plan (VAN-3122).
    const page = await planPageOf(ctx, w.p, await findItem(ctx, w.p, w.plan), { slug: w.own.slug, name: 'Own' }, '2026-03-16');
    expect([page.state, page.sprint.rows.map((r) => r.key)]).toEqual(['closed', [w.one]]);
    expect((await planLines(ctx, w.p, [], true, '2026-03-16')).find((l) => l.key === w.plan)?.says).toBe('In review: waits on you');
    // Its charts are read from the same events: the work it carried on was still open at its close, and the sprint after it reads what it shipped.
    expect([page.charts?.burndown.opened, page.charts?.burndown.left, page.charts?.velocity?.sprints.map((s) => [s.key, s.shipped])]).toEqual([1, 1, [[w.plan, 1]]]);
    await move(ctx, w.p, next.key, { to: 'running' }, 'run-next');
    const second = await planPageOf(ctx, w.p, await findItem(ctx, w.p, next.key), { slug: w.own.slug, name: 'Own' });
    expect([second.charts?.burndown.left, second.charts?.velocity?.average]).toEqual([1, 1]);
    expect(await itemPart(ctx, w.p, next.key, 'burndown')).toContain(`${w.plan} (Sprint 1) 1`);
  });

  test('a start past a wait is refused once with its fix, then starts on the person\'s word, never an agent\'s alone; a person\'s pause holds work down until they start it again', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const built: string[] = [];
    for (const title of ['Read the queue', 'Sign in behind the proxy', 'Open the floor']) built.push((await put(ctx, w.p, { kind: 'BW', title, owner: 'me' }, `bw-${title}`)).key);
    const [first, waits, later] = built as [string, string, string];
    await link(ctx, w.p, waits, { rel: 'waits-on', target: first }, 'wait');
    await put(ctx, w.p, { item: waits, plan: w.plan }, 'in-waits');
    await move(ctx, w.p, w.plan, { to: 'running' }, 'run');
    const pass = () => goPass(ctx, w.p.orgId);
    await pass();
    const started = async (): Promise<string[]> => {
      const ids = (await ctx.db.query<{ started: string[] }>("select e.data -> 'started' as started from items x join items p on p.id = x.plan_id join item_events e on e.item_id = x.id where p.key = $1 and e.type = 'told' and e.data ? 'started'", [w.plan])).flatMap((r) => r.started);
      return (await ctx.db.query<{ key: string }>('select key from items where id = any($1::text[]) order by key', [ids])).map((r) => r.key);
    };
    expect(await started()).toEqual([]);
    // The telemetry counts each open item a builder takes once, by where it stands: this one is held by work the plan does not hold.
    const stands = async () => (await planMeasures(ctx.db))[0]?.items;
    expect(await stands()).toEqual({ working: 0, asked: 0, held_outside: 1, held_plan: 0, free: 0, quiet: 0 });
    const refused = await w.refusal(startItem(ctx, w.p, waits, false, 's1'));
    expect([refused.includes(`It waits on ${first} (Read the queue), which is not in Sprint 1`), refused.includes(`Add ${first} to the plan`), refused.includes('"start": "anyway"')]).toEqual([true, true, true]);
    const alone: Principal = { ...w.session, run: 'job-1', background: { kind: 'delegation', ref: '1' } };
    expect(await w.refusal(link(ctx, alone, waits, { rel: 'waits-on', target: first, remove: true }, 'a0'))).toContain('takes no wait away from work a person started');
    expect(await w.refusal(startItem(ctx, alone, waits, true, 'a1'))).toContain('an agent working by itself never starts an item past a warning');
    expect((await startItem(ctx, w.p, waits, true, 's2')).line).toStartWith(`${waits} starts now in Sprint 1, past what it waits on`);
    await pass();
    expect(await started()).toEqual([waits]);
    // Paused before its turn, work that joins the plan stays down; its person's start sends it.
    await put(ctx, w.p, { item: later, plan: w.plan }, 'in-later');
    expect((await abort(ctx, w.p, later, 'The floor waits for the store map.', 'pause')).line).toContain('It is paused, and starts again when you start it');
    await pass();
    expect(await started()).toEqual([waits]);
    await startItem(ctx, w.p, later, false, 's3');
    await pass();
    expect(await started()).toEqual([later, waits].sort());
    // A sprint's Stop pauses all its open work and keeps it running; only a person's Start again frees it, never an agent's alone.
    const paused = async (): Promise<string> => (await ctx.db.query<{ key: string }>("select x.key from items x join items p on p.id = x.plan_id where p.key = $1 and coalesce((x.go ->> 'paused')::boolean, false) order by x.key", [w.plan])).map((r) => r.key).join(',');
    expect((await abort(ctx, w.p, w.plan, 'The store map comes first.', 'stop-plan')).line).toContain('is stopped');
    expect([(await findItem(ctx, w.p, w.plan)).item.class, (await paused()).split(',').sort()]).toEqual(['in-progress', [later, waits].sort()]);
    expect(await w.refusal(startItem(ctx, alone, w.plan, false, 'a2'))).toContain('only a person stops a sprint or starts it again');
    expect((await startItem(ctx, w.p, w.plan, false, 'again')).line).toContain('starts again');
    expect(await paused()).toBe('');
    // Its Stop ended the builders, so nobody is at work until the check starts each again.
    expect((await stands())?.working).toBe(0);
    await pass();
    // Two builders are at work, and work that waits on one of them is held by the plan itself.
    const held = (await put(ctx, w.p, { kind: 'BW', title: 'Seat the floor', owner: 'me' }, 'bw-held')).key;
    await link(ctx, w.p, held, { rel: 'waits-on', target: later }, 'wait-held');
    await put(ctx, w.p, { item: held, plan: w.plan }, 'in-held');
    expect(await stands()).toEqual({ working: 2, asked: 0, held_outside: 0, held_plan: 1, free: 0, quiet: 0 });
  });

  test('an epic is never handed to a builder: its start gives each open part a go, and each that waits on nothing starts', async () => {
    const w = await seeded();
    const ctx = w.t.ctx;
    const epic = (await put(ctx, w.p, { kind: 'BW', title: 'Baskets weigh themselves', owner: 'me' }, 'e0')).key;
    const part = async (title: string): Promise<string> => (await put(ctx, w.p, { kind: 'BW', title, owner: 'me', parent: epic }, `e-${title}`)).key;
    const [scale, show, price] = [await part('Read the scale'), await part('Show the weight'), await part('Price by weight')];
    await link(ctx, w.p, price, { rel: 'waits-on', target: scale }, 'e-w');
    const started = async (): Promise<string[]> =>
      (await ctx.db.query<{ key: string }>("select t.key from items t join items e on e.id = t.parent_id or e.id = t.id where e.key = $1 and t.go is not null order by t.key", [epic])).map((r) => r.key);
    const plans = async (): Promise<string[][]> => {
      const all = await ctx.db.query<{ key: string; title: string; state: string }>("select i.key, i.title, i.state from items i join item_kinds k on k.id = i.kind_id where k.root = 'plan' and i.key <> $1 order by i.created_at, i.key", [w.plan]);
      return Promise.all(all.map(async (x) => [x.title, x.state, ...(await w.inPlan(x.key)).sort()]));
    };
    const named = async (at: number): Promise<string> => (await ctx.db.query<{ key: string }>("select i.key from items i join item_kinds k on k.id = i.kind_id where k.root = 'plan' and i.key <> $1 order by i.created_at, i.key", [w.plan]))[at]!.key;
    const EPIC = 'Baskets weigh themselves';
    // Its person's Start gives each part a go, never the epic, and runs them as a plan named as the epic is. A part in a draft of other work leaves it, and that draft never runs.
    await put(ctx, w.p, { item: w.one, plan: w.plan }, 'e-mix-1');
    await put(ctx, w.p, { item: price, plan: w.plan }, 'e-mix-2');
    const line = (await startItem(ctx, w.p, epic, false, 'e-s1', 'Weigh the baskets')).line;
    const own = await named(0);
    expect(line).toBe(`${epic} is an epic, so its work starts, never the epic: 2 of its 3 open parts start now, each with a builder of its own, and one starts as what it waits on ships; it runs as the plan ${own} (${EPIC}), and its review comes when all of it is done`);
    expect(await started()).toEqual([scale, show, price].sort());
    expect(await plans()).toEqual([[EPIC, 'running', ...[scale, show, price].sort()]]);
    expect([(await findItem(ctx, w.p, w.plan)).item.state, await w.inPlan(w.plan)]).toEqual(['draft', [w.one]]);
    // The goes are the plan's from the start, so its run gives no part a second one.
    await goPass(ctx, w.p.orgId);
    const gos = await ctx.db.query<{ n: number; plan: string }>("select (select count(*)::int from item_events e where e.item_id = t.id and e.type = 'go') as n, pl.key as plan from items t join items pl on pl.id = t.go ->> 'plan' where t.key = any($1::text[])", [[scale, show, price]]);
    expect(gos).toEqual([1, 2, 3].map(() => ({ n: 1, plan: own })));
    // Started again, it finds nothing left to start, and a part filed later joins the plan that runs.
    expect((await startItem(ctx, w.p, epic, false, 'e-s2')).line).toBe(`unchanged: every open part of ${epic} is started already`);
    const late = await part('Print the weight');
    expect((await startItem(ctx, w.p, epic, false, 'e-s3')).line).toContain(`1 of its 1 open part starts now, each with a builder of its own; it runs as the plan ${own}`);
    expect(await started()).toEqual([scale, show, price, late].sort());
    // A part its owner set aside stays aside, and one whose start was paused starts again where it is.
    const shelved = await part('Sing the weight');
    await ctx.db.query("update item_rows set state = 'aside' where key = $1", [shelved]);
    await ctx.db.query("update item_rows set go = go || '{\"paused\": true}' where key = $1", [late]);
    expect((await startItem(ctx, w.p, epic, false, 'e-s4')).line).toContain('1 of its 1 open part starts now');
    expect(await started()).toEqual([scale, show, price, late].sort());
    expect(await plans()).toEqual([[EPIC, 'running', ...[scale, show, price, late].sort()]]);
    // An agent its person asked never adds to the plan that runs, so what it starts later runs as a plan of its own.
    const asked = await part('Weigh a crate');
    await startItem(ctx, w.session, epic, false, 'e-s5');
    expect((await plans())[1]).toEqual([EPIC, 'running', asked]);
    // A draft its person filled from the epic is the plan that runs, with what else they put in it.
    const two = await part('Weigh a pallet');
    const draft = (await put(ctx, w.p, { kind: `${w.own.slug}/plans`, title: 'Heavy things', labels: { from: `epic:${epic}` } }, 'e-d')).key;
    await put(ctx, w.p, { item: two, plan: draft }, 'e-d1');
    await put(ctx, w.p, { item: w.three, plan: draft }, 'e-d2');
    expect((await startItem(ctx, w.p, epic, false, 'e-s6')).line).toContain(`it runs as the plan ${draft} (Heavy things)`);
    expect((await plans())[2]).toEqual(['Heavy things', 'running', ...[two, w.three].sort()]);
    // Its last work done, that plan finishes and asks its owner for the review.
    await goPass(ctx, w.p.orgId);
    await move(ctx, w.p, two, { to: 'declined', note: 'Not needed now.' }, 'e-r1');
    await move(ctx, w.p, w.three, { to: 'done' }, 'e-r2');
    // One pass finishes it, and the next reads that finish.
    for (let i = 0; i < 2; i++) await goPass(ctx, w.p.orgId);
    const over = (await findItem(ctx, w.p, draft)).item;
    expect([over.class, over.review !== null && !over.review.ended]).toEqual(['done', true]);
    // An agent working by itself starts nothing, and leaves no plan behind.
    await part('Weigh a truck');
    expect(await w.refusal(startItem(ctx, { ...w.session, background: { kind: 'routine', ref: 'x' } }, epic, false, 'e-s7'))).toContain('only a person starts work');
    expect((await plans()).length).toBe(3);
  });
});
