// upstream: t3code apps/web/src/lib/assistantCitationNavigation.test.ts@2d4fe89052d351bc99153ba25b3adf5bd1ad082e
import { describe, expect, it } from 'bun:test';
import { QUOTE_CONTEXT_LENGTH, QUOTE_MAX_COMMENT_LENGTH, QUOTE_MAX_ID_LENGTH, QUOTE_MAX_TEXT_LENGTH, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { quoteAddress, quoteFromLocation, withoutQuoteHash } from './quote-link.ts';

const quote: Quote = {
  version: 1,
  conversationId: 'conversation-one',
  messageId: 'assistant-one',
  text: 'first line\n\tsecond line (with a #hash & spaces) 🚀',
  start: 12,
  end: 59,
  prefix: 'Before:\n',
  suffix: '\nAfter.',
};

describe('quote navigation', () => {
  it('keeps the encoded quote whitespace through the address and a reload', () => {
    const href = quoteAddress(quote);
    expect(href.startsWith('/sprout/conversation-one#assistant-citation=')).toBe(true);
    expect(href.slice(href.indexOf('=') + 1)).toMatch(/^[\w-]+$/);
    expect(quoteFromLocation(href)).toEqual(quote);
    expect(quoteFromLocation(new URL(href, 'https://hub.example').href)).toEqual(quote);
  });

  it('keeps the longest Chinese, Japanese, or Korean quote through the address', () => {
    // Each such character percent-encodes to nine characters before base64url.
    const cjk = (length: number) => '引'.repeat(length);
    const longest: Quote = { ...quote, conversationId: cjk(QUOTE_MAX_ID_LENGTH), messageId: cjk(QUOTE_MAX_ID_LENGTH), text: cjk(QUOTE_MAX_TEXT_LENGTH), comment: cjk(QUOTE_MAX_COMMENT_LENGTH), end: quote.start + QUOTE_MAX_TEXT_LENGTH, prefix: cjk(QUOTE_CONTEXT_LENGTH), suffix: cjk(QUOTE_CONTEXT_LENGTH) };
    expect(quoteFromLocation(quoteAddress(longest))).toEqual(longest);
  });

  it('reads no quote from another hash or a broken one', () => {
    expect(quoteFromLocation('/sprout/conversation-one')).toBeNull();
    expect(quoteFromLocation('/sprout/conversation-one#section')).toBeNull();
    expect(quoteFromLocation('/sprout/conversation-one#assistant-citation=!!')).toBeNull();
  });

  it('drops only a quote hash from a way back', () => {
    expect(withoutQuoteHash(quoteAddress(quote))).toBe('/sprout/conversation-one');
    expect(withoutQuoteHash('/sprout/conversation-one#section')).toBe('/sprout/conversation-one#section');
  });
});
