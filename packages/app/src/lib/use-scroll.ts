/**
 * Where the page sits as the reader moves between pages. The window never
 * scrolls: a page scrolls inside the frame's own box. A page is placed
 * once, when the reader arrives at it: at the top, at its anchor, or, after
 * Back, where they left it. A live refresh of the page they are on is no
 * arrival, so it never moves them.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { anchored } from './anchor.ts';
import { pageOf } from './api.ts';
import { here } from './router.ts';

/**
 * Lets the keyboard scroll the page. A browser sends the space bar, the
 * arrows, and Page Down to what holds focus, and with nothing focused to the
 * window, which has nowhere to go. So a page taller than its box is given
 * focus when nothing else has it. A page that fills the box leaves the keys
 * to its own panes.
 */
function takeKeys(box: HTMLElement): void {
  if (box.scrollHeight <= box.clientHeight) {
    box.removeAttribute('tabindex');
    if (document.activeElement === box) box.blur();
    return;
  }
  box.tabIndex = -1;
  if (!document.activeElement || document.activeElement === document.body) box.focus({ preventScroll: true });
}

/** Places the page in `box`, the element it scrolls in, once `href` is drawn; `drawn` is the address of the page on screen, if it has settled. */
export function useScroll(box: RefObject<HTMLElement | null>, href: string, drawn: string | undefined): void {
  const at = useRef(new Map<string, number>());
  const popped = useRef(false);
  const last = useRef(href);
  /** The address the page was last placed for: the one the reader is on. */
  const placed = useRef<string | null>(null);
  useEffect(() => {
    // Back to another part of the same page is no arrival.
    const pop = (): void => {
      popped.current = pageOf(here()) !== last.current;
    };
    // A link to a part of the page shown, or Back to one, moves the hash alone.
    const part = (): void => anchored(location.hash)?.scrollIntoView();
    addEventListener('popstate', pop);
    addEventListener('hashchange', part);
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    return () => {
      removeEventListener('popstate', pop);
      removeEventListener('hashchange', part);
    };
  }, []);
  useEffect(() => {
    if (last.current !== href) at.current.set(last.current, box.current?.scrollTop ?? 0);
    last.current = href;
  }, [box, href]);
  useEffect(() => {
    if (drawn !== href || placed.current === href) return;
    placed.current = href;
    const y = popped.current ? (at.current.get(href) ?? 0) : 0;
    popped.current = false;
    const page = box.current;
    if (!page) return;
    const el = anchored(location.hash);
    if (el) el.scrollIntoView();
    else page.scrollTop = y;
    takeKeys(page);
  }, [box, drawn, href]);
}
