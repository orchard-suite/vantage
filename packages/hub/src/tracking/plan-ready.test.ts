/** A plan's readiness and a step's Sprout work (VAN-5043): read from the same needs the gate checks. */
import { afterEach, describe, expect, test } from 'bun:test';
import { itemText } from '../text/item-text.ts';
import { testApp, type TestApp } from '../testing.ts';
import { SHAPED } from './footing-kit.ts';
import { shippedDef } from './kinds.ts';
import { planLine, stepJob } from './plan-ready.ts';
import { get, type Card } from './read.ts';
import { link, move, put } from './write.ts';

const opened: TestApp[] = [];
afterEach(async () => {
  for (const t of opened.splice(0)) await t.ctx.db.close();
});

const KINDS = [
  'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n',
  'title: Team unknowns\nkind: { prefix: UNK, name: Team unknowns, base: unknown }\nviews: []\n',
];

async function world() {
  const t = await testApp();
  opened.push(t);
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Queue the orders', owner: 'me', body: 'Orders go through a queue.' }, 'w1');
  const card = async (): Promise<Card> => {
    const [one] = await get(t.ctx, p, ['ADA-1']);
    if (!one || !('card' in one)) throw new Error('no card');
    return one.card;
  };
  return { t, p, card };
}

describe("an item's plan", () => {
  test('is read only where it is approved, says what it lacks, and turns ready as each need is met', async () => {
    const { t, p, card } = await world();
    expect((await card()).plan).toBeUndefined();
    await move(t.ctx, p, 'ADA-1', { to: 'shaping' }, 's1');
    const bare = (await card()).plan!;
    expect(bare).toMatchObject({ ready: false, missing: ['a Done when list', 'a size'] });
    expect(bare.by).toBe('ada@example.com');
    expect(itemText(await card(), '')).toContain('plan: "not ready: it needs a Done when list and a size (written by');
    await put(t.ctx, p, { item: 'ADA-1', labels: { size: 'small' }, body: SHAPED }, 'b1');
    await put(t.ctx, p, { kind: 'UNK', title: 'Which queue do orders use', owner: 'me', labels: { by: 'research' } }, 'u1');
    await link(t.ctx, p, 'ADA-1', { rel: 'waits-on', target: 'ADA-2' }, 'l1');
    expect((await card()).plan).toMatchObject({ ready: false, missing: ['an answer to ADA-2'] });
    await move(t.ctx, p, 'ADA-2', { to: 'answered', note: 'The platform queue.' }, 'a1');
    const ready = (await card()).plan!;
    expect(planLine(ready)).toBe('ready');
    // The gate agrees with the read: the approval it said was open now passes.
    expect((await move(t.ctx, p, 'ADA-1', { to: 'ready' }, 'r1')).line).toContain('shaping → ready');
    expect((await card()).plan).toBeUndefined();
  });
});

describe("a step's Sprout work", () => {
  const def = shippedDef('agentic-work');
  test('Triage, Shaping, and Verifying each name one button for the step, its guide, and the move that ends it', () => {
    expect(stepJob(def, 'triage')).toMatchObject({ button: 'Talk it over with Sprout', guide: 'guide#the-base-for-agentic-work' });
    const shaping = stepJob(def, 'shaping')!;
    expect(shaping).toMatchObject({ step: 'Shaping', button: 'Shape it with Sprout', ends: { to: 'ready' } });
    expect(shaping.asks).toContain('The plan is ready when');
    expect(stepJob(def, 'verifying')).toMatchObject({ button: 'Check it with Sprout' });
  });

  test('a step whose work is an agent run or the proof has no button', () => {
    for (const s of ['ready', 'building', 'shipping', 'releasing', 'done']) expect(stepJob(def, s)).toBeUndefined();
  });
});
