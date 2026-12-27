/** Orchestrate's plans in three bands (VAN-3211): every plan stands in one, and work started by hand stands apart. */
import { expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { listsFor } from '../tracking/projects.ts';
import { move, put } from '../tracking/write.ts';
import { startItem } from '../tracking/start.ts';
import { endPlans } from '../tracking/plan-run.ts';
import { orchestrateBoard } from './orchestrate-zoom.ts';

/** A person's space with five tasks and five plans: one to run, two drafts, one that runs and closes, and one to put away. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const p = ada.principal;
  const own = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { id: string; slug: string; kind: string }[]).find((w) => w.kind === 'personal')!;
  await listsFor(t.ctx, own.id);
  const task = async (title: string): Promise<string> => (await put(t.ctx, p, { kind: `${own.slug}/tasks`, title, owner: 'me' }, `t-${title}`)).key;
  const plan = async (title: string, labels: Record<string, string> = {}): Promise<string> => (await put(t.ctx, p, { kind: `${own.slug}/plans`, title, labels }, `p-${title}`)).key;
  return {
    slug: own.slug,
    p,
    tasks: [await task('Cache the prices'), await task('Show the prices'), await task('Weigh the basket'), await task('Pack the box'), await task('Ship by hand')],
    plans: [await plan('Week 52', { start: '2026-12-21', end: '2026-12-31' }), await plan('Week 53', { start: '2027-01-04', end: '2027-01-08' }), await plan('Postal cutover'), await plan('Week 51', { start: '2026-12-14', end: '2026-12-18', cadence: 'weekly' }), await plan('Parked idea')],
  };
});

test('a closed or put away plan goes missing from Orchestrate, a draft shows as running, or work started by hand counts inside a plan', async () => {
  const t = await shop();
  const { p, slug } = t.made;
  const [a, b, c, d, e] = t.made.tasks as [string, string, string, string, string];
  const [run, next, , past, away] = t.made.plans as [string, string, string, string, string];
  const ctx = t.ctx;
  for (const [k, pl] of [[a, run], [b, next], [c, past], [d, past]] as const) await put(ctx, p, { item: k, plan: pl }, `in-${k}`);
  await move(ctx, p, past, { to: 'running' }, 'run-past');
  await put(ctx, p, { item: a, plan: past }, 'add-a');
  await move(ctx, p, c, { to: 'done' }, 'done-c');
  await put(ctx, p, { item: a, plan: run }, 'back-a');
  await endPlans(ctx, p.orgId, '2026-12-19');
  await move(ctx, p, run, { to: 'running' }, 'run-run');
  await move(ctx, p, away, { to: 'aside' }, 'away');
  await startItem(ctx, p, e, false, 'by-hand');
  const { bands } = await orchestrateBoard(ctx, p, slug, 'mine', {});
  expect(bands.plans.map((x) => [x.title, x.band, x.state])).toEqual([
    ['Week 52', 'running', 'running'],
    ['Week 53', 'next', 'draft'],
    ['Postal cutover', 'next', 'draft'],
    ['Parked idea', 'past', 'aside'],
    ['Week 51', 'past', 'closed'],
  ]);
  // The closed plan's line is its review, read from its history: two when it ran, one added, one shipped.
  expect(bands.plans.find((x) => x.key === past)!.says).toEqual(['Promised 2', 'shipped 1', 'added 1', 'carried 0']);
  // The plan's own run gave its items their go; only the item started by hand stands outside a plan.
  expect(bands.outside.reduce((n, o) => n + o.items, 0)).toBe(1);
});
