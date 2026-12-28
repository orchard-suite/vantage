/** The book's one promise to a reader: no chapter uses a word before one taught it, on any path. */
import { expect, test } from 'bun:test';
import { earlyWords } from './guide.ts';

const chapter = (text: string, ...teaches: string[]) => ({ text, teaches });

test('a word used before it is taught, on the one path that skips its chapter; a linked word and code are not uses', () => {
  const g = { parts: [{ name: 'All', chapters: ['a', 'b', 'c'] }], paths: [{ id: 'all', name: 'Everything' }, { id: 'short', name: 'In a hurry', parts: [{ name: 'All', chapters: ['a', 'c'] }] }] };
  const chapters = new Map([
    ['a', chapter('An [epic](view:epics) is big. Write `epic: SW-1`.', 'item')],
    ['b', chapter('An epic holds items.', 'epic')],
    ['c', chapter('Pick two epics.')],
  ]);
  expect(earlyWords(g, chapters)).toEqual([{ chapter: 'c', word: 'epic', path: 'In a hurry' }]);
});
