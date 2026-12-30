// upstream: t3code apps/web/src/composer-editor-mentions.test.ts@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { serializeQuote, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { selectionTouchesMentionBoundary, splitPromptIntoComposerSegments, restoreTrailingTokenSpace } from './mentions.ts';

withDom();

const quote: Quote = { version: 1, conversationId: 'c-1', messageId: 't1:0', text: 'Ship it on Friday', start: 0, end: 17, prefix: '', suffix: '.' };

// T3's cases for file links, skills, context references, and models are not ported: Sprout reads none of them.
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

  test('parses quotes alongside mentions', () => {
    const source = serializeQuote(quote);
    expect(splitPromptIntoComposerSegments(`@SW-12 ${source}\nWhy ${source}`)).toEqual([
      { type: 'mention', address: 'SW-12', source: '@SW-12' },
      { type: 'text', text: ' ' },
      { type: 'citation', quote, source },
      { type: 'text', text: '\nWhy ' },
      { type: 'citation', quote, source },
    ]);
  });

  test("draws a link to a chat of this hub as the chat, and leaves one on another hub, or to a part of a chat, as a link", () => {
    const id = 'cnv_0123456789abcdefghijkl';
    const url = `${location.origin}/sprout/${id}`;
    const titled = `[Prices \\[winter\\]](${url})`;
    expect(splitPromptIntoComposerSegments(`See ${titled} and ${url}.`)).toEqual([
      { type: 'text', text: 'See ' },
      { type: 'chat', id, title: 'Prices [winter]', source: titled },
      { type: 'text', text: ' and ' },
      { type: 'chat', id, title: '', source: url },
      { type: 'text', text: '.' },
    ]);
    for (const other of [`https://shop.example.com/sprout/${id}`, `${url}/notes`]) expect(splitPromptIntoComposerSegments(other)).toEqual([{ type: 'text', text: other }]);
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
