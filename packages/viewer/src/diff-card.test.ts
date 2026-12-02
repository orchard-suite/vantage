import { describe, expect, test } from 'bun:test';
import { diffSpan } from './diff-card.ts';
import { clock } from './deck-notes.ts';
import type { HubVersion } from './hub.ts';

const v = (id: string, author: string | null): HubVersion => ({ id, message: id, author, authorLabel: author, parent: null, scores: {}, createdAt: '2026-11-30T12:00:00Z' });

describe('the diff card', () => {
  // Newest first, as the hub lists them: v4 is the head.
  const list = [v('d', 'Bob'), v('c', 'Sam Sample'), v('b', 'Sam Sample'), v('a', 'Ada Example')];

  test('names the span oldest first, with the versions and authors between', () => {
    expect(diffSpan(list, list[0]!, list[3]!)).toEqual({ from: 1, to: 4, versions: 3, authors: 2 });
    expect(diffSpan(list, list[2]!, list[0]!)).toEqual({ from: 2, to: 4, versions: 2, authors: 2 });
    expect(diffSpan(list, list[1]!, list[2]!)).toEqual({ from: 2, to: 3, versions: 1, authors: 1 });
  });
});

describe('the presenter clock', () => {
  test('reads minutes and seconds, and hours past an hour', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(252.7)).toBe('4:12');
    expect(clock(3852)).toBe('1:04:12');
    expect(clock(-5)).toBe('0:00');
  });
});
