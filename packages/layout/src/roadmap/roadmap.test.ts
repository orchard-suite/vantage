import { describe, expect, test } from 'bun:test';
import { ROADMAP_FIXTURE as DATA } from './fixture.ts';
import { layoutRoadmap } from './index.ts';
import type { Mark, RoadmapData } from './types.ts';

const of = <T extends Mark['t']>(marks: readonly Mark[], t: T): Extract<Mark, { t: T }>[] => marks.filter((m): m is Extract<Mark, { t: T }> => m.t === t);

describe('lanes', () => {
  test('open items are cards in their lane, in place order; done and parked fold into a shelf', () => {
    const l = layoutRoadmap(DATA, { look: 'lanes' });
    const cards = of(l.marks, 'card');
    expect(cards.map((c) => c.key)).toEqual(['CMT-9', 'CMT-23', 'CMT-24', 'CMT-22', 'CMT-26', 'CMT-10', 'CMT-14', 'CMT-16', 'CMT-11', 'CMT-12', 'CMT-20']);
    const now = cards.filter((c) => c.x === cards[0]!.x);
    expect(now.map((c) => c.key)).toEqual(['CMT-9', 'CMT-23', 'CMT-24', 'CMT-22']);
    expect(of(l.marks, 'shelf').map((s) => s.id)).toEqual(['shelf:now', 'shelf:next']);
    expect(of(l.marks, 'shelf')[0]!.label.text).toStartWith('3 done:');
  });

  test('an opened shelf shows its items dimmed, and an opened card lists its parts', () => {
    const l = layoutRoadmap(DATA, { look: 'lanes', open: new Set(['shelf:now', 'CMT-9']) });
    const cards = of(l.marks, 'card');
    expect(cards.find((c) => c.key === 'CMT-1')?.dim).toBe(true);
    const lab = cards.find((c) => c.key === 'CMT-9')!;
    expect(lab.open).toBe(true);
    expect(lab.lines.filter((x) => x.role === 'part-key').map((x) => x.text)).toEqual(['CMW-15', 'CMW-13', 'CMW-46', 'CMW-47', 'CMW-48']);
    expect(lab.h).toBeGreaterThan(cards.find((c) => c.key === 'CMT-23')!.h);
  });

  test('warnings read on the card: waiting on an answer, quiet, and late against a promise', () => {
    const cards = of(layoutRoadmap(DATA, { look: 'lanes' }).marks, 'card');
    expect(cards.find((c) => c.key === 'CMT-23')!.tone).toBe('asking');
    expect(cards.find((c) => c.key === 'CMT-22')!.lines.some((x) => x.text === 'quiet 10d')).toBe(true);
    expect(cards.find((c) => c.key === 'CMT-24')!.tone).toBe('late');
  });

  test('an arrow runs from each item to the one that waits on it', () => {
    expect(of(layoutRoadmap(DATA, { look: 'lanes' }).marks, 'edge')).toHaveLength(8);
  });
});

describe('timeline', () => {
  const l = layoutRoadmap(DATA, { look: 'timeline' });

  test('a done item stands on its proof, and an attested one is hollow', () => {
    const bars = of(l.marks, 'bar');
    expect(bars.find((b) => b.key === 'CMT-1')!.attested).toBe(false);
    expect(bars.find((b) => b.key === 'CMT-3')!.attested).toBe(true);
  });

  test('open work runs to today and its forecast band from today to the 85th percentile, marked at the median', () => {
    const today = of(l.marks, 'today')[0]!.x;
    const bar = of(l.marks, 'bar').find((b) => b.key === 'CMT-9')!;
    expect(bar.x + bar.w).toBeCloseTo(today, 0);
    const band = of(l.marks, 'band').find((b) => b.key === 'CMT-9')!;
    expect(band.x).toBeCloseTo(today, 0);
    expect(band.mid).toBeGreaterThan(band.x);
    expect(band.x + band.w).toBeGreaterThan(band.mid);
  });

  test('the milestone stands at risk, and its chain is ringed', () => {
    expect(of(l.marks, 'milestone')[0]!.atRisk).toBe(true);
    expect(of(l.marks, 'ring')).toHaveLength(5);
  });

  test('an item with no date and no forecast says so', () => {
    expect(of(l.marks, 'note').some((n) => n.label.text === 'no forecast yet')).toBe(true);
  });
});

describe('path', () => {
  test('items stand in columns by what they wait on, ending at the milestone', () => {
    const l = layoutRoadmap(DATA, { look: 'path' });
    const x = new Map(of(l.marks, 'card').map((c) => [c.key, c.x]));
    expect(x.get('CMT-9')).toBeLessThan(x.get('CMT-26')!);
    expect(x.get('CMT-26')).toBeLessThan(x.get('CMT-14')!);
    expect(x.get('CMT-16')).toBeLessThan(x.get('CMT-20')!);
    // Only what reaches the milestone stands.
    expect(x.has('CMT-24')).toBe(false);
    expect(of(l.marks, 'milestone')[0]!.x).toBeGreaterThan(x.get('CMT-20')!);
  });

  test('the critical chain is drawn hot, and the rest say their slack', () => {
    const l = layoutRoadmap(DATA, { look: 'path' });
    expect(of(l.marks, 'edge').filter((e) => e.critical).length).toBeGreaterThanOrEqual(4);
    expect(of(l.marks, 'card').find((c) => c.key === 'CMT-11')!.lines.some((x) => x.text === 'slack 4d')).toBe(true);
  });

  test('with no milestone, the chain stands apart and items no arrow touches sit in a grid under it', () => {
    const { milestone: _m, ...rest } = DATA;
    const l = layoutRoadmap(rest, { look: 'path' });
    const cards = new Map(of(l.marks, 'card').map((c) => [c.key, c]));
    const chainBottom = Math.max(...['CMT-9', 'CMT-26', 'CMT-14', 'CMT-16', 'CMT-20', 'CMT-23', 'CMT-24', 'CMT-10', 'CMT-11'].map((k) => cards.get(k)!.y + cards.get(k)!.h));
    expect(cards.get('CMT-22')!.y).toBeGreaterThan(chainBottom);
    expect(cards.get('CMT-12')!.y).toBeGreaterThan(chainBottom);
    expect(of(l.marks, 'note').some((n) => n.label.text.startsWith('2 more wait on nothing'))).toBe(true);
  });

  test('with no links it says how to draw the path', () => {
    const { milestone: _m, ...rest } = DATA;
    const bare: RoadmapData = { ...rest, items: DATA.items.map((i) => ({ ...i, waitsOn: [] })) };
    const l = layoutRoadmap(bare, { look: 'path' });
    expect(of(l.marks, 'note')[0]!.label.text).toContain('waits-on');
  });
});
