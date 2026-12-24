import { expect, test } from 'bun:test';
import { bare } from '../../packages/hub/src/testing.ts';
import { fold, type ItemState } from '../../packages/hub/src/tracking/state.ts';
import { logOf, stateById } from '../../packages/hub/src/tracking/store.ts';
import { fillScenario } from './fill.ts';
import type { Shape } from './shape.ts';

const TINY: Shape = { counted: 'made up', people: 3, spaces: [{ items: 20, events: 160, documents: 2 }], records: 2, comments: 2, links: 10, textBytes: 120, noteShare: 0.3, spreads: { eventsPerItem: { p10: 2, p50: 5, p90: 20, p99: 40, max: 60 }, itemsPerOwner: { p10: 1, p50: 3, p90: 15, p99: 18, max: 20 }, partsPerParent: { p10: 1, p50: 2, p90: 6, p99: 8, max: 9 }, depth: { p10: 1, p50: 1, p90: 3, p99: 4, max: 4 }, bodyBytes: { p10: 60, p50: 120, p90: 400, p99: 900, max: 1200 } } };

// The bench measures what the fill writes: an item whose row is not its own history would measure a hub nobody could have.
// The shape is uneven, so items sit under work items as well as roadmap items, and each level must be written before the one under it.
test("a filled item's row is the hub's fold of its events in feed order", async () => {
  const t = await bare();
  const built = await fillScenario(t.ctx.db, TINY, 1, { live: false });
  const ids = (await t.ctx.db.query<{ id: string }>('select id from item_rows order by number')).map((r) => r.id);
  expect(ids).toHaveLength(built.counts.items);
  for (const id of ids) {
    let folded: ItemState | undefined;
    for (const e of await logOf(t.ctx.db, id)) folded = fold(folded, e, 'default');
    expect(await stateById(t.ctx.db, id)).toEqual(folded);
  }
});
