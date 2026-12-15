// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
import { withDom } from '../../testing/dom.ts';
import { beforeAll, describe, expect, test } from 'bun:test';
import { createEvent, fireEvent, render } from '@testing-library/react';
import { page } from '../testing/page.ts';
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

});
