import { describe, expect, test } from 'bun:test';
import { flowPlan, layoutFlow } from './flow.ts';
import { ROADMAP_FIXTURE } from './fixture.ts';
import type { RoadmapData, RoadmapItem } from './types.ts';

const item = (key: string, extra: Partial<RoadmapItem> = {}): RoadmapItem => ({ key, title: `Item ${key}`, state: 'planned', stateText: 'Planned', class: 'not-started', lane: 'now', parts: { done: 0, total: 0 }, waitsOn: [], ...extra });

/** An outcome SW-1 with parts SW-2, SW-3 (waits on SW-2), and SW-4 (done); SW-5 is loose work that waits on SW-3; SW-6 is loose and waits on nothing. */
const DATA: RoadmapData = {
  kind: { prefix: 'SW', name: 'Shop work' },
  lanes: [{ id: 'now', text: 'Now' }],
  today: '2026-03-12',
  items: [
    item('SW-1', { title: 'Ship the basket', class: 'in-progress', stateText: 'Building' }),
    item('SW-2', { parent: 'SW-1', class: 'in-progress' }),
    item('SW-3', { parent: 'SW-1', waitsOn: ['SW-2'] }),
    item('SW-4', { parent: 'SW-1', class: 'done', stateText: 'Shipped' }),
    item('SW-5', { waitsOn: ['SW-3'] }),
    item('SW-6'),
  ],
};

describe('the flow of what waits on what', () => {
  test('each outcome is a lane, and loose work its own last lane', () => {
    const plan = flowPlan(DATA);
    expect(plan.lanes.map((l) => [l.item?.key, l.cards.map((c) => c.item.key)])).toEqual([
      ['SW-1', ['SW-2', 'SW-3']],
      [undefined, ['SW-6', 'SW-5']],
    ]);
  });

  test('finished work is counted in its lane, not drawn', () => {
    const lane = flowPlan(DATA).lanes[0]!;
    expect([lane.done, lane.total]).toEqual([1, 3]);
  });

  test('every item stands after each item it waits on, across lanes too', () => {
    const col = new Map(flowPlan(DATA).lanes.flatMap((l) => l.cards.map((c) => [c.item.key, c.col])));
    expect([col.get('SW-2'), col.get('SW-3'), col.get('SW-5'), col.get('SW-6')]).toEqual([0, 1, 2, 0]);
  });

  test('the open work that frees the most is the next to move, and only it', () => {
    const plan = flowPlan(DATA);
    expect(plan.next).toBe('SW-2');
    expect(plan.waits).toEqual([
      { from: 'SW-2', to: 'SW-3' },
      { from: 'SW-3', to: 'SW-5' },
    ]);
    const notes = layoutFlow(DATA).marks.filter((m) => m.t === 'note');
    expect(notes.map((m) => (m.t === 'note' ? m.label.text : ''))).toEqual(['Next to move']);
  });

  test('a loop of waits still places every item once', () => {
    const loop: RoadmapData = { ...DATA, items: [item('SW-7', { waitsOn: ['SW-8'] }), item('SW-8', { waitsOn: ['SW-7'] })] };
    expect(flowPlan(loop).lanes.flatMap((l) => l.cards.map((c) => c.item.key)).sort()).toEqual(['SW-7', 'SW-8']);
  });

  test('a wait line runs from the end of the work waited on to the start of the work that waits', () => {
    const layout = layoutFlow(DATA);
    const box = new Map(layout.boxes.map((b) => [b.id, b]));
    for (const m of layout.marks) {
      if (m.t !== 'wait') continue;
      expect(m.x1).toBe(box.get(m.from)!.x + box.get(m.from)!.w);
      expect(m.x2).toBe(box.get(m.to)!.x);
      expect(m.x2).toBeGreaterThan(m.x1);
    }
  });

  test('a card leads with the work, and its key sits under it', () => {
    const card = layoutFlow(DATA).marks.find((m) => m.t === 'card' && m.key === 'SW-3');
    if (card?.t !== 'card') throw new Error('no card for SW-3');
    expect(card.lines.map((l) => l.text).join(' ')).toBe('Item SW-3');
    expect(card.id.text).toBe('SW-3 · waits');
    expect(card.id.y).toBeGreaterThan(card.lines.at(-1)!.y);
  });

  test('the fixture draws with no card past the picture', () => {
    const layout = layoutFlow(ROADMAP_FIXTURE);
    expect(layout.look).toBe('flow');
    for (const b of layout.boxes) expect(b.x + b.w).toBeLessThanOrEqual(layout.width);
  });
});
