import { describe, expect, test } from 'bun:test';
import { blocksOf, changedPoints, citedWhere } from './points.ts';

describe('a decision read point by point', () => {
  test('what hangs under a point stays in it, and a table or code is never cut into blocks', () => {
    const md = 'Stores keep selling.\n\n### The till\n\n1. Take small payments.\n   - Cash too.\n\n   A note under it.\n2. Tell the clerk.\n\n| Link | Till |\n| --- | --- |\n| Down | Cash |\n\n```\n1. not a point\n```\n\n- A bullet.';
    expect(blocksOf(md).map((b) => (b.kind === 'point' ? `point ${b.n}` : b.kind))).toEqual(['prose', 'heading', 'point 1', 'point 2', 'prose', 'bullet']);
    const first = blocksOf(md).find((b) => b.kind === 'point')!;
    expect(first.kind === 'point' && first.md).toBe('Take small payments.\n- Cash too.\n\nA note under it.');
  });

  test('a point is marked changed on the day its words changed, never for a new number or a new mark', () => {
    const kept = [
      { day: '2026-10-01', decision: '1. Take 30 or less.\n2. Tell the clerk.' },
      { day: '2026-11-04', decision: '1. Say the link is down.\n2. Take 50 or less.\n3. **Tell** the clerk.' },
    ];
    expect([...changedPoints(kept[1]!.decision, kept, '2026-10-01')]).toEqual([[1, '2026-11-04'], [2, '2026-11-04']]);
  });

  test('a citation is named in the decision before any other part that holds it', () => {
    const at = citedWhere({ title: 'Held payments', decision: 'Keep them.\n\n1. Sign it (HBR-3001).', context: 'HBR-3001 and HBR-1001.', consequences: '', alternatives: [], design: 'HBR-4001' });
    expect([...at]).toEqual([['HBR-3001', 'Decision, point 1'], ['HBR-1001', 'Context'], ['HBR-4001', 'Design']]);
  });
});
