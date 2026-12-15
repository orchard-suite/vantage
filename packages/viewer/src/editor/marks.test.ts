import { expect, test } from 'bun:test';
import { conflictCount, conflictMarks } from './marks.ts';

test('conflict markers left in the text are errors at their lines, counted per place', () => {
  const text = 'a\n<<<<<<< yours\nmine\n=======\ntheirs\n>>>>>>> saved\nb\n';
  expect(conflictMarks(text).map((m) => [m.line, m.severity])).toEqual([[2, 'error'], [4, 'error'], [6, 'error']]);
  expect(conflictCount(text)).toBe(1);
  expect(conflictMarks('a: ======= not a marker\n')).toEqual([]);
});

