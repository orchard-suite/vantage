/** The roadmap health facts (VAN-3067), gathered from a hub: each roadmap's open items with what they wait on, the records that owe work, and the records on no seam of the spine. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { link, move, put } from '../tracking/write.ts';
import { healthFacts } from './health.ts';
import { runDetectors } from './run.ts';
import { findItem } from '../tracking/access.ts';
import { indexSeams } from '../conflicts/seams.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { append, HUB, stateById } from '../tracking/store.ts';

const KINDS = [
  'title: Roadmap\nkind: { prefix: RM, name: Roadmap, base: roadmap-item, parts: [RM], labels: [{ name: size, type: choice, choices: [S, M, L, XL] }] }\nviews: []\n',
  'title: Insights\nkind: { prefix: INS, name: Insights, base: insight }\nviews: []\n',
];
const BASE = { category: 3, deciders: ['maintainers@example.com'], context: 'Why it was needed.', consequences: 'What follows.', alternatives: [] };
const CODE = 'Orders pay in one step.\n\n### What this means for the code\n\n- The checkout posts once.';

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
    const outcome = await item('Shoppers pay in one step', { horizon: 'now', size: 'L' });
    const form = await item('One-step form', { horizon: 'now', size: 'M' }, outcome);
    const cache = await item('Cache the prices', { horizon: 'later', size: 'S' }, outcome);
    const loose = await item('Refund page', { horizon: 'now' });
    const old = await item('Old idea', { horizon: 'later' }, outcome);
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
    expect(titles).toContain(`${form} is in now but waits on ${cache}, in later`);
    expect(titles).toContain(`${loose} waits on ${old}, which is dropped`);
    expect(titles).toContain(`${loose} serves no initiative`);
    expect(titles).toContain(`${loose} is planned for now but has no size`);
    expect(titles).toContain('Roadmap has 3 items in now and no order');
  });

  test('an item its owner set aside asks nothing of the roadmap: it serves no initiative, and no finding says so', async () => {
    const { t, p, ws } = await seeded();
    const outcome = (await put(t.ctx, p, { kind: 'RM', title: 'Shoppers pay in one step', owner: 'me', labels: { horizon: 'now', size: 'L' } }, 'a1')).key;
    await put(t.ctx, p, { kind: 'RM', title: 'One-step form', owner: 'me', labels: { horizon: 'now', size: 'M' }, parent: outcome }, 'a2');
    const idle = (await put(t.ctx, p, { kind: 'RM', title: 'Refund page', owner: 'me', labels: { horizon: 'next', size: 'S' } }, 'a3')).key;
    const loose = (await put(t.ctx, p, { kind: 'RM', title: 'Gift cards', owner: 'me', labels: { horizon: 'next', size: 'S' } }, 'a4')).key;
    // Started once, then its owner set it aside.
    const id = (await findItem(t.ctx, p, idle)).item.id;
    await itemTransaction(t.ctx.db, async (tx) => {
      await append(tx, { orgId: p.orgId, itemId: id, before: await stateById(tx, id, true), data: { type: 'moved', from: 'planned', to: 'resting', class: 'in-progress' }, actor: HUB, key: undefined, answer: 'test', named: () => [] });
    });
    await move(t.ctx, p, idle, { to: 'aside', note: 'Not this quarter.' }, 'a5');
    const rm = (await healthFacts(t.ctx.db, p.orgId)).roadmaps.find((r) => r.kind === `${ws}/roadmap`)!;
    expect(rm.items.map((x) => x.key)).not.toContain(idle);
    const { raised } = await runDetectors(t.ctx, p.orgId, 'event');
    const titles = await Promise.all(raised.map(async (key) => (await findItem(t.ctx, p, key)).item.title));
    expect(titles).toContain(`${loose} serves no initiative`);
    expect(titles).not.toContain(`${idle} serves no initiative`);
  });

  test('a record owes work when it says what it means for the code and no item links it, from the day its registry first tracked a record', async () => {
    const { t, p, record } = await seeded();
    await record('Before tracking', CODE, '2026-10-01');
    await record('Tracked', CODE, '2026-11-01');
    await record('Owes work', CODE, '2026-11-05');
    await record('Writes down what stands', 'Orders pay in one step.', '2026-11-06');
    const key = (await put(t.ctx, p, { kind: 'RM', title: 'Build the tracked one', owner: 'me', labels: { horizon: 'now', size: 'S' } }, 'w1')).key;
    expect((await healthFacts(t.ctx.db, p.orgId)).owed).toEqual([]);
    await link(t.ctx, p, key, { rel: 'decision', target: 'ARC-3002' }, 'd1');
    expect((await healthFacts(t.ctx.db, p.orgId)).owed.map((r) => r.record)).toEqual(['ARC-3003']);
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
