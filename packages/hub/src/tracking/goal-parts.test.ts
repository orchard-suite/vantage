/** A goal's two parts (VAN-3105): held at the target, rolled up each on its own by share, the owner's own work one more child, and replayed over time. */
import { describe, expect, test } from 'bun:test';
import { held, partsHistory, partsOf, rollupParts, totalOf, type TreeNode } from './goal-parts.ts';

describe('two parts', () => {
  test('the total is attributed plus attested, held at the target', () => {
    expect(totalOf(held(0.65, 0.15))).toBeCloseTo(0.8, 9);
    expect(held(0.9, 0.3)).toEqual({ attributed: 0.9, attested: expect.closeTo(0.1, 9) });
    expect(totalOf(held(0.9, 0.3))).toBe(1);
    expect(totalOf(held(undefined, 0.2))).toBe(0.2);
    expect(totalOf(held(undefined, 0))).toBeUndefined();
  });

  test('a leaf is its own work plus what its owner attests; new work moves it past the attested total', () => {
    expect(totalOf(partsOf({ attributed: 0.65, points: 15, owned: true }, []))).toBeCloseTo(0.8, 9);
    expect(totalOf(partsOf({ attributed: 0.75, points: 15, owned: true }, []))).toBeCloseTo(0.9, 9);
  });

  test('a parent rolls up each part on its own, at each link share', () => {
    const r = rollupParts([
      { weight: 60, attributed: 0.5, attested: 0.2 },
      { weight: 40, attributed: 1, attested: 0 },
    ])!;
    expect(r.attributed).toBeCloseTo(0.7, 9);
    expect(r.attested).toBeCloseTo(0.12, 9);
  });

  test("the owner's own work counts as one more child, the same as each with no shares set, at its own share once one is", () => {
    const kids = [{ attributed: 1, attested: 0 }, { attributed: 0.5, attested: 0 }];
    expect(partsOf({ attributed: 0, points: 0, owned: true }, kids).attributed).toBeCloseTo(0.5, 9);
    expect(partsOf({ attributed: 0.9, points: 0, owned: true }, kids).attributed).toBeCloseTo(0.8, 9);
    // Shares set: the owner at 20, the children at 40 each.
    const shared = [{ weight: 40, attributed: 1, attested: 0 }, { weight: 40, attributed: 0.5, attested: 0 }];
    expect(partsOf({ attributed: 0.5, points: 0, weight: 20, owned: true }, shared).attributed).toBeCloseTo(0.7, 9);
    // Children with shares and an owner with none: the owner's work counts for nothing until it has one.
    expect(partsOf({ attributed: 1, points: 0, owned: true }, shared).attributed).toBeCloseTo(0.75, 9);
  });

  test('a measure on a parent never stops its rollup, and its owner attests on top of the whole', () => {
    const p = partsOf({ attributed: 1, points: 10, owned: true }, [{ attributed: 0, attested: 0.3 }]);
    expect(p.attributed).toBeCloseTo(0.5, 9);
    expect(p.attested).toBeCloseTo(0.25, 9);
    expect(totalOf(p)).toBeCloseTo(0.75, 9);
  });

  test('a parent nobody owns and nothing measures directly is its children alone', () => {
    expect(partsOf({ points: 0, owned: false }, [{ attributed: 1, attested: 0 }]).attributed).toBe(1);
    expect(partsOf({ points: 0, owned: true }, [{ attributed: 1, attested: 0 }]).attributed).toBe(0.5);
  });
});

describe('history', () => {
  test("each measure and attestation in the tree replays into the root's two parts", () => {
    const nodes = new Map<string, TreeNode>([
      ['d', { id: 'd', baseline: 0, owned: false, children: [{ id: 't1', weight: 50 }, { id: 't2', weight: 50 }] }],
      ['t1', { id: 't1', baseline: 0, target: 10, owned: true, children: [] }],
      ['t2', { id: 't2', baseline: 0, target: 4, owned: true, children: [] }],
    ]);
    const h = partsHistory('d', nodes, [
      { id: 't1', at: '2027-01-01T00:00:00.000Z', type: 'measured', value: 5 },
      { id: 't2', at: '2027-02-01T00:00:00.000Z', type: 'measured', value: 4 },
      { id: 't1', at: '2027-03-01T00:00:00.000Z', type: 'attested', value: 20 },
      { id: 'd', at: '2027-03-01T00:00:00.000Z', type: 'attested', value: 5 },
    ], 6);
    expect(h.map((p) => [p.at.slice(0, 10), Math.round((p.attributed ?? 0) * 100), Math.round(p.attested * 100)])).toEqual([
      ['2027-01-01', 25, 0],
      ['2027-02-01', 75, 0],
      ['2027-03-01', 75, 15],
    ]);
  });
});
