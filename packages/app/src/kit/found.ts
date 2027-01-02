/**
 * The words a search found, lit where they stand in the page (the CSS
 * custom highlight API), so lighting them never touches what the reader
 * selects, comments on, or copies. A browser without it shows the words
 * plain.
 */
import { useEffect, type RefObject } from 'react';

const NAME = 'rd-found';

/** Every place in `root` one of the patterns matches. */
function rangesIn(root: HTMLElement, marks: readonly string[]): Range[] {
  const find = new RegExp(marks.join('|'), 'giu');
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found: Range[] = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.parentElement?.closest('[data-plain]')) continue;
    for (const m of (n.nodeValue ?? '').matchAll(find)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      found.push(r);
    }
  }
  return found;
}

/** Lights the words in `at` while it is drawn; a part under `data-plain` stays as it is. `on` changes when what is drawn does. */
export function useFound(at: RefObject<HTMLElement | null>, marks: readonly string[], on: unknown): void {
  useEffect(() => {
    if (!at.current || !marks.length || typeof Highlight === 'undefined' || typeof CSS === 'undefined' || !CSS.highlights) return;
    CSS.highlights.set(NAME, new Highlight(...rangesIn(at.current, marks)));
    return () => void CSS.highlights.delete(NAME);
  }, [at, marks, on]);
}
