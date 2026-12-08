// upstream: t3code apps/web/src/lib/assistantCitationNavigation.test.ts@81067ae2c3be73c6986eb40c315527df1d700d67
import { describe, expect, it } from 'bun:test';
import type { Quote } from '../../../../hub/src/sprout/quotes.ts';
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
