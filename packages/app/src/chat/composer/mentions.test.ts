// upstream: t3code apps/web/src/composer-editor-mentions.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, test } from 'bun:test';
import { selectionTouchesMentionBoundary, splitPromptIntoComposerSegments, restoreTrailingTokenSpace } from './mentions.ts';

// T3's cases for file links, citations, skills, and models are not ported: Sprout reads none of them.
describe('splitPromptIntoComposerSegments', () => {
  test('splits mention tokens followed by whitespace into mention segments', () => {
    expect(splitPromptIntoComposerSegments('Inspect @SW-12 please')).toEqual([
      { type: 'text', text: 'Inspect ' },
      { type: 'mention', address: 'SW-12', source: '@SW-12' },
      { type: 'text', text: ' please' },
    ]);
  });

  test('splits quoted mention tokens containing whitespace', () => {
    expect(splitPromptIntoComposerSegments('Inspect @"shop/Price map" please')).toEqual([
      { type: 'text', text: 'Inspect ' },
      { type: 'mention', address: 'shop/Price map', source: '@"shop/Price map"' },
      { type: 'text', text: ' please' },
    ]);
  });

  test('leaves a mention still being typed, and trailing punctuation, as text', () => {
    expect(splitPromptIntoComposerSegments('Read @SW-12')).toEqual([{ type: 'text', text: 'Read @SW-12' }]);
    expect(splitPromptIntoComposerSegments('Read @SW-12, then')).toEqual([
      { type: 'text', text: 'Read ' },
      { type: 'mention', address: 'SW-12', source: '@SW-12' },
      { type: 'text', text: ', then' },
    ]);
  });

  test('never reads an address inside a word, as in an email', () => {
    expect(splitPromptIntoComposerSegments('Write to ada@example.com today')).toEqual([{ type: 'text', text: 'Write to ada@example.com today' }]);
  });
});

describe('selectionTouchesMentionBoundary', () => {
  test('returns true when selection includes the whitespace after a mention', () => {
    expect(selectionTouchesMentionBoundary('hi @SW-12 there', 'hi @SW-12'.length, 'hi @SW-12 there'.length)).toBe(true);
  });

  test('returns false when selection starts after the mention boundary whitespace', () => {
    expect(selectionTouchesMentionBoundary('hi @SW-12 there', 'hi @SW-12 '.length, 'hi @SW-12 there'.length)).toBe(false);
  });
});

describe('restoreTrailingTokenSpace', () => {
  test("gives a sent prompt's trailing mention back the space that makes it a chip", () => {
    expect(restoreTrailingTokenSpace('look at @SHOP-12')).toBe('look at @SHOP-12 ');
    expect(restoreTrailingTokenSpace('look at @SHOP-12.')).toBe('look at @SHOP-12. ');
    expect(restoreTrailingTokenSpace('look at @SHOP-12 ')).toBe('look at @SHOP-12 ');
    expect(restoreTrailingTokenSpace('no mention here')).toBe('no mention here');
    expect(restoreTrailingTokenSpace('@SHOP-12 then words')).toBe('@SHOP-12 then words');
  });
});
