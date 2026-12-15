import { describe, expect, it } from 'bun:test';
import { classifyMarkdownMediaSource, markdownImageCopy } from './media.logic.ts';

const HUB = 'https://hub.example';

describe('classifyMarkdownMediaSource', () => {

  it.each(['data:image/png;base64,iVBORw0KGgo=', 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E', 'blob:https://hub.example/3f2a'])('draws %s, which holds its own picture', (source) => {
    expect(classifyMarkdownMediaSource(source, HUB)).toEqual({ kind: 'drawn', url: source });
  });

  // A browser reads these as another site's address, and a Windows one would send it the reader's sign-in.
  it.each(['file://quay.example/share/cat.jpg', '\\\\quay.example\\share\\cat.jpg', '/\\quay.example/share/cat.jpg'])('never draws network path %s', (source) => {
    expect(classifyMarkdownMediaSource(source, HUB).kind).not.toBe('drawn');
  });
});

describe('markdownImageCopy', () => {
  it('copies a picture as the Markdown its author wrote', () => {
    expect(markdownImageCopy('The till', '/files/till.png', undefined)).toBe('![The till](/files/till.png)');
    expect(markdownImageCopy('A [new] till', '/files/till.png', 'Front "counter"')).toBe('![A \\[new\\] till](/files/till.png "Front \\"counter\\"")');
    expect(markdownImageCopy('', '/files/my till (1).png', undefined)).toBe('![](</files/my till (1).png>)');
  });
});

