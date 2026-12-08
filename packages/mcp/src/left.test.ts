import { describe, expect, test } from 'bun:test';
import { leftReason, type LeftAnswer, type LeftPiece } from './left.ts';
import { REPLY_SHOWN } from './shown.ts';

const piece = (key: string, title: string, why = 'its holder'): LeftPiece => ({ key, title, url: `https://hub.example.com/w/shop/work/${key}`, why });
const left = (over: Partial<LeftAnswer>): LeftAnswer => ({ handout: 'Open the shop', next: [], after: [], person: [], more: 0, ...over });

describe('the reason a session goes on with its hand-out', () => {
  test('names the next pieces, titled and linked, then what comes after them, and says to keep going', () => {
    const reason = leftReason(left({ next: [piece('SW-1', 'Stock the shelves')], after: [piece('SW-2', 'Price the stock', 'the items it waits on: SW-1')] }))!;
    expect(reason).toContain('not done: Open the shop');
    expect(reason).toContain('- [SW-1 (Stock the shelves)](https://hub.example.com/w/shop/work/SW-1): its holder');
    expect(reason).toContain('Then these, which wait on the pieces above:\n- [SW-2 (Price the stock)]');
    expect(reason).toContain('Do not stop to report one piece');
    expect(reason).toContain('ask on the item (vantage_item ask)');
  });

  test('ends by saying the last reply is on screen, so the next one never repeats it', () => {
    expect(leftReason(left({ next: [piece('SW-1', 'Stock the shelves')] }))).toEndWith(REPLY_SHOWN);
  });

  test('lets the turn end when nothing left is the run’s: all done, or all waiting on a person', () => {
    expect(leftReason(left({}))).toBeUndefined();
    expect(leftReason(left({ after: [piece('SW-2', 'Price the stock')], person: [piece('SW-4', 'Pick the day', 'its person, to answer its question')] }))).toBeUndefined();
  });

  test('names at most a page of pieces, and how many more', () => {
    const many = Array.from({ length: 11 }, (_, i) => piece(`SW-${i + 1}`, `Piece ${i + 1}`));
    const reason = leftReason(left({ next: many }))!;
    expect(reason).toContain('SW-8 (Piece 8)');
    expect(reason).not.toContain('SW-9 (Piece 9)');
    expect(reason).toContain('- and 3 more');
  });
});
