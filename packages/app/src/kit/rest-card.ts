/**
 * A card that opens where the pointer rests: it waits a moment before it
 * opens, stays while the pointer is on the way to it or in it, and stands
 * under what it is about, or above that when there is no room below. One
 * listener for the whole page finds what is under the pointer.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** How long the pointer rests before a card opens, and how long the card waits for the pointer to reach it. */
const REST_MS = 350;
const GRACE_MS = 200;
const EDGE = 8;
const GAP = 6;
/** What already does something when pressed: what is drawn in it is only its mark. */
export const PRESSED = 'a,button,label,summary,input,textarea,[contenteditable=true],[role=button],[role=option],[role=menuitem],[role=menuitemradio],[role=tab],[draggable=true]';

export interface Rested<T> {
  readonly what: T;
  /** Where the thing was when its card opened. */
  readonly at: DOMRect;
}

export interface RestCard<T> {
  readonly over: Rested<T> | null;
  readonly card: RefObject<HTMLDivElement | null>;
  readonly open: (what: T, el: Element) => void;
  readonly close: () => void;
}

/**
 * `find` says what a place on the page is about, or nothing. `within` names
 * the cards the pointer may move into with this one still open: itself, and
 * any that opens over it. A card stands at the start of what it is about, or
 * under its `middle`.
 */
export function useRestCard<T>(find: (t: Element) => { readonly what: T; readonly el: Element } | null, within: string, stands: 'start' | 'middle' = 'start'): RestCard<T> {
  const [over, setOver] = useState<Rested<T> | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const look = useRef(find);
  look.current = find;
  const open = useCallback((what: T, el: Element): void => {
    clearTimeout(timer.current);
    setOver({ what, at: el.getBoundingClientRect() });
  }, []);
  const close = useCallback((): void => {
    clearTimeout(timer.current);
    setOver(null);
  }, []);
  useEffect(() => {
    const later = (then: () => void, ms: number): void => {
      clearTimeout(timer.current);
      timer.current = window.setTimeout(then, ms);
    };
    const enter = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return;
      const t = e.target as Element;
      if (card.current && t.closest?.(within)) return clearTimeout(timer.current);
      const found = look.current(t);
      if (found) later(() => open(found.what, found.el), REST_MS);
      else later(close, GRACE_MS);
    };
    const scrolled = (e: Event): void => {
      if (!card.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerover', enter);
    document.addEventListener('scroll', scrolled, true);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('pointerover', enter);
      document.removeEventListener('scroll', scrolled, true);
    };
  }, [within, open, close]);
  // After every draw: what the card shows comes in after it opens, and makes it taller.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !over) return;
    const r = over.at;
    const below = r.bottom + GAP;
    el.style.left = `${Math.max(EDGE, Math.min(stands === 'middle' ? r.left + (r.width - el.offsetWidth) / 2 : r.left, innerWidth - el.offsetWidth - EDGE))}px`;
    el.style.top = `${below + el.offsetHeight > innerHeight - EDGE ? Math.max(EDGE, r.top - el.offsetHeight - GAP) : below}px`;
  });
  return { over, card, open, close };
}
