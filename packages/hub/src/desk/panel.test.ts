/** The Desk's side panel (VAN-3135 point 8): what shipped lately counts only work that shipped. */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { move, put } from '../tracking/write.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { shippedLately, shippedState } from './panel.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const EXPEDITED = 'title: Shop roadmap\nkind: { prefix: SHOP, name: Shop roadmap, base: delivery-expedited }\nviews: []\n';
const AGENTIC = 'title: Shop builds\nkind: { prefix: SB, name: Shop builds, base: agentic-work }\nviews: []\n';

/** Ada's own space with a work kind, an agentic kind, and a roadmap kind. */
const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of [WORK, AGENTIC, EXPEDITED]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  return { ada: ada.principal as Principal };
});

describe("the Inbox's side panel", () => {
  test('a state counts as shipped when it is done, or entered only by a move the hub makes on proof', async () => {
    const t = await shop();
    const def = (await kindNamed(t.ctx.db, t.made.ada.orgId, 'SB'))!.definition;
    expect(['building', 'verifying', 'shipping', 'releasing', 'done'].map((st) => shippedState(def, st))).toEqual([false, false, false, true, true]);
    // Proof that only starts the work ships nothing: a roadmap item building on its first commit is under way.
    const road = (await kindNamed(t.ctx.db, t.made.ada.orgId, 'SHOP'))!.definition;
    expect(['planned', 'building', 'shipped'].map((st) => shippedState(road, st))).toEqual([false, false, true]);
  });

  test("shipped lists the reader's items that shipped, and never one still under way", async () => {
    const t = await shop();
    const { ada } = t.made;
    await put(t.ctx, ada, { kind: 'SW', title: 'Show the sale price', owner: 'me' }, 'p1');
    await put(t.ctx, ada, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p2');
    await move(t.ctx, ada, 'ADA-2', { to: 'doing' }, 'm0');
    await move(t.ctx, ada, 'ADA-1', { to: 'doing' }, 'm1');
    await move(t.ctx, ada, 'ADA-1', { to: 'done', note: 'It shows on the shop.' }, 'm2');
    expect((await shippedLately(t.ctx, ada)).map((x) => x.key)).toEqual(['ADA-1']);
  });
});
