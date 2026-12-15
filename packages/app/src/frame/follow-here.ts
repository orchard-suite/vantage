/**
 * The Spaces panel follows the reader (VANW-2041): after every move, and
 * when the panel comes back into sight, it scrolls so the open space's row
 * and the lit line under it show. A place already in sight never moves.
 */
import { useEffect, useRef, type RefObject } from 'react';

/** Room kept between the place and the panel's edge. */
const EDGE = 12;

/** Scrolls `box` the least it takes to show the span from `top` to `bottom`, or the span's foot when it is taller than the box. */
function reveal(box: HTMLElement, top: Element, bottom: Element): void {
  const b = box.getBoundingClientRect();
  const t = top.getBoundingClientRect().top;
  const f = bottom.getBoundingClientRect().bottom;
  const room = b.height - 2 * EDGE;
  const from = f - t > room ? f - room : t;
  if (from < b.top + EDGE) box.scrollTop -= b.top + EDGE - from;
  else if (f > b.bottom - EDGE) box.scrollTop += f - (b.bottom - EDGE);
}

/** Brings the open space and its lit line into sight in `box`. */
function follow(box: HTMLElement): void {
  if (!box.clientHeight) return;
  const row = box.querySelector('.side-row[data-open]');
  const lit = [...box.querySelectorAll('.nv[aria-current=page]')].find((n) => !n.closest('[hidden]'));
  const top = row ?? lit;
  if (top) reveal(box, top, lit ?? top);
}

/** Keeps `box` on the reader's place: `at` changes with every move. */
export function useFollowHere(box: RefObject<HTMLElement | null>, at: string): void {
  useEffect(() => {
    if (box.current) follow(box.current);
  }, [box, at]);
  // A hidden panel has no height; when it opens again it follows what moved meanwhile.
  const shown = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      const now = el.clientHeight > 0;
      if (now && !shown.current) follow(el);
      shown.current = now;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [box]);
}
