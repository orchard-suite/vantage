/** A live refresh of the page shown never moves the reader; arriving at a page does. */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { renderHook } from '@testing-library/react';
import { useScroll } from './use-scroll.ts';

withDom();
afterEach(() => {
  document.body.innerHTML = '';
  history.replaceState(null, '', '/');
});

interface At {
  readonly href: string;
  readonly drawn: string | undefined;
}

/** The frame's box, with a page in it taller than the box. */
function frame(): { readonly current: HTMLElement } {
  const box = document.createElement('div');
  Object.defineProperties(box, { scrollHeight: { value: 5000 }, clientHeight: { value: 800 } });
  document.body.append(box);
  return { current: box };
}

describe('useScroll', () => {
  test('a live refresh of the page shown keeps the reader where they scrolled', () => {
    const box = frame();
    const page = '/w/harbor/work/HAR-12';
    const { rerender } = renderHook<void, At>(({ href, drawn }) => useScroll(box, href, drawn), { initialProps: { href: page, drawn: page } });
    box.current.scrollTop = 900;
    rerender({ href: page, drawn: undefined });
    rerender({ href: page, drawn: page });
    expect(box.current.scrollTop).toBe(900);
  });

  test('arriving at another page opens it at its top, and Back lands where the reader left the first', () => {
    const box = frame();
    const first = '/w/harbor/work/HAR-12';
    const next = '/w/harbor/work/HAR-13';
    const { rerender } = renderHook<void, At>(({ href, drawn }) => useScroll(box, href, drawn), { initialProps: { href: first, drawn: first } });
    // The space bar and the arrows scroll what holds focus, never the window.
    expect(document.activeElement).toBe(box.current);
    box.current.scrollTop = 700;
    rerender({ href: next, drawn: first });
    rerender({ href: next, drawn: next });
    expect(box.current.scrollTop).toBe(0);
    box.current.scrollTop = 300;
    dispatchEvent(new PopStateEvent('popstate'));
    rerender({ href: first, drawn: next });
    rerender({ href: first, drawn: first });
    expect(box.current.scrollTop).toBe(700);
  });
});
