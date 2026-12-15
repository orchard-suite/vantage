/**
 * A dashboard's board packed tight (VAN-5058): each cell spans as many
 * thin rows as its widget is tall, so a short widget leaves no hole under
 * it and none is stretched past its content, while the person's order
 * holds. The rows' height and the gap come from the board's own styles
 * (`--db-unit`, `--db-gap`); until every cell is measured the board lays
 * out as a plain grid.
 */
import { useLayoutEffect, type RefObject } from 'react';

const px = (el: Element, name: string): number => Number.parseFloat(getComputedStyle(el).getPropertyValue(name)) || 0;

/** Packs the cells of `grid` (`.db-cell`, each holding one `.db-in`), again whenever one changes height or `key` changes. */
export function usePacking(grid: RefObject<HTMLElement | null>, key: string): void {
  useLayoutEffect(() => {
    const g = grid.current;
    if (!g || typeof ResizeObserver === 'undefined') return;
    const unit = px(g, '--db-unit');
    const gap = px(g, '--db-gap');
    if (!unit) return;
    const fit = (): void => {
      for (const cell of g.querySelectorAll<HTMLElement>(':scope > .db-cell')) {
        const inner = cell.querySelector<HTMLElement>(':scope > .db-in');
        if (inner) cell.style.gridRowEnd = `span ${Math.max(1, Math.ceil((inner.getBoundingClientRect().height + gap) / unit))}`;
      }
      g.classList.add('packed');
    };
    const seen = new ResizeObserver(fit);
    for (const inner of g.querySelectorAll(':scope > .db-cell > .db-in')) seen.observe(inner);
    fit();
    return () => {
      seen.disconnect();
      g.classList.remove('packed');
    };
  }, [grid, key]);
}

/** How many columns the board has now, for a resize that snaps to them. */
export function columnsOf(grid: HTMLElement): { readonly n: number; readonly width: number; readonly gap: number } {
  const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean);
  const gap = px(grid, '--db-gap');
  const n = Math.max(1, cols.length);
  return { n, width: (grid.getBoundingClientRect().width - gap * (n - 1)) / n, gap };
}
