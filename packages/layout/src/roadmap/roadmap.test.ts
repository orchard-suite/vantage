import { describe, expect, test } from 'bun:test';
import { ROADMAP_FIXTURE as DATA } from './fixture.ts';
import { layoutRoadmap } from './index.ts';
import { laneFacts, outcomeLanes, outcomePath } from './outcomes.ts';
import { roadmapWindow } from './timeline.ts';
import type { Mark, RoadmapData } from './types.ts';

const of = <T extends Mark['t']>(marks: readonly Mark[], t: T): Extract<Mark, { t: T }>[] => marks.filter((m): m is Extract<Mark, { t: T }> => m.t === t);

describe('timeline of outcomes', () => {
  const l = layoutRoadmap(DATA, { look: 'timeline' });
  const spans = of(l.marks, 'span');
  const span = (k: string): Extract<Mark, { t: 'span' }> => spans.find((s) => s.key === k)!;

  test('each outcome is a lane by its short name, with its parts done and when it lands; loose work has a lane of its own', () => {
    const lanes = of(l.marks, 'outcome');
    expect(lanes.map((o) => o.name.text)).toEqual(['Early game', 'Late game', 'Not under an outcome']);
    expect(lanes[0]!.facts.text).toBe('4 of 7 done · lands Mar 20');
    expect(lanes[0]!.meter?.share).toBeCloseTo(4 / 7);
    expect(lanes[2]!.hue).toBe(-1);
  });

  test('a lane holds its own parts: finished lately, under way, and not started; a dropped part and old finished ones leave', () => {
    const lane = (k: string): string[] => {
      const o = of(l.marks, 'outcome').find((x) => x.key === k)!;
      return spans.filter((s) => s.y > o.y && s.y < o.y + o.h).map((s) => s.key);
    };
    expect(lane('CMT-40').sort()).toEqual(['CMT-23', 'CMT-24', 'CMT-6', 'CMT-9']);
    expect(lane('CMT-41').sort()).toEqual(['CMT-10', 'CMT-11', 'CMT-14', 'CMT-16', 'CMT-20', 'CMT-26']);
    expect(of(l.marks, 'note').some((n) => n.label.text.startsWith('3 more finished before'))).toBe(true);
  });

  test('work under way is solid to today, its landing window striped from the median to the 85th percentile', () => {
    const today = of(l.marks, 'today')[0]!.x;
    const lab = span('CMT-9');
    expect(lab.kind).toBe('building');
    expect(lab.solid).toBeCloseTo(today, 0);
    expect(lab.window!.x).toBeGreaterThan(lab.x);
    expect(lab.window!.x + lab.window!.w).toBeCloseTo(lab.x + lab.w, 0);
  });

  test('work not started is planned, and what waits on open work says so', () => {
    expect(span('CMT-24').kind).toBe('planned');
    expect(span('CMT-24').blocked).toBe(true);
    expect(span('CMT-9').blocked).toBe(false);
    expect(span('CMT-6').kind).toBe('done');
  });

  test('bars on one row never meet, names included', () => {
    for (const lane of outcomeLanes(DATA, roadmapWindow(DATA).start, 10)) {
      const rows = new Map<number, typeof lane.bars>();
      for (const b of lane.bars) rows.set(b.track, [...(rows.get(b.track) ?? []), b]);
      for (const row of rows.values()) for (let k = 1; k < row.length; k++) expect(row[k]!.span.start).toBeGreaterThanOrEqual(row[k - 1]!.span.end);
    }
  });

  test('finished parts a day apart share a row, each name cut to fit inside its bar', () => {
    const done = DATA.items.find((i) => i.key === 'CMT-6')!;
    const day = (n: number): string => `2026-03-${String(n).padStart(2, '0')}`;
    const parts = [1, 2, 3, 4, 5, 6].map((n) => ({ ...done, key: `CMT-9${n}`, title: `A long finished part, number ${n}, whose name runs far past its bar`, began: day(n * 3), ended: day(n * 3 + 1) }));
    const data: RoadmapData = { ...DATA, items: [...DATA.items, ...parts.map((p) => ({ ...p, parent: 'CMT-40' }))] };
    const lane = outcomeLanes(data, roadmapWindow(data).start, 30).find((o) => o.item?.key === 'CMT-40')!;
    const bars = lane.bars.filter((b) => b.item.key.startsWith('CMT-9') && b.item.key.length === 6);
    expect(new Set(bars.map((b) => b.track)).size).toBe(1);
    for (const b of bars) expect(b.name.text.length).toBeLessThan(b.item.title.length);
  });

  test('a roadmap with no outcome at all is laid out by horizon; beside outcomes, loose work is one lane', () => {
    const flat: RoadmapData = { ...DATA, byHorizon: true, items: DATA.items.filter((i) => !i.parts.total).map(({ parent: _, ...i }) => i) };
    const lanes = outcomeLanes(flat, roadmapWindow(flat).start, 10);
    expect(lanes.map((l) => l.name)).toEqual(['Now', 'Next', 'Later'].filter((n) => lanes.some((l) => l.name === n)));
    expect(lanes.length).toBeGreaterThan(1);
    expect(lanes.every((l) => l.item === undefined)).toBe(true);
    const nested = outcomeLanes({ ...DATA, byHorizon: true }, roadmapWindow(DATA).start, 10).map((l) => l.name);
    expect(nested).toEqual(['Early game', 'Late game', 'Not under an outcome']);
  });

  test('a map far out is a lane per place, its top items as bars, an outcome among them opening; a place with no items still shows its work', () => {
    const roots = new Set(DATA.items.filter((i) => !i.parent).map((i) => i.key));
    const map: RoadmapData = { ...DATA, byPlace: true, lanes: [{ id: 'p-cmt', text: 'Camp', work: 9 }, { id: 'p-dry', text: 'Dry dock', work: 2 }], items: DATA.items.map((i) => ({ ...i, lane: 'p-cmt' })) };
    const lanes = outcomeLanes(map, roadmapWindow(map).start, 10);
    expect(lanes.map((l) => [l.place, l.name])).toEqual([['p-cmt', 'Camp'], ['p-dry', 'Dry dock']]);
    expect(lanes[0]!.bars.map((b) => b.item.key).every((k) => roots.has(k))).toBe(true);
    expect(lanes[0]!.bars.some((b) => b.opens)).toBe(true);
    expect(lanes[1]!.bars).toEqual([]);
    expect(laneFacts(lanes[1]!)).toBe('2 open · 0 of 0 done · no forecast yet');
    expect(laneFacts(lanes[0]!).startsWith('9 open · ')).toBe(true);
  });

  test('the scale is set by the bars, not by an outcome that began long ago', () => {
    const { start } = roadmapWindow(DATA);
    expect(start).toBeGreaterThan(roadmapWindow({ ...DATA, items: DATA.items.map((i) => (i.key === 'CMT-22' ? { ...i, began: '2026-01-02' } : i)) }).start);
  });

  test('the milestone stands at risk', () => {
    expect(of(l.marks, 'milestone')[0]!.atRisk).toBe(true);
  });
});

