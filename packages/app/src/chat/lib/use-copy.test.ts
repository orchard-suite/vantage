import { withDom } from '../../testing/dom.ts';
import '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { writePngToClipboard, writeTextToClipboard } from './use-copy.ts';

withDom();

/** What the page handed to the clipboard: each item's forms, as they were given. */
interface Written {
  readonly items: Record<string, Blob | Promise<Blob>>[];
  readonly text: string[];
}

class ClipboardItemStandIn {
  constructor(readonly data: Record<string, Blob | Promise<Blob>>) {}
}

let before: { clipboard: PropertyDescriptor | undefined; item: unknown };

function clipboard(refuse: (forms: string[]) => boolean = () => false): Written {
  const written: Written = { items: [], text: [] };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      write: async (items: ClipboardItemStandIn[]) => {
        if (refuse(Object.keys(items[0]!.data))) throw new Error('refused');
        written.items.push(items[0]!.data);
      },
      writeText: async (text: string) => void written.text.push(text),
    },
  });
  return written;
}

beforeEach(() => {
  before = { clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard'), item: (globalThis as { ClipboardItem?: unknown }).ClipboardItem };
  (globalThis as { ClipboardItem?: unknown }).ClipboardItem = ClipboardItemStandIn;
});
afterEach(() => {
  if (before.clipboard) Object.defineProperty(navigator, 'clipboard', before.clipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
  (globalThis as { ClipboardItem?: unknown }).ClipboardItem = before.item;
});

describe('writeTextToClipboard', () => {
  test('puts the HTML a caller built beside the text', async () => {
    const written = clipboard();
    const rich = '<p><strong>Message</strong></p>';

    expect(await writeTextToClipboard('Message', { 'text/html': rich, 'text/plain': 'not this one' })).toBe(true);

    expect(Object.keys(written.items[0]!)).toEqual(['text/plain', 'text/html']);
    expect(await (written.items[0]!['text/plain'] as Blob).text()).toBe('Message');
    expect(await (written.items[0]!['text/html'] as Blob).text()).toBe(rich);
    expect(written.text).toEqual([]);
  });

  test('keeps the HTML when the browser refuses a form of its neighbour, and the text when it refuses both', async () => {
    const picky = clipboard((forms) => forms.includes('web application/x-shop'));
    expect(await writeTextToClipboard('Message', { 'text/html': '<p>Message</p>', 'web application/x-shop': '{}' })).toBe(true);
    expect(Object.keys(picky.items[0]!)).toEqual(['text/plain', 'text/html']);

    const plain = clipboard(() => true);
    expect(await writeTextToClipboard('Message', { 'text/html': '<p>Message</p>' })).toBe(true);
    expect(plain.text).toEqual(['Message']);
  });

  test('fails a copy that must carry HTML when the browser takes only text', async () => {
    const written = clipboard(() => true);
    expect(writeTextToClipboard('Message', { 'text/html': '<p>Message</p>' }, { requireHtml: true })).rejects.toThrow('HTML');
    expect(written.text).toEqual([]);
  });

  test('copies nothing when there is nothing to copy', async () => {
    const written = clipboard();
    expect(await writeTextToClipboard('')).toBe(false);
    expect(written).toEqual({ items: [], text: [] });
  });
});

describe('writePngToClipboard', () => {
  test('starts the write before the image is ready, so the click still counts', async () => {
    const written = clipboard();
    let finish: (png: Blob) => void = () => {};
    const png = new Promise<Blob>((resolve) => {
      finish = resolve;
    });

    const copied = writePngToClipboard(() => png);
    await Promise.resolve();
    expect(written.items).toHaveLength(1);
    expect(written.items[0]!['image/png']).toBe(png);
    finish(new Blob([], { type: 'image/png' }));
    expect(await copied).toBe(true);
  });

  test('says so when the browser has no clipboard for pictures', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } });
    expect(writePngToClipboard(async () => new Blob())).rejects.toThrow('does not let a page copy');
  });
});
