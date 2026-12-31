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

  test('never loads a picture from another site, written as HTML or as Markdown', () => {
    const { container } = render(<ChatMarkdown text={'<img src="https://example.com/x.png" onerror="alert(1)">\n\n![A chart](https://example.com/chart.png)'} />);
    const root = rootOf(container);
    // The one picture a link brings is its site's icon, from the hub itself.
    expect([...root.querySelectorAll('img')].every((img) => img.getAttribute('src') === '/api/sites/example.com/icon')).toBe(true);
    expect(root.querySelector('a[href="https://example.com/x.png"]')).toBeTruthy();
    expect(root.innerHTML).not.toContain('onerror');
    const picture = root.querySelector('a[href="https://example.com/chart.png"]')!;
    expect(picture.textContent).toBe('A chart');
    expect(picture.getAttribute('data-markdown-copy')).toBe('![A chart](https://example.com/chart.png)');
  });

  test('a section written as details starts shut and opens on a press, with its Markdown drawn', () => {
    const { container } = render(<ChatMarkdown text={'<details><summary><b>Discard 13 more</b> (needs your yes)</summary>\n\n- [SW-12](/w/shop/work/SW-12): done\n\n</details>\n\n<details open><summary>Move 15</summary>\n\nShown\n\n</details>'} />);
    expect(rootOf(container).textContent).not.toMatch(/<\/?(?:details|summary|b)>/);
    const fold = page().getByRole('button', { name: 'Discard 13 more (needs your yes)' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(page().queryByRole('link', { name: 'SW-12' })).toBeNull();
    expect(page().getByText('Shown')).toBeTruthy();
    fireEvent.click(fold);
    expect(page().getByRole('link', { name: 'SW-12' }).getAttribute('href')).toBe('/w/shop/work/SW-12');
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
    expect(data.get('text/html')).not.toContain('<img');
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
