/** The roadmap health facts (VAN-3067), gathered from a hub: each roadmap's open items with what they wait on, the records that owe work, and the records on no seam of the spine. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { link, move, put } from '../tracking/write.ts';
import { healthFacts } from './health.ts';
import { runDetectors } from './run.ts';
import { findItem } from '../tracking/access.ts';
import type { Principal } from '../auth/principal.ts';
import { indexSeams } from '../conflicts/seams.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { append, HUB, stateById } from '../tracking/store.ts';

const KINDS = [
  'title: Roadmap\nkind: { prefix: RM, name: Roadmap, base: roadmap-item, labels: [{ name: size, type: choice, choices: [S, M, L, XL] }] }\nviews: []\n',
  'title: Insights\nkind: { prefix: INS, name: Insights, base: insight }\nviews: []\n',
];
const BASE = { category: 3, deciders: ['maintainers@example.com'], context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };

/** Ada's roadmap and insight kinds, and the ARC registry, with nothing in them. */
const planning = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'ARC', name: 'Architecture' }) })).status).toBe(201);
  return { ws };
});

async function seeded() {
  const t = await planning();
  const { ws } = t.made;
  const ada = await t.bearer('ada');
  const record = async (title: string, decision: string, decidedOn: string): Promise<void> => {
    expect((await t.json('/api/v1/registries/ARC/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...BASE, title, decision, decidedOn }) })).status).toBe(201);
  };
  return { t, ws, ada, p: ada.principal, record };
}

describe('roadmap health facts', () => {
  test('a roadmap reads each open item with its horizon, size, initiative, parts, and waits, and the detectors raise what is wrong', async () => {
    const { t, p, ws } = await seeded();
    let n = 0;
    const item = async (title: string, labels: Record<string, string>, parent?: string): Promise<string> => (await put(t.ctx, p, { kind: 'RM', title, owner: 'me', body: '## Seen in use\n\nA buyer paid twice.\n', labels, ...(parent ? { parent } : {}) }, `p${n++}`)).key;
    // A roadmap kind takes its own items as parts though its file names none. Until one has a part it is a plain list, so the first item is told of no epic.
    const first = await put(t.ctx, p, { kind: 'RM', title: 'Shoppers pay in one step', owner: 'me', body: '## Seen in use\n\nA buyer paid twice.\n', labels: { size: 'L' } }, `p${n++}`);
    expect(first.line).not.toContain('epic');
    const outcome = first.key;
    const form = await item('One-step form', { size: 'M' }, outcome);
    const cache = await item('Cache the prices', { size: 'S' }, outcome);
    const refund = await put(t.ctx, p, { kind: 'RM', title: 'Refund page', owner: 'me', body: '## Seen in use\n\nA buyer paid twice.\n' }, 'loose');
    const loose = refund.key;
    // Filing never blocks (VAN-3186): the write lands and tells its writer the fix, naming the initiative to pick (VAN-3195).
    expect(refund.line).toContain(`Fix now: ${loose} sits under no epic`);
    expect(refund.line).toContain(`${outcome} (Shoppers pay in one step)`);
    const old = await item('Old idea', {}, outcome);
    // Its work in a running plan is now (VAN-3211); joining one with no size asks for it.
    const sprint = (await put(t.ctx, p, { kind: `${ws}/plans`, title: 'Sprint 1' }, 'sprint')).key;
    await put(t.ctx, p, { item: form, plan: sprint }, 'in-form');
    expect((await put(t.ctx, p, { item: loose, plan: sprint }, 'in-loose')).line).toContain(`${loose} is in a plan with no size`);
    await move(t.ctx, p, sprint, { to: 'running' }, 'run');
    await link(t.ctx, p, form, { rel: 'waits-on', target: cache }, 'l1');
    await link(t.ctx, p, loose, { rel: 'waits-on', target: old }, 'l2');
    await move(t.ctx, p, old, { to: 'dropped', note: 'Not needed.' }, 'm1');

    const h = await healthFacts(t.ctx.db, p.orgId);
    const rm = h.roadmaps.find((r) => r.kind === `${ws}/roadmap`)!;
    expect(rm).toMatchObject({ horizons: ['now', 'next', 'later'], sized: true, outcomes: true });
    expect(rm.items.map((x) => x.key)).toEqual([outcome, form, cache, loose]);
    expect(rm.items.find((x) => x.key === outcome)).toMatchObject({ parts: 2, parent: null });
    expect(rm.items.find((x) => x.key === form)!.waitsOn).toEqual([{ key: cache, horizon: 'later', rank: null, sameKind: true, state: 'planned', parked: false, open: true }]);
    expect(rm.items.find((x) => x.key === loose)!.waitsOn[0]).toMatchObject({ key: old, state: 'dropped', parked: true, open: false });

    const { raised } = await runDetectors(t.ctx, p.orgId, 'event');
    const titles = (await Promise.all(raised.map(async (key) => (await findItem(t.ctx, p, key)).item.title))).sort();
    // The hub names each item by what it is and its title, never its key alone (VAN-0023).
    // One card for the item that holds work up, however many wait on it.
    expect(titles).toContain('Roadmap item "Cache the prices" is planned after an item that waits on it');
    expect(titles.some((x) => /waits on roadmap item ".*", which is dropped$/.test(x))).toBe(true);
    expect(titles.some((x) => /^Roadmap item ".*" is planned for now but has no size$/.test(x))).toBe(true);

    // A run that files two separate items is asked which comes first, at the second write and never the first (VAN-3218).
    const run: Principal = { ...p, surface: 'mcp', run: 'run-1' };
    const counted = await put(t.ctx, run, { kind: 'RM', title: 'Count the refunds', owner: 'me' }, 'apart-1');
    const cut = await put(t.ctx, run, { kind: 'RM', title: 'Cut the refunds', owner: 'me', parent: outcome }, 'apart-2');
    expect(counted.line).not.toContain('stands apart');
    expect(cut.line).toContain(`${cut.key} stands apart from ${counted.key} (Count the refunds), which this run also filed`);
    // A part of the same parent is held by its parent's lineup, and is asked nothing.
    expect((await put(t.ctx, run, { kind: 'RM', title: 'Refund in one press', owner: 'me', parent: outcome }, 'apart-3')).line).not.toContain(`from ${cut.key}`);

    // An epic reported done with parts still open says so, naming them, and lands (VAN-3195).
    const reported = await move(t.ctx, p, outcome, { to: 'reported', note: 'The form ships.' }, 'm2');
    expect(reported.line).toContain(`${outcome} is done with parts still open: `);
    expect(reported.line).toContain(`${form} (One-step form)`);
  });

  test('an item its owner set aside asks nothing of the roadmap', async () => {
    const { t, p, ws } = await seeded();
    const outcome = (await put(t.ctx, p, { kind: 'RM', title: 'Shoppers pay in one step', owner: 'me', labels: { size: 'L' } }, 'a1')).key;
    await put(t.ctx, p, { kind: 'RM', title: 'One-step form', owner: 'me', labels: { size: 'M' }, parent: outcome }, 'a2');
    const idle = (await put(t.ctx, p, { kind: 'RM', title: 'Refund page', owner: 'me', labels: { size: 'S' } }, 'a3')).key;
    // Started once, then its owner set it aside.
    const id = (await findItem(t.ctx, p, idle)).item.id;
    await itemTransaction(t.ctx.db, async (tx) => {
      await append(tx, { orgId: p.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'moved', from: 'planned', to: 'resting', class: 'in-progress' }, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
    await move(t.ctx, p, idle, { to: 'aside', note: 'Not this quarter.' }, 'a5');
    const rm = (await healthFacts(t.ctx.db, p.orgId)).roadmaps.find((r) => r.kind === `${ws}/roadmap`)!;
    expect(rm.items.map((x) => x.key)).not.toContain(idle);
  });

  test('a record filed since the spine and cited on none of its seams is seamless; one before the spine, or on a seam, is not', async () => {
    const { t, ws, ada, p, record } = await seeded();
    await record('On the seam', 'Orders pay in one step.', '2026-12-01');
    await record('Off the seam', 'Buttons are green.', '2026-12-02');
    const spine = 'title: Spine\nviews:\n  - { id: spine, kind: doc, title: The Spine, file: pages/spine.md }\n';
    expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'spine', yaml: spine, pages: { 'pages/spine.md': '# Spine\n\n- **Payment** One step (ARC-3001).\n' } }) })).status).toBe(201);
    await indexSeams(t.ctx, t.ctx.db, p.orgId, (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws]))[0]!.id);
    await t.ctx.db.query("update decisions set decided_on = '2020-01-01' where number = 3002");
    expect((await healthFacts(t.ctx.db, p.orgId)).seamless).toEqual([]);
    await t.ctx.db.query("update decisions set decided_on = '2999-01-01' where number = 3002");
    expect((await healthFacts(t.ctx.db, p.orgId)).seamless.map((r) => [r.record, r.spine])).toEqual([['ARC-3002', `${ws}/spine`]]);
  });
});
