/** A quote of a passage on a page of the hub (VANW-357): its link, and what Sprout and a transcript read. */
import { describe, expect, it } from 'bun:test';
import { collectQuotes, expandQuotesForModel, formatQuoteHref, isPageQuote, parseQuoteHref, renderQuotesAsText, serializeQuote, type AnswerQuote, type PageQuote } from './quotes.ts';

const PASSAGE: PageQuote = { version: 1, page: '/w/harbor/work/HAR-12?tab=notes', title: 'Fix the dock lights', address: 'HAR-12', text: 'berth four', start: 14, end: 24, prefix: 'The lights on ', suffix: ' turn on at dusk.', comment: 'Is this still true in winter?' };
const ANSWER: AnswerQuote = { version: 1, conversationId: 'c-1', messageId: 't1:0', text: 'the cache warms', start: 0, end: 15, prefix: '', suffix: '' };

describe('a quote of a page', () => {
  it('round-trips its page, title, address, words, and note through its link', () => {
    const href = formatQuoteHref(PASSAGE);
    expect(href.startsWith('sprout-quote://page/')).toBe(true);
    expect(parseQuoteHref(href)).toEqual(PASSAGE);
    expect(isPageQuote(parseQuoteHref(href)!)).toBe(true);
    expect(isPageQuote(parseQuoteHref(formatQuoteHref(ANSWER))!)).toBe(false);
  });

  it('names only a page of the hub, never another site', () => {
    expect(parseQuoteHref(formatQuoteHref({ ...PASSAGE, page: 'https://elsewhere.example.com/x' }))).toBeNull();
    expect(parseQuoteHref(formatQuoteHref({ ...PASSAGE, page: '//elsewhere.example.com/x' }))).toBeNull();
    expect(parseQuoteHref(`${formatQuoteHref(PASSAGE)}&extra=1`)).toBeNull();
  });

  it('reaches Sprout as data beside the words: its address, its page, the quote, and the note', () => {
    const prompt = `Look at ${serializeQuote(PASSAGE)} and ${serializeQuote(ANSWER)}`;
    expect(collectQuotes(prompt)).toHaveLength(2);
    const read = expandQuotesForModel(prompt);
    expect(read.startsWith('Look at [page-quote-1] and [assistant-quote-2]')).toBe(true);
    expect(read).toContain('earlier assistant responses and pages in the hub');
    expect(read).toContain('"address": "HAR-12"');
    expect(read).toContain('"page": "/w/harbor/work/HAR-12?tab=notes"');
    expect(read).toContain('"comment": "Is this still true in winter?"');
  });

  it('reads in a transcript as a block quote under its page', () => {
    expect(renderQuotesAsText(serializeQuote(PASSAGE))).toContain('> Quote from Fix the dock lights:\n> berth four');
  });
});
