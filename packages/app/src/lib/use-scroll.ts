/**
 * Where the window sits as the reader moves between pages. A page is placed
 * once, when the reader arrives at it: at the top, at its anchor, or, after
 * Back, where they left it. A live refresh of the page they are on is no
 * arrival, so it never moves them.
 */
import { useEffect, useRef } from 'react';

/** Places the window for `href` once its page is drawn; `drawn` is the address of the page on screen, if it has settled. */
export function useScroll(href: string, drawn: string | undefined): void {
  const at = useRef(new Map<string, number>());
  const popped = useRef(false);
  const last = useRef(href);
  /** The address the window was last placed for: the page the reader is on. */
  const placed = useRef<string | null>(null);
  useEffect(() => {
    const pop = (): void => {
      popped.current = true;
    };
    addEventListener('popstate', pop);
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    return () => removeEventListener('popstate', pop);
  }, []);
  useEffect(() => {
    if (last.current !== href) at.current.set(last.current, scrollY);
    last.current = href;
  }, [href]);
  useEffect(() => {
    if (drawn !== href || placed.current === href) return;
    placed.current = href;
    const y = popped.current ? (at.current.get(href) ?? 0) : 0;
    popped.current = false;
    const hash = location.hash.slice(1);
    const el = hash ? document.getElementById(decodeURIComponent(hash)) : null;
    if (el) el.scrollIntoView();
    else scrollTo(0, y);
  }, [drawn, href]);
}
