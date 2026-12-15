/** A plan's readiness (VAN-5043): read from the same needs the gate checks. */
import { describe, expect, test } from 'bun:test';
import { itemText } from '../text/item-text.ts';
import { world } from '../testing.ts';
import { SHAPED } from './footing-kit.ts';
import { planLine } from './plan-ready.ts';
import { get, type Card } from './read.ts';
import { link, move, put } from './write.ts';


const KINDS = [
  'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n',
  'title: Team unknowns\nkind: { prefix: UNK, name: Team unknowns, base: unknown }\nviews: []\n',
];

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const p = ada.principal;
  await put(t.ctx, p, { kind: 'TW', title: 'Queue the orders', owner: 'me', body: 'Orders go through a queue.' }, 'w1');
  return { p };
});

async function seeded() {
  const t = await base();
  const { p } = t.made;
  const card = async (): Promise<Card> => {
    const [one] = await get(t.ctx, p, ['ADA-1']);
    if (!one || !('card' in one)) throw new Error('no card');
    return one.card;
  };
  return { t, p, card };
}

describe("an item's plan", () => {
  test('is read only where it is approved, says what it lacks, and turns ready as each need is met', async () => {
    const { t, p, card } = await seeded();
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
