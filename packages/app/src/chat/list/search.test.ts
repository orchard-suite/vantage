import { describe, expect, it } from 'bun:test';
import { findSearchTokenRanges, foldText, searchList, splitSearchText } from './search.ts';

const at = (id: string, title: string, updatedAt = '2026-03-09T10:00:00.000Z') => ({ id, title, updatedAt });

describe('finding conversations in the list', () => {
  it('folds case and accents, one character for each', () => {
    expect(foldText('Café HARBOR')).toBe('cafe harbor');
    expect(foldText('Café').length).toBe('Café'.length);
  });

  it('lists titles that hold every word, the best match first, then the ones found by their words', () => {
    const list = [at('a', 'The shop till'), at('b', 'Till at the shop', '2026-03-09T11:00:00.000Z'), at('c', 'Harbor lanterns'), at('d', 'Dock')];
    const found = searchList(list, 'till shop', ['d', 'a', 'gone']);
    expect(found.titleMatches.map((c) => c.id)).toEqual(['b', 'a']);
    expect(found.contentMatches.map((c) => c.id)).toEqual(['d']);
    expect(searchList(list, '   ').titleMatches).toEqual([]);
    expect(searchList(list, 'lantern shop').titleMatches).toEqual([]);
  });

  it('marks each word where it matches, merged where marks touch', () => {
    const text = 'The Café by the harbor';
    const ranges = findSearchTokenRanges(text, 'cafe HAR');
    expect(ranges.map((r) => text.slice(r.start, r.end))).toEqual(['Café', 'har']);
    expect(findSearchTokenRanges('harbor', 'har bor').map((r) => [r.start, r.end])).toEqual([[0, 6]]);
    expect(splitSearchText(text, ranges).filter((p) => p.highlighted).map((p) => p.text)).toEqual(['Café', 'har']);
    expect(splitSearchText('', [])).toEqual([{ text: '', highlighted: false, start: 0 }]);
  });
});
