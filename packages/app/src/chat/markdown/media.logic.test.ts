import { describe, expect, it } from 'bun:test';
import { markdownHast } from './markdown-hast.ts';
import { audioTime, classifyMarkdownMediaSource, markdownImageCopy, mediaFileName, mediaKindFromPath, prepareVideoFirstFrame } from './media.logic.ts';

const HUB = 'https://hub.example';

describe('classifyMarkdownMediaSource', () => {
  it.each([
    ['/w/shop/tills/thumb.svg', '/w/shop/tills/thumb.svg'],
    ['/api/items/SHOP-12/files/7/view?size=large#top', '/api/items/SHOP-12/files/7/view?size=large#top'],
    ['https://hub.example/files/image%20one.png', '/files/image%20one.png'],
    ['//hub.example/files/result.png', '/files/result.png'],
  ])('maps %s to a file the hub serves', (source, url) => {
    expect(classifyMarkdownMediaSource(source, HUB)).toEqual({ kind: 'drawn', url });
  });

  it.each(['data:image/png;base64,iVBORw0KGgo=', 'data:image/svg+xml,%3Csvg%3E%3C/svg%3E', 'blob:https://hub.example/3f2a'])('draws %s, which holds its own picture', (source) => {
    expect(classifyMarkdownMediaSource(source, HUB)).toEqual({ kind: 'drawn', url: source });
  });

  it.each([
    ['https://quay.example/cat.jpg', 'https://quay.example/cat.jpg'],
    ['//quay.example/cat.jpg', 'https://quay.example/cat.jpg'],
    ['http://hub.example/files/result.png', 'http://hub.example/files/result.png'],
    ['https://hub.example.quay.example/files/result.png', 'https://hub.example.quay.example/files/result.png'],
  ])('leaves %s as a link to another site', (source, href) => {
    expect(classifyMarkdownMediaSource(source, HUB)).toEqual({ kind: 'outside', href, host: new URL(href).hostname });
  });

  it.each(['', 'image.png', 'images/result.png', 'javascript:alert(1)', 'file:///home/ada/cat.jpg', 'data:text/html,<script>alert(1)</script>', 'data:image/png', 'blob:https://quay.example/3f2a', 'mailto:ada@example.com', '#part'])(
    'blocks unsupported or unresolved source %s',
    (source) => {
      expect(classifyMarkdownMediaSource(source, HUB)).toEqual({ kind: 'blocked' });
    },
  );

  // A browser reads these as another site's address, and a Windows one would send it the reader's sign-in.
  it.each(['file://quay.example/share/cat.jpg', '\\\\quay.example\\share\\cat.jpg', '/\\quay.example/share/cat.jpg'])('never draws network path %s', (source) => {
    expect(classifyMarkdownMediaSource(source, HUB).kind).not.toBe('drawn');
  });
});

describe('mediaKindFromPath', () => {
  it.each([
    ['/files/result.PNG', 'image'],
    ['/files/clip.mp4?download=1#t=3', 'video'],
    ['https://quay.example/a%20b/intro.webm', 'video'],
    ['/files/voice%20note.m4a', 'audio'],
    ['/files/talk.opus', 'audio'],
    ['data:image/png;base64,iVBORw0KGgo=', 'image'],
    ['data:audio/mpeg;base64,AAAA', 'audio'],
  ] as const)('reads %s as %s', (source, kind) => {
    expect(mediaKindFromPath(source)).toBe(kind);
  });

  it.each(['/api/items/SHOP-12/files/7/view', '/files/notes.txt', '/files/archive.mp4.zip', ''])('does not say what %s is', (source) => {
    expect(mediaKindFromPath(source)).toBeNull();
  });

  it('names the file an address ends in', () => {
    expect(mediaFileName('/files/voice%20note.m4a?x=1')).toBe('voice note.m4a');
    expect(mediaFileName('https://quay.example/a/b/intro.webm#t=2')).toBe('intro.webm');
  });
});

describe('markdownImageCopy', () => {
  it('copies a picture as the Markdown its author wrote', () => {
    expect(markdownImageCopy('The till', '/files/till.png', undefined)).toBe('![The till](/files/till.png)');
    expect(markdownImageCopy('A [new] till', '/files/till.png', 'Front "counter"')).toBe('![A \\[new\\] till](/files/till.png "Front \\"counter\\"")');
    expect(markdownImageCopy('', '/files/my till (1).png', undefined)).toBe('![](</files/my till (1).png>)');
  });
});

describe('a picture standing alone', () => {
  const standalone = (source: string): boolean[] => {
    const found: boolean[] = [];
    const walk = (node: { type: string; tagName?: string; properties?: Record<string, unknown>; children?: unknown[] }) => {
      if (node.type === 'element' && node.tagName === 'img') found.push(node.properties?.['dataStandalone'] === true);
      for (const child of node.children ?? []) walk(child as Parameters<typeof walk>[0]);
    };
    walk(markdownHast(source, { breaks: false, math: false }));
    return found;
  };

  it('is marked when it is all its block holds, even inside a link or emphasis', () => {
    expect(standalone('![The till](/files/till.png)')).toEqual([true]);
    expect(standalone('[![The till](/files/till.png)](https://quay.example)')).toEqual([true]);
    expect(standalone('- **![The till](/files/till.png)**')).toEqual([true]);
  });

  it('is not marked beside words or another picture', () => {
    expect(standalone('The till: ![The till](/files/till.png)')).toEqual([false]);
    expect(standalone('![One](/files/1.png) ![Two](/files/2.png)')).toEqual([false, false]);
  });
});

describe('prepareVideoFirstFrame', () => {
  const video = (over: Partial<Parameters<typeof prepareVideoFirstFrame>[0]> = {}) => ({ autoplay: false, currentTime: 0, duration: 12, paused: true, played: { length: 0 } as TimeRanges, seeking: false, src: 'https://hub.example/files/clip.mp4', ...over });

  it('moves an unplayed video a moment in, so it shows a frame', () => {
    const clip = video();
    prepareVideoFirstFrame(clip);
    expect(clip.currentTime).toBe(0.1);
    const short = video({ duration: 0.1 });
    prepareVideoFirstFrame(short);
    expect(short.currentTime).toBe(0.05);
  });

  it('leaves a video that plays, has played, has no length, or names its own start', () => {
    for (const over of [{ autoplay: true }, { paused: false }, { seeking: true }, { played: { length: 1 } as TimeRanges }, { duration: Number.NaN }, { src: 'https://hub.example/files/clip.mp4#t=4' }]) {
      const clip = video(over);
      prepareVideoFirstFrame(clip);
      expect(clip.currentTime).toBe(0);
    }
  });
});

describe('audioTime', () => {
  it('reads seconds as minutes and seconds', () => {
    expect(audioTime(0)).toBe('0:00');
    expect(audioTime(65.9)).toBe('1:05');
    expect(audioTime(600)).toBe('10:00');
  });
});
