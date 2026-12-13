/**
 * Picking items for the page's acts on many (VAN-3166): the page around the
 * surface keeps which keys are picked, and every look draws the same box on
 * an open item, so a bulk act works from the Schedule, Ranked, the
 * Timeline, and the lanes as it does from a list.
 */
import { h } from '../dom.ts';

/** The page's picks, which the surface reads and writes and never keeps. */
export interface Picks {
  has(key: string): boolean;
  set(key: string, on: boolean): void;
  /** Calls back when the picks change outside the surface, such as after a bulk act; answers the stop. */
  watch(changed: () => void): () => void;
}

/** The box that picks one item. A click on it picks and never opens the item under it. */
export function pickBox(key: string, picks: Picks, cls = ''): HTMLInputElement {
  const box = h('input', `wb-pick${cls ? ` ${cls}` : ''}`);
  box.type = 'checkbox';
  box.dataset['key'] = key;
  box.checked = picks.has(key);
  box.setAttribute('aria-label', `Select ${key}`);
  box.addEventListener('click', (e) => e.stopPropagation());
  box.addEventListener('keydown', (e) => e.stopPropagation());
  box.addEventListener('change', () => picks.set(key, box.checked));
  return box;
}

/** Sets every box under an element to the picks as they stand. */
export function syncPicks(el: HTMLElement, picks: Picks): void {
  for (const box of el.querySelectorAll<HTMLInputElement>('input.wb-pick')) box.checked = picks.has(box.dataset['key'] ?? '');
}
