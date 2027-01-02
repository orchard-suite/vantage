import { expect, test } from 'bun:test';
import { inTrouble, standSays, together, type Trend } from './trend.ts';

const days = Array.from({ length: 14 }, (_, i) => `Mar ${i + 1}`);

test('a mended tool is still called broken, a broken one is called fine, or a tool nobody used lately is called either', () => {
  const says = (t: Trend): [boolean, string] => [inTrouble(t), standSays(t, days)];
  expect([
    says([]),
    says([[2, 9, 0], [13, 3, 0]]),
    // It failed a lot, then a whole day went well.
    says([[9, 40, 12], [11, 38, 5], [12, 20, 0]]),
    // Today alone is not yet a day that went well.
    says([[12, 10, 4], [13, 6, 0]]),
    says([[8, 30, 0], [11, 10, 2], [13, 20, 1]]),
    says([[12, 2, 2], [13, 3, 3]]),
    // One failure in a hundred is not trouble.
    says([[12, 100, 1]]),
    says([[4, 5, 5]]),
    says([[4, 5, 2]]),
  ]).toEqual([
    [false, 'Not used in chats'],
    [false, 'Works'],
    [false, 'Worked since Mar 13'],
    [true, 'Comes and goes'],
    [true, 'Comes and goes'],
    [true, 'Fails each time'],
    [false, 'Fails now and then'],
    [false, 'Failed each time, last used Mar 5'],
    [false, 'Failed at times, last used Mar 5'],
  ]);
  expect(together([[[3, 2, 1]], [[1, 1, 0], [3, 4, 0]]])).toEqual([[1, 1, 0], [3, 6, 1]]);
});
