/**
 * A spend panel rolls AI's cost up the organization's tree: whose spend
 * counts for which department, that every view adds up to the same whole,
 * and that a reader sees totals and never a name.
 */
import { describe, expect, test } from 'bun:test';
import { createAgent } from '../../auth/agents.ts';
import { dayOf } from '../../day.ts';
import { replaceScopes, type Scope } from '../../scopes/repo.ts';
import { world } from '../../testing.ts';
import { memo, type WidgetEnv } from '../read.ts';
import type { PanelData } from './frame.ts';
import { viewFor, type SpendWhat } from './names.ts';
import { readPanel } from './read.ts';

const scope = (id: string, name: string, kind: string, parent?: string, groups?: string[], steward?: string): Scope => ({ id, name, kind, ...(steward ? { stewardAddresses: [steward] } : {}), ...(parent ? { parent } : {}), facets: [], profile: {}, topics: {}, ...(groups ? { groups } : {}) });

/** A shop with two departments under Product: Checkout, whose space and program spend, and Warehouse, which spends nothing. Ada is in Checkout, though Ada leads the shop; Cy is in no group and leads Product and Warehouse; Bob is in no department. */
const shop = world(async (t) => {
  const boss = await t.bearer('boss', { admin: true });
  const ada = await t.bearer('ada');
  const bob = await t.bearer('bob');
  const cy = await t.bearer('cy');
  const org = boss.principal.orgId;
  await replaceScopes(t.ctx.db, org, 'hub', [
    scope('org:shop', 'Shop', 'organization', undefined, undefined, 'ada@example.com'),
    scope('team:product', 'Product', 'department', 'org:shop', undefined, 'cy@example.com'),
    scope('team:checkout', 'Checkout', 'department', 'team:product', ['Checkout People']),
    scope('team:warehouse', 'Warehouse', 'department', 'team:product', undefined, 'cy@example.com'),
    scope('program:returns', 'Returns', 'program', 'team:checkout'),
  ]);
  const spaces: Record<string, string> = {};
  for (const [name, at] of [['Checkout', 'team:checkout'], ['Payments', 'team:checkout'], ['Returns', 'program:returns']] as const) {
    const slug = (await t.json('/api/v1/workspaces', { method: 'POST', headers: boss.headers, body: JSON.stringify({ name }) })).body['slug'] as string;
    spaces[name] = (await t.ctx.db.query<{ id: string }>('update workspaces set scope = $2 where slug = $1 returning id', [slug, at]))[0]!.id;
  }
  await t.ctx.db.query("insert into teams (id, org_id, name, slug, external_group) values ('team-co', $1, 'Checkout People', 'checkout-people', 'Checkout People')", [org]);
  await t.ctx.db.query("insert into team_members (org_id, team_id, user_id) values ($1, 'team-co', $2)", [org, ada.principal.userId]);
  let n = 0;
  const spent = async (who: typeof ada, kind: string, usd: number, space: string | null): Promise<void> => {
    const a = await createAgent(t.ctx.db, { orgId: org, userId: who.principal.userId, name: `agent-${n}`, client: 'claude-code', host: 'laptop-1' });
    const run = `run-${n++}`;
    await t.ctx.db.query('insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events) values ($1, $2, $3, $4, now(), now(), 0)', [org, run, who.principal.userId, a.id]);
    await t.ctx.db.query("insert into run_spend (org_id, run, usage, tokens, usd, spent, kind, workspace_id, paid) values ($1, $2, '[]', 1, $3, $3, $4, $5, 'subscription')", [org, run, usd, kind, space]);
  };
  await spent(ada, 'building', 300.6, spaces['Checkout']!);
  await spent(bob, 'building', 100.5, spaces['Payments']!);
  await spent(ada, 'building', 40.3, spaces['Returns']!);
  await spent(ada, 'talking', 50.4, null);
  await spent(ada, 'building', 8.2, null);
  await spent(bob, 'talking', 20, null);
  await spent(cy, 'talking', 30, null);
  for (const [subject, amount] of [['space:*', 200], [`space:${spaces['Checkout']!}`, 400]] as const)
    await t.ctx.db.query("insert into budgets (org_id, subject, measure, amount, span, currency, set_by) values ($1, $2, 'money', $3, 'month', 'USD', $4)", [org, subject, amount, boss.principal.userId]);
  return { boss, ada, bob, spaces };
});

type Shop = Awaited<ReturnType<typeof shop>>;
const read = async (t: Shop, at: string, what: SpendWhat, who = t.made.bob): Promise<PanelData> => {
  const env: WidgetEnv = { ctx: t.ctx, p: who.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: dayOf(), once: memo() };
  const source = { spend: { scope: at, what } };
  const got = await readPanel(env, { source, view: viewFor(source), range: '90d' });
  if ('missing' in got) throw new Error(got.missing);
  return got;
};

describe('a spend panel', () => {
  test("a department's parts are what its spaces, its programs, and its people spent, each beside its own limit, and whole dollars add up to its total", async () => {
    const t = await shop();
    const parts = await read(t, 'team:checkout', 'parts');
    expect(parts.meters?.rows.map((r) => [r.name, r.text, r.beside, r.says ?? ''])).toEqual([
      ['Checkout itself', '$301', '75% of $400', ''],
      ['Payments', '$101', '51% of $200', ''],
      ['Chats and planning', '$50', 'no limit here', 'limited by person, not by program'],
      ['Returns', '$40', '20% of $200', ''],
      ['Building in no space', '$8', 'no limit here', 'the agent named no program'],
    ]);
    expect(parts.meters?.total).toEqual({ name: 'All of the department', text: '$500' });
    expect((await read(t, 'team:checkout', 'month')).stat).toMatchObject({ text: '$500', caption: '', line: expect.stringMatching(/^On pace for \$/) });
    expect((await read(t, 'team:checkout', 'kinds')).share?.parts.map((p) => [p.name, p.text, p.part])).toEqual([['Building', '$450', 90], ['Talking', '$50', 10]]);
    // Who spent it is never in what a reader is sent.
    expect(JSON.stringify(parts)).not.toMatch(/ada|bob/i);
  });

  test('a department above lists each one under it and itself, those that spent nothing too; a leader in no group counts for the highest they lead; and what no department holds counts only for the whole organization', async () => {
    const t = await shop();
    const up = await read(t, 'team:product', 'parts');
    expect(up.meters?.rows.map((r) => [r.name, r.text, r.beside, r.rows?.length ?? 0])).toEqual([['Checkout', '$500', '94%', 5], ['Product itself', '$30', '6%', 1], ['Warehouse', '$0', '0%', 0]]);
    expect((await read(t, 'org:shop', 'parts')).meters?.rows.map((r) => [r.name, r.text])).toEqual([['Product', '$530'], ['Shop itself', '$20']]);
    const weeks = (await read(t, 'team:product', 'weeks')).chart!;
    expect(weeks.series.map((s) => [s.name, s.values.reduce<number>((n, v) => n + (v ?? 0), 0)])).toEqual([['Checkout', 500], ['Product itself', 30], ['Warehouse', 0]]);
    expect(weeks.tips?.at(-1)).toEndWith(': $530');
  });

  test('a scope the tree does not hold says so in place', async () => {
    const t = await shop();
    const env: WidgetEnv = { ctx: t.ctx, p: t.made.bob.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: dayOf(), once: memo() };
    expect(await readPanel(env, { source: { spend: { scope: 'team:gone', what: 'month' } }, view: { show: 'stat' } })).toMatchObject({ missing: expect.stringContaining('team:gone') });
  });
});
