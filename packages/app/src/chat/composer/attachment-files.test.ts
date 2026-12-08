// upstream: t3code apps/web/src/components/chat/composerAttachmentFiles.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { classifyComposerAttachmentFile, clipboardHtmlImageContent, clipboardImageNotReady, imagesToAttachBesidePastedText, normalizeComposerFileMimeType, shouldHandleComposerAttachmentPaste } from './attachment-files.ts';

withDom();

describe('composer attachment files', () => {
  test('keeps pictures the model cannot see off the picture path', () => {
    expect(classifyComposerAttachmentFile({ name: 'diagram.svg', type: 'image/svg+xml' })).toBe('unsupported-image');
    expect(classifyComposerAttachmentFile({ name: 'photo.tiff', type: 'image/tiff' })).toBe('unsupported-image');
    expect(classifyComposerAttachmentFile({ name: 'report.pdf', type: 'application/pdf' })).toBe('file');
    expect(classifyComposerAttachmentFile({ name: 'layers.psd', type: 'image/vnd.adobe.photoshop' })).toBe('unsupported-image');
    expect(classifyComposerAttachmentFile({ name: 'archive.zip', type: 'application/zip' })).toBe('unsupported');
  });

  test('keeps ordinary images and text files on their paths', () => {
    const files = [
      { name: 'photo.jpg', type: 'image/jpeg' },
      { name: 'export.dng.png', type: 'image/png' },
      { name: 'photo.webp', type: 'image/webp' },
      { name: 'photo.gif', type: 'image/gif' },
      { name: 'photo.png', type: '' },
      { name: 'notes.md', type: '' },
      { name: 'orders.csv', type: 'text/csv' },
    ];
    expect(files.map(classifyComposerAttachmentFile)).toEqual(['image', 'image', 'image', 'image', 'image', 'file', 'file']);
  });

  test('gives a file with no type the one its name says', () => {
    expect(normalizeComposerFileMimeType(new File(['x'], 'shot.PNG')).type).toBe('image/png');
    const typed = new File(['x'], 'notes.md', { type: 'text/markdown' });
    expect(normalizeComposerFileMimeType(typed)).toBe(typed);
  });

  test('attaches a pasted PDF when its filename is the only text', () => {
    const file = new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' });
    const input = { files: [file], plainText: file.name };
    expect(shouldHandleComposerAttachmentPaste(input)).toBe(true);
    expect(shouldHandleComposerAttachmentPaste({ ...input, bypassAutoAttachment: true })).toBe(false);
    expect(shouldHandleComposerAttachmentPaste({ ...input, plainText: '\r\n' })).toBe(false);
  });

  test('leaves a Word image-and-text clipboard to the text path, with or without Paste as Text', () => {
    const image = new File(['png'], 'image.png', { type: 'image/png' });
    const input = { files: [image], plainText: 'Hello from Word', bypassAutoAttachment: true };
    expect(shouldHandleComposerAttachmentPaste(input)).toBe(false);
    // A plain paste of the same Word clipboard keeps the text too.
    expect(shouldHandleComposerAttachmentPaste({ ...input, bypassAutoAttachment: false })).toBe(false);
    // Firefox's Copy Image adds the image URL as text and only an <img> as HTML; the image attaches.
    expect(shouldHandleComposerAttachmentPaste({ files: [image], plainText: 'https://example.com/image.png', htmlIsOnlyImage: true })).toBe(true);
    // Finder adds a copied file's name as text.
    expect(shouldHandleComposerAttachmentPaste({ files: [image], plainText: 'image.png' })).toBe(true);
    // A chat message has its text beside an <img> in the HTML: the image attaches too.
    const message = { files: [image], plainText: 'Look at this', htmlHasImageAndText: true };
    expect(shouldHandleComposerAttachmentPaste(message)).toBe(false);
    expect(imagesToAttachBesidePastedText(message)).toEqual([image]);
    expect(imagesToAttachBesidePastedText({ ...message, htmlHasImageAndText: false })).toEqual([]);
    expect(imagesToAttachBesidePastedText({ ...message, bypassAutoAttachment: true })).toEqual([]);
  });

  test('reads what the clipboard HTML holds beside an image', () => {
    expect(clipboardHtmlImageContent('')).toBe('none');
    expect(clipboardHtmlImageContent('<img src="https://example.com/a.png">')).toBe('only-image');
    expect(clipboardHtmlImageContent('<p>Look</p><img src="https://example.com/a.png">')).toBe('image-and-text');
    expect(clipboardHtmlImageContent('<p>Words alone</p>')).toBe('none');
  });

  test('knows a phone photo the clipboard has not fetched yet', () => {
    expect(clipboardImageNotReady({ types: ['Files'], files: [], unreadyImages: 1 })).toBe(true);
    expect(clipboardImageNotReady({ types: ['Files'], files: [new File([], 'photo.png', { type: 'image/png' })], unreadyImages: 0 })).toBe(true);
    expect(clipboardImageNotReady({ types: ['Files', 'text/plain'], files: [], unreadyImages: 1 })).toBe(false);
  });
});
