/** The views an `observe` block declares are held by every tool a check knows them by: a save's link check, a read, and an outline. */
import { beforeEach, describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { agent, type Agent } from './testing.ts';

const FLOOR = `title: Shop floor
nodes:
  - id: till
    name: Till
    description: Takes the payment.
  - id: racks
    name: The racks
    observe:
      source: shelves
      types: [rack, bin]
      view: { title: Where each bin sits }
views:
  - id: front
    title: The front
    include: { nodes: [till] }
`;

const GUIDE = `title: Guide
views:
  - id: guide
    kind: doc
    title: The guide
    file: pages/guide.md
`;

/** The floor, whose observe block declares a view, and a guide elsewhere that links it. */
const floorWorld = world(async (t) => {
  const a = await agent(t, (await t.bearer('agent')).headers);
  const saved = await a.call('vantage_write', { writes: [{ address: '~/floor', text: FLOOR }] });
  await a.call('vantage_write', { writes: [{ address: '~/guide', text: GUIDE }, { address: '~/guide/pages/guide.md', text: '# Guide\n\nSee [where each bin sits](view:floor>racks-placement).\n' }] });
  return { floor: `${/saved (\S+)\/floor version/.exec(saved)![1]!}/floor` };
});

describe('the views an observe block declares', () => {
  let a: Agent;
  let floor: string;
  beforeEach(async () => {
    const t = await floorWorld();
    a = await agent(t, (await t.bearer('agent')).headers);
    floor = t.made.floor;
  });

  test('a save that changes only a description takes nothing a page elsewhere links', async () => {
    const patched = await a.call('vantage_patch', { edits: [{ address: floor, old: 'Takes the payment.', new: 'Takes the payment and prints the receipt.' }] });
    expect(patched).toContain('saved');
    expect(patched).not.toContain('took away');
  });

  test('a read answers the lines that add it, and an outline lists it beside the written views', async () => {
    expect(await a.call('vantage_read', { addresses: [`${floor}#views.racks-placement`] })).toContain('view: { title: Where each bin sits }');
    const outline = await a.call('vantage_outline', { address: floor });
    expect(outline).toContain('  front  relation  The front');
    expect(outline).toContain('  racks-placement  relation  Where each bin sits  L11-11  observe on racks');
  });
});
