/** Plans (VAN-3211): a person puts any work in a plan, in their own order, and only they say it runs. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { commitItem, itemThing } from '../text/items.ts';
import { findItem } from './access.ts';
import { runCommand } from './command.ts';
import { listsFor } from './projects.ts';
import { runQuery } from './query-read.ts';
import { undoRun } from './undo.ts';
import { move, put } from './write.ts';

/** A person with their space's lists, an agent of theirs in a conversation they opened, four tasks, and a draft plan. */
const desk = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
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
    await move(w.t.ctx, w.p, w.plan, { to: 'running' }, 'run');
    expect(await w.refusal(put(w.t.ctx, w.session, { item: w.two, plan: w.plan }, 's3'))).toContain("a running plan takes work only from its owner's own hand");
    expect((await put(w.t.ctx, w.p, { item: w.two, plan: w.plan }, 'o1')).status).toBe('done');
    // What is in it already still moves and leaves on the agent's word: the order is the person's to hand over.
    expect((await put(w.t.ctx, w.session, { item: w.two, plan: w.plan, place: 'first' }, 's4')).status).toBe('done');
    await move(w.t.ctx, w.p, w.plan, { to: 'closed' }, 'close');
    expect(await w.refusal(put(w.t.ctx, w.p, { item: w.three, plan: w.plan }, 'o2'))).toContain('is closed; a closed plan keeps its history and takes no work');
    // A closed plan no longer answers to its name, so the next sprint may take it.
    expect(await w.refusal(put(w.t.ctx, w.p, { item: w.three, plan: 'Sprint 1' }, 'o3'))).toContain('no open plan is named Sprint 1');
    expect(await w.inPlan(w.plan)).toEqual([w.two, w.one]);
  });
});
