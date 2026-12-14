// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
import { withDom } from '../../testing/dom.ts';
import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { createEvent, fireEvent, render } from '@testing-library/react';
import MarkdownIt from 'markdown-it';
import { page, renderLoading, settle } from '../testing/page.ts';
import { ChatMarkdown } from './chat-markdown.tsx';
import { getSyntaxHighlighterPromise } from './syntax-highlighting.ts';

withDom();

const rootOf = (container: HTMLElement): HTMLElement => container.querySelector<HTMLElement>('.chat-markdown')!;

/** The first load of the highlighter is slow, so no test's own wait pays for it. */
beforeAll(async () => void (await Promise.all([getSyntaxHighlighterPromise('ts'), getSyntaxHighlighterPromise('markdown')])), 30_000);

const copied: string[] = [];
beforeAll(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (written: string) => void copied.push(written) } });
});

describe('an answer as formatted text', () => {
  test('draws headings, lists, emphasis, and inline code', () => {
    const { container } = render(<ChatMarkdown text={'# Plan\n\nDo **this** with `make`.\n\n- one\n- two\n\n10. ten\n11. eleven'} />);
    const root = rootOf(container);
    expect(root.querySelector('h1')?.textContent).toBe('Plan');
    expect(root.querySelector('p strong')?.textContent).toBe('this');
    expect(root.querySelector('p code')?.textContent).toBe('make');
    expect([...root.querySelectorAll('ul > li')].map((item) => item.textContent)).toEqual(['one', 'two']);
    // A list whose numbers are two digits wide makes room for them.
    expect(root.querySelector('ol')?.getAttribute('style')).toMatch(/--list-gutter:\s*4ch/);
    expect(root.hasAttribute('data-streaming')).toBe(false);
  });

  test('shows HTML written in an answer as its text, and never loads a picture from another site', () => {
    const { container } = render(<ChatMarkdown text={'<img src="https://example.com/x.png" onerror="alert(1)">\n\n![A chart](https://example.com/chart.png)'} />);
    const root = rootOf(container);
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('<img src="https://example.com/x.png" onerror="alert(1)">');
    const picture = root.querySelector('a[href="https://example.com/chart.png"]')!;
    expect(picture.textContent).toBe('A chart');
    expect(picture.getAttribute('data-markdown-copy')).toBe('![A chart](https://example.com/chart.png)');
  });

  test('a web link opens outside, a hub page moves in place, and a script is only words', () => {
    const { container } = render(<ChatMarkdown text={'[docs](https://example.com/docs) and [the item](/w/shop/work/SW-12) and [bad](javascript:alert(1)) and [beside](notes.md)'} />);
    const outside = container.querySelector('a[href="https://example.com/docs"]')!;
    expect(outside.textContent).toBe('docs');
    expect(outside.getAttribute('target')).toBe('_blank');
    expect(outside.getAttribute('rel')).toBe('noopener noreferrer');
    const inside = page().getByRole('link', { name: 'the item' });
    expect(inside.getAttribute('href')).toBe('/w/shop/work/SW-12');
    expect(inside.hasAttribute('target')).toBe(false);
    expect(page().queryByRole('link', { name: /bad/ })).toBeNull();
    expect(page().queryByRole('link', { name: 'beside' })).toBeNull();
    expect(page().getByText('beside')).toBeTruthy();
  });

  test('a link to a part of the answer scrolls to it and leaves the address alone', () => {
    const { container } = render(<ChatMarkdown text={'[jump](#setup)\n\n## Setup\n\nwords'} />);
    const heading = container.querySelector('h2')!;
    let scrolled = 0;
    heading.scrollIntoView = () => void scrolled++;
    const before = location.href;
    const click = createEvent.click(page().getByRole('link', { name: 'jump' }));
    fireEvent(page().getByRole('link', { name: 'jump' }), click);
    expect(click.defaultPrevented).toBe(true);
    expect(scrolled).toBe(1);
    expect(location.href).toBe(before);
  });

  test('an alert is a note with its kind named', () => {
    const { container } = render(<ChatMarkdown text={'> [!WARNING]\n> Back up first.\n\n> a plain quote'} />);
    const note = page().getByRole('note');
    expect(note.getAttribute('data-markdown-alert')).toBe('warning');
    expect(note.querySelector('[data-markdown-alert-label]')?.textContent).toBe('Warning');
    expect(note.textContent).toContain('Back up first.');
    expect(container.querySelector('blockquote')?.textContent?.trim()).toBe('a plain quote');
  });

  test('a code block sits in its frame with its language, and a table scrolls on its own', async () => {
    const { container } = await renderLoading(<ChatMarkdown text={'```ts title="a.ts"\nconst a = 1;\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |'} />);
    const frame = container.querySelector('.chat-markdown-codeblock')!;
    expect(frame.getAttribute('data-language')).toBe('ts');
    expect(frame.querySelector('.chat-markdown-codeblock-header')?.textContent).toBe('a.ts');
    await settle();
    expect(frame.querySelector('.chat-markdown-shiki pre.shiki')?.textContent).toBe('const a = 1;\n');
    expect(container.querySelector('.chat-markdown-table-container table td')?.textContent).toBe('1');
  });

  test('while it initiatives, a finished block is not drawn again and the answer says it is streaming', () => {
    const first = 'First paragraph.\n\n';
    const { container, rerender } = render(<ChatMarkdown text={`${first}Second par`} isStreaming streamingId="m1" />);
    const root = rootOf(container);
    expect(root.getAttribute('data-streaming')).toBe('');
    const paragraphs = () => [...root.querySelectorAll('p')];
    expect(paragraphs().map((p) => p.textContent)).toEqual(['First paragraph.', 'Second par']);
    const kept = paragraphs()[0];

    rerender(<ChatMarkdown text={`${first}Second paragraph, **done**.`} isStreaming streamingId="m1" />);
    expect(paragraphs().map((p) => p.textContent)).toEqual(['First paragraph.', 'Second paragraph, done.']);
    expect(paragraphs()[0]).toBe(kept!);

    rerender(<ChatMarkdown text={`${first}Second paragraph, **done**.`} streamingId="m1" />);
    expect(root.hasAttribute('data-streaming')).toBe(false);
    expect(paragraphs().map((p) => p.textContent)).toEqual(['First paragraph.', 'Second paragraph, done.']);
  });

  test('a reply shown streaming before does not fade in again when it is drawn anew', () => {
    const first = render(<ChatMarkdown text="Some words" isStreaming streamingId="m2" />);
    expect(rootOf(first.container).getAttribute('data-streaming')).toBe('');
    first.unmount();
    const again = render(<ChatMarkdown text="Some words" isStreaming streamingId="m2" />);
    expect(rootOf(again.container).hasAttribute('data-streaming')).toBe(false);
    // New words do fade in.
    again.rerender(<ChatMarkdown text="Some words and more" isStreaming streamingId="m2" />);
    expect(rootOf(again.container).getAttribute('data-streaming')).toBe('');
  });

  test('a copy of a selection puts its Markdown on the clipboard', () => {
    const { container } = render(<ChatMarkdown text={'Read **the** [guide](https://example.com/guide).\n\n- one\n- two'} />);
    const root = rootOf(container);
    const range = document.createRange();
    range.selectNodeContents(root);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    const data = new Map<string, string>();
    const copy = createEvent.copy(root, { clipboardData: { setData: (type: string, value: string) => void data.set(type, value), getData: () => '' } });
    fireEvent(root, copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(data.get('text/plain')).toBe('Read **the** [guide](https://example.com/guide).\n\n- one\n- two');
    expect(data.get('text/html')).toContain('<a href="https://example.com/guide"');
    expect(data.get('text/html')).not.toContain('<svg');
  });

  test('breaks a line where the text does, when asked', () => {
    const { container } = render(<ChatMarkdown text={'one\ntwo'} lineBreaks />);
    expect(rootOf(container).querySelector('p br')).toBeTruthy();
  });

  test('a link an editor would open, and a scheme nobody knows, are only words', () => {
    const { container } = render(<ChatMarkdown text="[prompt](editor://vendor.deeplink/prompt?text=hi) [user](editor://ada@file/Users/ada/file.md) [unknown](foo://file/Users/ada/file.md)" />);
    expect(container.innerHTML).not.toContain('://');
    expect([...container.querySelectorAll('a')].map((link) => link.getAttribute('href')).filter(Boolean)).toEqual([]);
  });

  test('still rejects unsafe schemes', () => {
    for (const lineBreaks of [true, false]) {
      const { container, unmount } = render(<ChatMarkdown text="[unsafe](javascript:alert(1)) and [unknown](d:alert(1))" lineBreaks={lineBreaks} />);
      expect(container.innerHTML).not.toContain('javascript:');
      expect(container.innerHTML).not.toContain('d:alert');
      unmount();
    }
  });

  test('reuses the parse of an answer drawn again', () => {
    const parse = spyOn(MarkdownIt.prototype, 'parse');
    const parses = () => parse.mock.calls.filter(([source]) => source === 'Cached text').length;
    const first = render(<ChatMarkdown text="Cached text" isStreaming />);
    first.rerender(<ChatMarkdown text="Cached text" />);
    first.unmount();
    render(<ChatMarkdown text="Cached text" />);
    expect(page().getByText('Cached text')).toBeTruthy();
    expect(parses()).toBe(1);
    parse.mockRestore();
  });

  test('switches a markdown fence between source and rendered Markdown', async () => {
    const source = '# Release notes\n\nThis is **ready**.';
    const text = ['```markdown', source, '```'].join('\n');
    const message = (isStreaming: boolean) => <ChatMarkdown text={text} isStreaming={isStreaming} previewMarkdownFences />;
    const heading = () => page().queryByRole('heading', { name: 'Release notes' });
    const showPreview = () => page().queryByRole('button', { name: 'Show rendered markdown' });

    const { container, rerender } = await renderLoading(message(true));
    // A fence still being written shows only its source.
    expect(showPreview()).toBeNull();

    rerender(message(false));
    await settle();
    expect(heading()).toBeNull();
    fireEvent.click(showPreview()!);
    expect(heading()).toBeTruthy();
    expect(container.querySelector('strong')?.textContent).toBe('ready');

    copied.length = 0;
    fireEvent.click(page().getByRole('button', { name: 'Copy code' }));
    await settle();
    expect(copied).toEqual([source]);

    fireEvent.click(page().getByRole('button', { name: 'Show markdown source' }));
    expect(heading()).toBeNull();
    expect(showPreview()).toBeTruthy();
  });

  test('a fence of Markdown has no preview button unless the answer asks for one', async () => {
    await renderLoading(<ChatMarkdown text={'```md\n# Notes\n```'} />);
    expect(page().queryByRole('button', { name: 'Show rendered markdown' })).toBeNull();
    expect(page().getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });
});
