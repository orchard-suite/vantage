// upstream: t3code apps/web/src/components/composerInlineTokenPaste.test.ts@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * T3's copied thread links that paste back as chips have no form here: a
 * Sprout chip names a hub thing by its address, which pastes as itself.
 */
import { describe, expect, test } from 'bun:test';
import { readPastedComposerClipboard } from './paste.ts';

const clipboard = (data: Record<string, string>) => readPastedComposerClipboard({ getData: (type) => data[type] ?? '' });

describe('readPastedComposerClipboard', () => {
  test('imports CRLF and CR clipboard text with LF line breaks', () => {
    expect(clipboard({ 'text/plain': 'x\r\n\r\ny\rz' }).text).toBe('x\n\ny\nz');
  });

  test('drops a leading byte order mark, so a fence on the first line still opens a code block', () => {
    expect(clipboard({ 'text/plain': '﻿```\ncode\n```' }).text).toBe('```\ncode\n```');
  });
});
