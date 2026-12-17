import { expect, test } from 'bun:test';
import { flowPlan, layoutFlow } from './flow.ts';
import type { RoadmapData, RoadmapItem } from './types.ts';

const item = (key: string, extra: Partial<RoadmapItem> = {}): RoadmapItem => ({ key, title: `Item ${key}`, state: 'planned', stateText: 'Planned', class: 'not-started', lane: 'now', parts: { done: 0, total: 0 }, waitsOn: [], ...extra });

/** An initiative SW-1 with parts SW-2, SW-3 (waits on SW-2), and SW-4 (done); SW-5 is loose work that waits on SW-3; SW-6 is loose and waits on nothing. */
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

test('the flow places every item once after what it waits on, a loop too, and only the work that frees most moves next', () => {
  // every item stands after each item it waits on, across lanes too
  {
    const col = new Map(flowPlan(DATA).lanes.flatMap((l) => l.cards.map((c) => [c.item.key, c.col])));
    expect([col.get('SW-2'), col.get('SW-3'), col.get('SW-5'), col.get('SW-6')]).toEqual([0, 1, 2, 0]);
  }
  // the open work that frees the most is the next to move, and only it
  {
    const plan = flowPlan(DATA);
    expect(plan.next).toBe('SW-2');
    expect(plan.waits).toEqual([
      { from: 'SW-2', to: 'SW-3' },
      { from: 'SW-3', to: 'SW-5' },
    ]);
    const notes = layoutFlow(DATA).marks.filter((m) => m.t === 'note');
    expect(notes.map((m) => (m.t === 'note' ? m.label.text : ''))).toEqual(['Next to move']);
  }
  // a loop of waits still places every item once
  {
    const loop: RoadmapData = { ...DATA, items: [item('SW-7', { waitsOn: ['SW-8'] }), item('SW-8', { waitsOn: ['SW-7'] })] };
    expect(flowPlan(loop).lanes.flatMap((l) => l.cards.map((c) => c.item.key)).sort()).toEqual(['SW-7', 'SW-8']);
  }
});

