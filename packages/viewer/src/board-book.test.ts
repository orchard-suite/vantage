import { expect, test } from 'bun:test';
import type { BoardState } from '@vantage/model/resolved';
import { BoardBook } from './board-book.ts';

const start: BoardState = { marks: [{ id: 'a', note: 'Slow', at: [0, 0] }, { id: 'b', note: 'Cache', at: [200, 0] }], arrows: [{ id: 'x', from: 'a', to: 'b' }] };

test("an act stays on the board while it is sent and through someone else's save, an old answer never brings the board back, and undo puts back what a drop took", () => {
  const book = new BoardBook('v1', start);
  book.act([{ op: 'set', id: 'a', to: { at: [50, 50] } }]);
  const sent = book.take()!;
  book.act([{ op: 'drop', ids: ['b'] }]);
  expect(book.take()).toBeUndefined();
  // Someone else's save, drawn before ours lands.
  book.learn('v2', { ...start, marks: [...start.marks, { id: 'c', note: 'Theirs', at: [0, 300] }] });
  expect(book.now.marks.map((m) => [m.id, m.at])).toEqual([['a', [50, 50]], ['c', [0, 300]]]);
  book.saved('v3', 'v2', { marks: [{ id: 'a', note: 'Slow', at: [50, 50] }, start.marks[1]!, { id: 'c', note: 'Theirs', at: [0, 300] }], arrows: start.arrows });
  expect(sent).toHaveLength(1);
  book.learn('v2', start);
  expect(book.now.marks.map((m) => m.id)).toEqual(['a', 'c']);
  expect(book.undo()).toBe(true);
  expect(book.now.marks.map((m) => m.id)).toEqual(['a', 'b', 'c']);
  // A drop already saved comes back whole, its arrow too, and a send that never arrived goes again.
  book.act([{ op: 'drop', ids: ['b'] }]);
  book.take();
  book.failed(false);
  expect(book.take()).toEqual([{ op: 'drop', ids: ['b'] }]);
  book.saved('v4', 'v3', { marks: [{ id: 'a', note: 'Slow', at: [50, 50] }], arrows: [] });
  book.undo();
  expect(book.now).toEqual({ marks: [{ id: 'a', note: 'Slow', at: [50, 50] }, start.marks[1]!], arrows: start.arrows });
  expect(book.settled).toBe(false);
});
