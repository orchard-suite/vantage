/**
 * The hover card a key chip opens (VAN-5017): a key with a card title shows,
 * after a short rest or on focus, its mark, its title, and a line under it,
 * beside the chip. Mounted once in the frame; it reads the chip it is over.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** How long the pointer rests on a chip before its card opens. */
const REST_MS = 350;

interface Shown {
  readonly at: DOMRect;
  readonly key: string;
  readonly title: string;
  readonly mark?: string;
  readonly line?: string;
}

const chipOf = (t: EventTarget | null): HTMLAnchorElement | null => ((t as Element | null)?.closest?.('a.key[data-card-title]') as HTMLAnchorElement | null) ?? null;

export function HoverCards() {
  const [shown, setShown] = useState<Shown | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const hide = (): void => {
      clearTimeout(timer);
      setShown(null);
    };
    const show = (a: HTMLAnchorElement): void => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const mark = a.getAttribute('data-card-mark');
        const line = a.getAttribute('data-card-line');
        setShown({ at: a.getBoundingClientRect(), key: a.textContent ?? '', title: a.getAttribute('data-card-title') ?? '', ...(mark ? { mark } : {}), ...(line ? { line } : {}) });
      }, REST_MS);
    };
    const over = (e: MouseEvent): void => {
      const a = chipOf(e.target);
      if (a) show(a);
    };
    const out = (e: MouseEvent): void => {
      if (chipOf(e.target)) hide();
    };
    const focus = (e: FocusEvent): void => {
      const a = chipOf(e.target);
      if (a) show(a);
      else hide();
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mouseout', out);
    document.addEventListener('focusin', focus);
    document.addEventListener('scroll', hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mouseout', out);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);
  // Beside the chip, kept inside the window: under it, or above it when there is no room below.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !shown) return;
    const r = shown.at;
    const x = Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8));
    let y = r.bottom + 6;
    if (y + el.offsetHeight > innerHeight - 8) y = r.top - el.offsetHeight - 6;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  }, [shown]);
  if (!shown) return null;
  return createPortal(
    <div className="hcard" role="tooltip" ref={card}>
      <div className="hc-h">
        {shown.mark ? <span className={shown.mark} /> : null}
        <span className="key">{shown.key}</span>
      </div>
      <b>{shown.title}</b>
      {shown.line ? <p>{shown.line}</p> : null}
    </div>,
    document.body,
  );
}
