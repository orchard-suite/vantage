/** The views an `observe` block declares are held by every tool a check knows them by: a save's link check, a render, a read, and an outline. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';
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

describe('the views an observe block declares', () => {
  let t: TestApp;
  let a: Agent;
  let floor: string;
  beforeAll(async () => {
    t = await testApp();
    a = await agent(t, (await t.bearer('agent')).headers);
    const saved = await a.call('vantage_write', { writes: [{ address: '~/floor', text: FLOOR }] });
    floor = `${/saved (\S+)\/floor version/.exec(saved)![1]!}/floor`;
    await a.call('vantage_write', { writes: [{ address: '~/guide', text: GUIDE }, { address: '~/guide/pages/guide.md', text: '# Guide\n\nSee [where each bin sits](view:floor>racks-placement).\n' }] });
  });
  afterAll(() => t.ctx.db.close());

  test('a save that changes only a description takes nothing a page elsewhere links', async () => {
    const patched = await a.call('vantage_patch', { edits: [{ address: floor, old: 'Takes the payment.', new: 'Takes the payment and prints the receipt.' }] });
    expect(patched).toContain('saved');
    expect(patched).not.toContain('took away');
  });

  test('a render draws one', async () => {
    const drawn = await a.attempt('vantage_render', { address: floor, view: 'racks-placement', format: 'svg' });
    expect(drawn.text).not.toContain('unknown-view');
    expect(drawn.isError).toBe(false);
  });

  test('a read answers the lines that add it', async () => {
    expect(await a.call('vantage_read', { addresses: [`${floor}#views.racks-placement`] })).toContain('view: { title: Where each bin sits }');
  });

  test('an outline lists it beside the written views', async () => {
    const outline = await a.call('vantage_outline', { address: floor });
    expect(outline).toContain('  front  relation  The front');
    expect(outline).toContain('  racks-placement  relation  Where each bin sits  L11-11  observe on racks');
  });
});
