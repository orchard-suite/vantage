/**
 * A restricted block of a page (VAN-2025): the lines between `::: restricted`
 * and a line of `:::` alone. A page draws it as a marked block, and an open
 * copy of the page leaves it out. A block nobody closed runs to the end of
 * the page, so a forgotten `:::` never lets its words out.
 */
import type MarkdownIt from 'markdown-it';

const OPEN = /^\s*:::\s*restricted\s*$/i;
const CLOSE = /^\s*:::\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** How the block looks, wherever a page is drawn. */
export const RESTRICTED_CSS = `.v-restricted{margin:0 0 1em;padding:12px 14px;border:1px solid var(--bad-line);border-left-width:3px;border-radius:var(--r-m);background:var(--bad-bg)}
.v-restricted>:last-child{margin-bottom:0}
.v-restricted-tag{margin:0 0 8px;color:var(--bad-ink);font:650 var(--fs-xs)/1 var(--sans);letter-spacing:.06em;text-transform:uppercase}`;

/** Teaches a Markdown reader the block. Its inside is Markdown like the rest of the page. */
export function restrictedBlocks(md: MarkdownIt): void {
  md.block.ruler.before('fence', 'restricted', (state, start, end, silent) => {
    const line = (n: number): string => state.src.slice(state.bMarks[n]!, state.eMarks[n]!);
    if (state.sCount[start]! - state.blkIndent >= 4 || !OPEN.test(line(start))) return false;
    if (silent) return true;
    let close = start + 1;
    let fence: string | undefined;
    for (; close < end; close++) {
      const text = line(close);
      const f = FENCE.exec(text)?.[1];
      if (f && (fence === undefined || fence === f)) fence = fence === undefined ? f : undefined;
      else if (fence === undefined && CLOSE.test(text)) break;
    }
    const open = state.push('restricted_open', 'section', 1);
    open.map = [start, close];
    const max = state.lineMax;
    state.lineMax = close;
    state.md.block.tokenize(state, start + 1, close);
    state.lineMax = max;
    state.push('restricted_close', 'section', -1);
    state.line = Math.min(close + 1, end);
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules['restricted_open'] = () => '<section class="v-restricted" aria-label="Restricted"><p class="v-restricted-tag">Restricted</p>';
  md.renderer.rules['restricted_close'] = () => '</section>';
}

/** Whether a page holds a restricted block. */
export function hasRestricted(markdown: string): boolean {
  return withoutRestricted(markdown) !== markdown;
}

/** A page without its restricted blocks, each with its markers: what an open copy keeps. Code that only shows the marker stays. */
export function withoutRestricted(markdown: string): string {
  const out: string[] = [];
  let fence: string | undefined;
  let inside = false;
  let innerFence: string | undefined;
  let after = false;
  for (const text of markdown.split('\n')) {
    const f = FENCE.exec(text)?.[1];
    if (inside) {
      if (f && (innerFence === undefined || innerFence === f)) innerFence = innerFence === undefined ? f : undefined;
      else if (innerFence === undefined && CLOSE.test(text)) {
        inside = false;
        after = true;
      }
      continue;
    }
    // One blank line stands where the block was, between what came before and what follows.
    if (after) {
      if (text.trim() === '') continue;
      after = false;
      if (out.length) out.push('');
    }
    if (f && (fence === undefined || fence === f)) fence = fence === undefined ? f : undefined;
    else if (fence === undefined && OPEN.test(text)) {
      inside = true;
      innerFence = undefined;
      while (out.length && out[out.length - 1]!.trim() === '') out.pop();
      continue;
    }
    out.push(text);
  }
  return after || inside ? `${out.join('\n')}${out.length ? '\n' : ''}` : out.join('\n');
}
