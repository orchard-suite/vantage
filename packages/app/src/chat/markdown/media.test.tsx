import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { ChatMarkdown } from './chat-markdown.tsx';

withDom();

/** A stand-in that says at once that what it watches is in view, as a real one does for a row on screen. */
class InViewObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  disconnect(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

const real = globalThis.IntersectionObserver;
const watchWith = (observer: typeof InViewObserver): void => void (globalThis.IntersectionObserver = observer as unknown as typeof IntersectionObserver);
beforeEach(() => watchWith(InViewObserver));
afterEach(() => void (globalThis.IntersectionObserver = real));

describe('a picture in an answer', () => {

  test('on another site is never loaded: it is a link there', () => {
    const { container } = render(<ChatMarkdown text="![A cat](https://quay.example/cat.jpg)" />);
    // The link's own mark is the only picture, and it is the hub's.
    expect([...container.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual(['/api/sites/quay.example/icon']);
    const link = page().getByRole('link', { name: 'A cat' });
    expect(link.getAttribute('href')).toBe('https://quay.example/cat.jpg');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('data-markdown-copy')).toBe('![A cat](https://quay.example/cat.jpg)');
  });

  test('on another site inside a link is that link, not a link in a link', () => {
    const { container } = render(<ChatMarkdown text="[![A cat](https://quay.example/cat.jpg)](https://quay.example/cats)" />);
    expect(container.querySelectorAll('a').length).toBe(1);
    expect(page().getByRole('link', { name: 'A cat' }).getAttribute('href')).toBe('https://quay.example/cats');
  });

  test('at an address the page cannot load says so, and loads nothing', () => {
    for (const address of ['javascript:alert(1)', 'data:text/html,hello', 'till.png', 'file:///home/ada/till.png']) {
      const { container, unmount } = render(<ChatMarkdown text={`Look: ![The till](${address})`} />);
      expect(container.querySelector('img, video, audio')).toBeNull();
      expect(container.textContent).toContain('Image unavailable · The till');
      unmount();
    }
  });
});

