// upstream: t3code apps/web/src/composer-logic.test.ts@81067ae2c3be73c6986eb40c315527df1d700d67
import { describe, expect, test } from 'bun:test';
import { serializeQuote } from '../../../../hub/src/sprout/quotes.ts';
import { clampCollapsedComposerCursor, collapseExpandedComposerCursor, composerStateAtPromptEnd, detectComposerTrigger, expandCollapsedComposerCursor, extendReplacementRangeForTrailingSpace, pastedMentionQueryLength, replaceTextRange } from './composer-logic.ts';

describe('detectComposerTrigger', () => {
  test.each(['　'])('detects completion after Unicode space %j', (space) => {
    for (const [token, kind, query] of [
      ['@SW', 'mention', 'SW'],
      ['/model', 'slash-command', 'model'],
    ] as const) {
      const prefix = `日本語${space}`;
      const text = `${prefix}${token}`;
      expect(detectComposerTrigger(text, text.length)).toEqual({ kind, query, rangeStart: prefix.length, rangeEnd: text.length });
    }
  });

  test.each([
    ['Run /tmp/build.sh', 'Run /tmp/build.sh'.length],
    ['/etc/hosts', '/etc/hosts'.length],
  ])('keeps the path in %j out of the slash menu', (text, cursor) => {
    expect(detectComposerTrigger(text, cursor)).toBeNull();
  });

  test.each(['https://example.com/review', 'Use /review ', 'It costs $5', '#123'])('does not trigger for %j', (text) => expect(detectComposerTrigger(text, text.length)).toBeNull());

  // regression: #936 @file autocomplete used the wrong cursor when typing mid-text
  test('detects an @ mention in the middle of existing text', () => {
    const text = 'Please inspect @in this sentence';
    const cursorAfterAt = 'Please inspect @'.length;
    expect(detectComposerTrigger(text, cursorAfterAt)).toEqual({ kind: 'mention', query: '', rangeStart: 'Please inspect '.length, rangeEnd: cursorAfterAt });
  });
});

describe('expandCollapsedComposerCursor', () => {
  test('maps collapsed mention cursor to expanded text cursor', () => {
    const text = "what's in my @SW-12 fsfdas";
    expect(expandCollapsedComposerCursor(text, "what's in my ".length + 2)).toBe("what's in my @SW-12 ".length);
  });
});

describe('composerStateAtPromptEnd', () => {
  test('collapses mention chips so the next keystroke lands after the draft', () => {
    const prompt = 'see @SW-12 please';
    expect(composerStateAtPromptEnd(prompt).cursor).toBe('see '.length + 1 + ' please'.length);
  });
});

describe('cursor offsets', () => {
  test('roundtrips every collapsed offset across mentions and Unicode', () => {
    const prefix = '👋( ';
    const text = `${prefix}@SW-12 ,雪 @"shop/Sale prices" !`;
    const collapsedLength = `${prefix}□ ,雪 □ !`.length;
    expect(expandCollapsedComposerCursor(text, prefix.length + 1)).toBe(prefix.length + '@SW-12'.length);
    for (let cursor = 0; cursor <= collapsedLength; cursor += 1) {
      expect(collapseExpandedComposerCursor(text, expandCollapsedComposerCursor(text, cursor))).toBe(cursor);
    }
    expect(clampCollapsedComposerCursor(text, Number.POSITIVE_INFINITY)).toBe(collapsedLength);
  });

  test('roundtrips every collapsed offset across quotes, mentions, and Unicode', () => {
    const quote = serializeQuote({ version: 1, conversationId: 'c-1', messageId: 't1:0', text: 'Ship it', start: 0, end: 7, prefix: '', suffix: '' });
    const prefix = '👋(';
    const between = '),雪';
    const after = ' @SW-12 ';
    const text = `${prefix}${quote}${between}${quote}${after}!`;
    const collapsedLength = `${prefix}□${between}□ □ !`.length;
    const boundaries = [
      [prefix.length, prefix.length],
      [prefix.length + 1, prefix.length + quote.length],
      [prefix.length + 1 + between.length, prefix.length + quote.length + between.length],
      [prefix.length + 2 + between.length, prefix.length + quote.length * 2 + between.length],
      [collapsedLength, text.length],
    ] as const;
    for (const [collapsed, expanded] of boundaries) {
      expect(expandCollapsedComposerCursor(text, collapsed)).toBe(expanded);
      expect(collapseExpandedComposerCursor(text, expanded)).toBe(collapsed);
    }
    for (let cursor = 0; cursor <= collapsedLength; cursor += 1) {
      expect(collapseExpandedComposerCursor(text, expandCollapsedComposerCursor(text, cursor))).toBe(cursor);
    }
    expect(clampCollapsedComposerCursor(text, Number.POSITIVE_INFINITY)).toBe(collapsedLength);
  });

  test('literal text counts every character', () => {
    expect(collapseExpandedComposerCursor('see @SW-12 now', 8, true)).toBe(8);
    expect(expandCollapsedComposerCursor('see @SW-12 now', 8, true)).toBe(8);
  });
});

describe('replacing the trigger', () => {
  test('a replacement ending in a space swallows the space after it', () => {
    const text = 'see @S now';
    const end = extendReplacementRangeForTrailingSpace(text, 6, '@SW-12 ');
    expect(replaceTextRange(text, 4, end, '@SW-12 ')).toEqual({ text: 'see @SW-12 now', cursor: 11 });
  });

  test('a paste after an open mention stays plain up to its first space', () => {
    expect(pastedMentionQueryLength('see @', 'SW-12 and more')).toBe(5);
    expect(pastedMentionQueryLength('see ', 'SW-12 and more')).toBe(0);
  });
});
