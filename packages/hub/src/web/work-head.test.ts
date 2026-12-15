/** The views each kind's Work tab offers (VAN-3125, VAN-3168). */
import { describe, expect, test } from 'bun:test';
import { viewsOf } from './work-head.ts';

describe("a Work tab's views", () => {
  test('a roadmap kind shows its Builders, Initiatives, and Timeline beside Focus, List, and Table, and no board', () => {
    expect(viewsOf({ definition: { root: 'roadmap-item' } })).toEqual(['focus', 'schedule', 'initiatives', 'timeline', 'list', 'table']);
  });

  test('a work kind keeps its board and has Ranked in place of a backlog; all the work has no Ranked', () => {
    const work = viewsOf({ definition: {} });
    expect(work).toEqual(['focus', 'list', 'board', 'ranked', 'table', 'tree', 'picture', 'heat']);
    expect(viewsOf(undefined)).toEqual(['focus', 'list', 'board', 'table', 'tree', 'picture', 'heat']);
  });
});
