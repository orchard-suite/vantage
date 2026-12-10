/** A live refresh of the page shown never moves the reader; arriving at a page does. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import { useScroll } from './use-scroll.ts';

withDom();
afterEach(() => {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
  scrollTo(0, 0);
});

interface At {
  readonly href: string;
  readonly drawn: string | undefined;
}

/** A page tall enough to scroll. */
function tall(): void {
  const main = document.createElement('main');
  main.style.height = '5000px';
  document.body.append(main);
}

describe('useScroll', () => {
  test('a live refresh of the page shown keeps the reader where they scrolled', () => {
    tall();
    const page = '/w/harbor/work/HAR-12';
    const { rerender } = renderHook<void, At>(({ href, drawn }) => useScroll(href, drawn), { initialProps: { href: page, drawn: page } });
    scrollTo(0, 900);
    rerender({ href: page, drawn: undefined });
    rerender({ href: page, drawn: page });
    expect(scrollY).toBe(900);
  });

  test('arriving at another page opens it at its top, and Back lands where the reader left the first', () => {
    tall();
    const first = '/w/harbor/work/HAR-12';
    const next = '/w/harbor/work/HAR-13';
    const { rerender } = renderHook<void, At>(({ href, drawn }) => useScroll(href, drawn), { initialProps: { href: first, drawn: first } });
    scrollTo(0, 700);
    rerender({ href: next, drawn: first });
    rerender({ href: next, drawn: next });
    expect(scrollY).toBe(0);
    scrollTo(0, 300);
    dispatchEvent(new PopStateEvent('popstate'));
    rerender({ href: first, drawn: next });
    rerender({ href: first, drawn: first });
    expect(scrollY).toBe(700);
  });
});
