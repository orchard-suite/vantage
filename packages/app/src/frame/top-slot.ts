/**
 * The place in the top bar where a page draws its own headline, in place
 * of the breadcrumb: for a page whose first thing needs the room under the
 * bar (VAN-5067). The page gets it only while the bar is wide enough for
 * the headline beside the bar's own controls, which a panel docked beside
 * the page changes as much as the window does.
 */
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

let slot: HTMLElement | null = null;
const seen = new Set<() => void>();

export function setTopSlot(el: HTMLElement | null): void {
  slot = el;
  for (const tell of seen) tell();
}

const watch = (tell: () => void): (() => void) => {
  seen.add(tell);
  return () => seen.delete(tell);
};

/** The bar's place for a headline, while the bar is at least this many pixels wide. */
export function useTopSlot(least: number): HTMLElement | null {
  const el = useSyncExternalStore(watch, () => slot, () => null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const bar = el?.parentElement;
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const look = (): void => setFits(bar.clientWidth >= least);
    look();
    const o = new ResizeObserver(look);
    o.observe(bar);
    return () => o.disconnect();
  }, [el, least]);
  return fits ? el : null;
}
