// upstream: t3code apps/web/src/components/composerInlineTokenPaste.test.ts@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
import { withDom } from '../../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { readPastedComposerClipboard } from './paste.ts';

withDom();

const clipboard = (data: Record<string, string>) => readPastedComposerClipboard({ getData: (type) => data[type] ?? '' });

describe('readPastedComposerClipboard', () => {
  test('imports CRLF and CR clipboard text with LF line breaks', () => {
    expect(clipboard({ 'text/plain': 'x\r\n\r\ny\rz' }).text).toBe('x\n\ny\nz');
  });

  test("keeps the title a chat's link was copied with, and takes no title from a link to somewhere else", () => {
    const url = `${location.origin}/sprout/cnv_0123456789abcdefghijkl`;
    expect(clipboard({ 'text/plain': url, 'text/html': `<meta charset="utf-8"><a href="${url}">The winter price list</a>` }).text).toBe(`[The winter price list](${url})`);
    expect(clipboard({ 'text/plain': url }).text).toBe(url);
    expect(clipboard({ 'text/plain': url, 'text/html': '<a href="https://shop.example.com">The winter price list</a>' }).text).not.toContain('winter');
  });

  test('drops a leading byte order mark, so a fence on the first line still opens a code block', () => {
    expect(clipboard({ 'text/plain': '﻿```\ncode\n```' }).text).toBe('```\ncode\n```');
  });
});
