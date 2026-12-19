/**
 * A page as the words its reader sees on a screen, top to bottom, for a
 * reader with no browser: the daily cold reader (VAN-0014 point 10,
 * VAN-5067). It runs inside the browser that drew the page with the app's
 * own styles, so only what that screen shows is read: a part the styles
 * hide at this width, a fold that is shut, and a name kept for a screen
 * reader are not on it, nor what a part that scrolls holds out of its view;
 * what is hidden from a screen reader but drawn is. The words are read top to bottom as drawn; words
 * that sit on one row of the screen are one line, and a line marks where
 * the first screen ends. A bar fixed along the screen's foot, such as a
 * phone's bar of places, is read as the first screen's last line.
 *
 * A button reads as `[its label]`, a box as `(box: its hint)`, a picker as
 * `[its label: what it holds]`, and a picture as nothing. A fold that is
 * shut shows its heading and `(folded shut)`.
 *
 * The function is handed to the browser whole, so it names nothing outside
 * itself.
 */
export const FIRST_SCREEN_ENDS = '--- the first screen ends here ---';

export function screenText({ rootSelector, firstScreenEnds }: { readonly rootSelector: string; readonly firstScreenEnds: string }): string {
  const root = document.querySelector(rootSelector);
  if (!root) return '';
  interface Piece {
    readonly text: string;
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
  }
  let pieces: Piece[] = [];
  const shown = (el: Element): boolean => {
    const s = getComputedStyle(el);
    // A box that only groups its children draws none of its own: its children are drawn where they sit.
    if (s.display === 'contents') return true;
    // What the styles hide, and what a shut fold holds, the browser does not draw.
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    // A name kept for a screen reader is drawn a pixel square, clipped away.
    return !(r.width <= 1 && r.height <= 1 && s.position === 'absolute');
  };
  // The box a part is drawn in: a part that scrolls or clips its overflow shows only what falls inside it.
  interface Clip {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
  }
  const ALL: Clip = { top: -Infinity, bottom: Infinity, left: -Infinity, right: Infinity };
  let clip = ALL;
  const put = (text: string, r: DOMRect | undefined): void => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (!t || !r || (r.width <= 0 && r.height <= 0)) return;
    if (r.bottom <= clip.top || r.top >= clip.bottom || r.right <= clip.left || r.left >= clip.right) return;
    pieces.push({ text: t, top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left });
  };
  // A label's words as drawn: a part of it on a line of its own is a word apart.
  const labelOf = (el: Element): string => (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim() || el.getAttribute('aria-label') || el.getAttribute('title') || '';
  const walk = (el: Element): void => {
    if (!shown(el)) return;
    const tag = el.tagName.toLowerCase();
    if (tag === 'svg' || tag === 'img' || tag === 'picture' || tag === 'canvas' || tag === 'video' || tag === 'style' || tag === 'script' || tag === 'template') return;
    if (tag === 'button' || el.getAttribute('role') === 'button') {
      const label = labelOf(el);
      if (label) put(`[${label}]`, el.getBoundingClientRect());
      return;
    }
    if (tag === 'textarea' || (tag === 'input' && !['hidden', 'checkbox', 'radio', 'submit', 'button'].includes((el as HTMLInputElement).type))) {
      put(`(box: ${el.getAttribute('placeholder') || el.getAttribute('aria-label') || 'write here'})`, el.getBoundingClientRect());
      return;
    }
    if (tag === 'select') {
      const s = el as HTMLSelectElement;
      put(`[${el.getAttribute('aria-label') ?? ''}${el.getAttribute('aria-label') ? ': ' : ''}${s.selectedOptions[0]?.textContent?.trim() ?? ''}]`, el.getBoundingClientRect());
      return;
    }
    if (tag === 'details' && !(el as HTMLDetailsElement).open) {
      const summary = el.querySelector(':scope > summary');
      const label = summary ? labelOf(summary) : '';
      if (summary && label && shown(summary)) put(`${label} (folded shut)`, summary.getBoundingClientRect());
      return;
    }
    const outer = clip;
    const s = getComputedStyle(el);
    if (s.position === 'fixed') clip = ALL;
    const r = el.getBoundingClientRect();
    if (s.overflowX !== 'visible') clip = { ...clip, left: Math.max(clip.left, r.left), right: Math.min(clip.right, r.right) };
    if (s.overflowY !== 'visible') clip = { ...clip, top: Math.max(clip.top, r.top), bottom: Math.min(clip.bottom, r.bottom) };
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const range = document.createRange();
        range.selectNodeContents(node);
        // A run of words that wraps is placed on the row it starts on.
        put(node.textContent ?? '', range.getClientRects()[0]);
      } else if (node.nodeType === Node.ELEMENT_NODE) walk(node as Element);
    }
    clip = outer;
  };
  walk(root);
  const page = pieces;
  // Where the first screen ends: the window's foot, or the top of a bar fixed along it, whose words are the first screen's last line.
  let fold = innerHeight;
  let foot: Element | undefined;
  for (const el of Array.from(document.querySelectorAll('body *'))) {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    const r = el.getBoundingClientRect();
    if (r.bottom >= innerHeight - 1 && r.top > innerHeight / 2 && r.width > innerWidth / 2 && r.top < fold && !root.contains(el)) {
      fold = r.top;
      foot = el;
    }
  }
  pieces = [];
  if (foot) walk(foot);
  const footLine = pieces.sort((a, b) => a.left - b.left).map((p) => p.text).join(' ');
  pieces = page;
  fold += scrollY;
  // Top to bottom as the screen draws them, whatever order the page gives them in: words join the row they sit on, left to right.
  const lines: { pieces: Piece[]; top: number; bottom: number }[] = [];
  for (const p of [...pieces].sort((a, b) => a.top - b.top)) {
    const last = lines[lines.length - 1];
    const middle = (p.top + p.bottom) / 2;
    if (last && middle >= last.top && middle <= last.bottom) {
      last.pieces.push(p);
      last.bottom = Math.max(last.bottom, p.bottom);
    } else lines.push({ pieces: [p], top: p.top, bottom: p.bottom });
  }
  const out: string[] = [];
  let marked = false;
  for (const l of lines) {
    if (!marked && l.top >= fold) {
      if (footLine) out.push(footLine);
      out.push(firstScreenEnds);
      marked = true;
    }
    // Words side by side are spaced as read; a mark of punctuation sits on the word before it.
    out.push([...l.pieces].sort((a, b) => a.left - b.left).map((p) => p.text).join(' ').replace(/ (?=[.,:;!?)])/g, ''));
  }
  if (!marked && footLine) out.push(footLine);
  return out.join('\n');
}