describe('an outcome as its path', () => {
  test('its parts stand in the order they land, finished first, and the first open one is here', () => {
    const p = outcomePath(DATA)!;
    expect(p.item!.key).toBe('CMT-40');
    expect(p.stops.map((s) => s.item.key)).toEqual(['CMT-1', 'CMT-2', 'CMT-3', 'CMT-6', 'CMT-9', 'CMT-24', 'CMT-23']);
    expect(p.stops[p.here]!.item.key).toBe('CMT-9');
    expect(p.lands).toBe('2026-03-20');
  });

  test('the picture travels the line up to here, then ends at the outcome and its landing day', () => {
    const l = layoutRoadmap(DATA, { look: 'path', toward: 'CMT-40' });
    const rails = of(l.marks, 'rail');
    expect(rails.map((r) => r.travelled)).toEqual([true, true, true, true, false, false, false]);
    expect(of(l.marks, 'stop').find((s) => s.here)!.key).toBe('CMT-9');
    expect(of(l.marks, 'note').some((n) => n.label.text === 'You are here')).toBe(true);
    const end = of(l.marks, 'terminus')[0]!;
    expect(end.date.text).toBe('lands Mar 20');
    expect(end.x).toBeGreaterThan(Math.max(...of(l.marks, 'stop').map((s) => s.x)));
  });

  test('a dropped part is no stop, and nothing finished puts here at the start', () => {
    const p = outcomePath(DATA, 'CMT-41')!;
    expect(p.stops.map((s) => s.item.key)).not.toContain('CMT-7');
    expect(p.here).toBe(0);
  });

  test('with no outcome that has parts, it says so', () => {
    const { milestone: _m, ...rest } = DATA;
    const bare: RoadmapData = { ...rest, items: DATA.items.map(({ parent: _p, ...i }) => i) };
    expect(of(layoutRoadmap(bare, { look: 'path' }).marks, 'note')[0]!.label.text).toContain('No outcome');
  });
});
