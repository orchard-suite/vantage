/**
 * The hover card a key chip opens (VAN-5017): a key with a card title shows,
 * after a short rest or on focus, its mark, its title, and a line under it,
 * beside the chip. A small square that stands for work and has no words of
 * its own shows its title and its line the same way. A link that leaves the hub (VANW-7790) shows its site and
 * that it opens a new tab. Mounted once; it reads the link it is over.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fileLinkId } from '../../../hub/src/files/link.ts';
import { siteIconPath } from '../../../hub/src/sites/paths.ts';
import { keepLinksMarked, siteName } from './link-marks.ts';

/** How long the pointer rests on a chip before its card opens. */
const REST_MS = 350;

interface Away {
  readonly at: DOMRect;
  readonly host: string;
}

interface Chip {
  readonly at: DOMRect;
  readonly key: string;
  readonly title: string;
  readonly mark?: string;
  readonly line?: string;
}

type Shown = Away | Chip;

const chipOf = (t: EventTarget | null): HTMLAnchorElement | null => ((t as Element | null)?.closest?.('a[data-card-title],a[data-away]') as HTMLAnchorElement | null) ?? null;

const NONE: readonly string[] = [];

/** `files` are the stores whose links open a card of their own (frame/file-link-cards.tsx). */
export function HoverCards({ files = NONE }: { readonly files?: readonly string[] | undefined }) {
  // Mounted wherever the hub's words are read, so the links in them are marked from here.
  useLayoutEffect(() => keepLinksMarked(document.body, location.origin), []);
  const [shown, setShown] = useState<Shown | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const chipAt = (t: EventTarget | null): HTMLAnchorElement | null => {
      const a = chipOf(t);
      return a && files.length && fileLinkId(a.href, files) ? null : a;
    };
    const hide = (): void => {
      clearTimeout(timer);
      setShown(null);
    };
    const show = (a: HTMLAnchorElement): void => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const host = a.getAttribute('data-away');
        // A link that wraps is read by the line it starts on.
        if (host) return setShown({ at: a.getClientRects()[0] ?? a.getBoundingClientRect(), host });
        const mark = a.getAttribute('data-card-mark');
        const line = a.getAttribute('data-card-line');
        setShown({ at: a.getBoundingClientRect(), key: a.textContent ?? '', title: a.getAttribute('data-card-title') ?? '', ...(mark ? { mark } : {}), ...(line ? { line } : {}) });
      }, REST_MS);
    };
    const over = (e: MouseEvent): void => {
      const a = chipAt(e.target);
      if (a) show(a);
    };
    const out = (e: MouseEvent): void => {
      if (chipAt(e.target)) hide();
    };
    const focus = (e: FocusEvent): void => {
      const a = chipAt(e.target);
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
  }, [files]);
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
  if ('host' in shown)
    return createPortal(
      <div className="hcard hc-away" role="tooltip" ref={card}>
        <img className="lm-i" src={siteIconPath(shown.host)} alt="" />
        <b>{siteName(shown.host)}</b>
        <span>Opens in a new tab</span>
      </div>,
      document.body,
    );
  return createPortal(
    <div className="hcard" role="tooltip" ref={card}>
      {shown.key ? (
        <div className="hc-h">
          {shown.mark ? <span className={shown.mark} /> : null}
          <span className="key">{shown.key}</span>
        </div>
      ) : null}
      <b>{shown.title}</b>
      {shown.line ? <p>{shown.line}</p> : null}
    </div>,
    document.body,
  );
}
