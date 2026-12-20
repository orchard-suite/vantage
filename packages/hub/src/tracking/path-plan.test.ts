import { describe, expect, test } from 'bun:test';
import { pathOf, type PathItem, type PathLine } from './path-plan.ts';

const T = (likely: number) => ({ likely, late: likely * 2, from: 'agent' as const });
const item = (id: string, o: Partial<PathItem> = {}): PathItem => ({ id, key: id, title: id, workspace: 'shop', state: 'planned', open: true, started: false, size: 'S', time: T(10), asked: false, gate: false, waits: [], leaves: [], visible: true, ...o });
const line = (id: string, leaves: string[], o: Partial<PathLine> = {}): PathLine => ({ id, top: { key: id, title: id, workspace: 'shop' }, running: false, leaves, ...o });
const map = (...xs: PathItem[]) => new Map(xs.map((x) => [x.id, x]));

describe('the path to an item', () => {
  test('a line not running needs its hand-out, and the items ahead run one at a time before it', () => {
    const p = pathOf({ builders: 1, target: 'c', items: map(item('a'), item('b'), item('c'), item('d')), lines: [line('L', ['a', 'b', 'c', 'd'])] });
    expect(p.person).toEqual([{ kind: 'handout', line: expect.objectContaining({ id: 'L' }) }]);
    expect(p.lanes[0]!.steps.map((s) => [s.id, s.why])).toEqual([['a', 'ahead'], ['b', 'ahead'], ['c', 'target']]);
    expect([p.likely, p.late, p.work]).toEqual([30, 60, 30]);
    expect(p.chain).toEqual(['a', 'b', 'c']);
    // The hand-out is a person step already; the fast path adds only what it would pass.
    expect(p.fast).toEqual([{ id: 'c', line: expect.objectContaining({ id: 'L' }), ahead: 2 }]);
  });

  test('an item ahead that the lineup passes over now does not stand before it, and a started item after it does', () => {
    const items = map(item('a', { asked: true }), item('b'), item('c', { started: true, gate: true }), item('x'));
    const p = pathOf({ builders: 1, target: 'b', items, lines: [line('L', ['a', 'b', 'c'], { running: true }), line('M', ['x'])] });
    expect(p.lanes[0]!.steps.map((s) => s.id)).toEqual(['c', 'b']);
    expect(p.lanes[0]!.skipped).toEqual([{ id: 'a', why: 'waits on the answer to its question' }]);
    // The started item at a gate holds the one builder until a person passes it.
    expect(p.person).toEqual([{ kind: 'gate', id: 'c' }]);
  });

  test('work only ahead of it in a line delays it and blocks nothing: its gate or question is no person step', () => {
    // The target waits on y in another program's line; x runs ahead of y there, started and at a gate, but the line has room.
    const items = map(item('b', { waits: [{ kind: 'item', id: 'y' }] }), item('x', { started: true, gate: true }), item('w', { asked: true, started: true }), item('y'));
    const p = pathOf({ builders: 3, target: 'b', items, lines: [line('M', ['x', 'w', 'y'], { running: true })] });
    expect(p.person).toEqual([]);
    expect(p.lanes.flatMap((l) => l.steps.filter((s) => s.need).map((s) => s.id)).sort()).toEqual(['b', 'y']);
  });

  test('a wait is followed into another line, with what stands before it there, and the lanes run side by side', () => {
    const items = map(item('a'), item('b', { waits: [{ kind: 'item', id: 'y' }, { kind: 'record', name: 'SHOP-2001' }, { kind: 'outside', name: 'OPS-12' }] }), item('x', { time: T(50) }), item('y'));
    const p = pathOf({ builders: 1, target: 'b', items, lines: [line('L', ['a', 'b'], { running: true }), line('M', ['x', 'y'], { running: true })] });
    expect(p.lanes.map((l) => l.steps.map((s) => s.id))).toEqual([['a', 'b'], ['x', 'y']]);
    // b waits on y, which ends after x: 50 + 10, then b's own 10.
    expect(p.likely).toBe(70);
    expect(p.chain).toEqual(['x', 'y', 'b']);
    expect(p.person).toEqual([{ kind: 'record', name: 'SHOP-2001', for: 'b' }]);
    expect(p.outside).toEqual([{ name: 'OPS-12', for: 'b' }]);
    // The lineup passes over a part that still waits, so the free part behind it runs first; neither is passed over.
    const top = pathOf({ builders: 1, target: 'top', items: new Map([...items, ['top', item('top', { leaves: ['b', 'a'] })]]), lines: [line('L', ['b', 'a'], { running: true }), line('M', ['x', 'y'], { running: true })] });
    expect(top.lanes[0]!.steps.map((s) => [s.id, s.why])).toEqual([['a', 'part'], ['b', 'part']]);
    expect(top.lanes[0]!.skipped).toEqual([]);
    expect(top.likely).toBe(70);
  });

  test('an item with parts is done with its last part, and a done item has no path', () => {
    const items = map(item('top', { leaves: ['p1', 'p2'] }), item('p1'), item('p2'));
    expect(pathOf({ builders: 1, target: 'top', items, lines: [line('top', ['p1', 'p2'])] }).likely).toBe(20);
    // Every part is the target's own work, never only ahead of another part, so no part is offered to go first.
    const top = pathOf({ builders: 1, target: 'top', items: map(item('top', { leaves: ['p2', 'p1'] }), item('p1'), item('p2')), lines: [line('top', ['p1', 'p2'])] });
    expect(top.lanes[0]!.steps.map((s) => [s.id, s.why])).toEqual([['p1', 'part'], ['p2', 'part']]);
    expect(top.fast).toEqual([]);
    // A part another part waits on is still the target's own work: it never stands before the target's start.
    const tied = pathOf({ builders: 1, target: 'top', items: map(item('top', { leaves: ['p2', 'p1'] }), item('p1'), item('p2', { waits: [{ kind: 'item', id: 'p1' }] })), lines: [] });
    expect(tied.lanes.flatMap((l) => l.steps.map((s) => [s.id, s.why])).sort()).toEqual([['p1', 'part'], ['p2', 'part']]);
    expect(pathOf({ builders: 1, target: 'p1', items: map(item('p1', { open: false })), lines: [] }).done).toBe(true);
  });

  test('two items waiting on each other end the walk', () => {
    const items = map(item('a', { waits: [{ kind: 'item', id: 'b' }] }), item('b', { waits: [{ kind: 'item', id: 'a' }] }));
    const p = pathOf({ builders: 1, target: 'a', items, lines: [] });
    expect(p.lanes.flatMap((l) => l.steps.map((s) => s.id)).sort()).toEqual(['a', 'b']);
  });
});
