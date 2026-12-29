/** The book's one promise to a reader: the basics of no page use a word before one taught it, on any path. */
import { expect, test } from 'bun:test';
import { earlyWords } from './guide.ts';

const page = (text: string, ...teaches: string[]) => ({ text, teaches });

test('a word used before it is taught, on the one path that skips its page; a linked word, code, and the detail are not uses', () => {
  const g = { parts: [{ name: 'All', pages: ['a', 'b', 'c'] }], paths: [{ id: 'all', name: 'Everything' }, { id: 'short', name: 'In a hurry', parts: [{ name: 'All', pages: ['a', 'c'] }] }] };
  const pages = new Map([
    ['a', page('An [epic](view:epics) is big. Write `epic: SW-1`.')],
    ['b', page('An epic holds items.', 'epic', 'item')],
    ['c', page('Pick two epics.\n\n---\n\nAn item is in one.')],
  ]);
  expect(earlyWords(g, pages)).toEqual([{ page: 'c', word: 'epic', path: 'In a hurry' }]);
});
