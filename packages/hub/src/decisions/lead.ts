/** A record's lead: the first sentence of its decision as plain text, what a list row and the record's opening show before the full body. */

const LEAD_MAX = 240;

/** Markdown down to the words a person reads: no emphasis marks, code ticks, link targets, headings, or list markers. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s?)/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Paragraphs that are not prose: a table, code, a heading, or a bold line that stands alone. */
const NOT_PROSE = /^(\||```|#{1,6}\s|\*\*[^*]+\*\*$)/;

/** A decision split for its page: its first sentence as the lead, and the rest of the decision without it, so the page says it once. */
export interface SplitDecision {
  readonly lead: string;
  readonly rest: string;
}

/** A paragraph that is a list rather than prose. */
const LIST = /^([-*+]|\d+[.)])\s/;

/** A sentence that only says where the record stands, which its status says already. */
const STANDING = /^(proposed|draft)\b\s*[;:,.]/i;

/** How many prose paragraphs a lead is looked for in before the decision makes none. */
const LOOK = 4;

/**
 * The decision's first sentence that says something on its own, and the
 * decision without it. A sentence that ends in a colon only introduces
 * what follows, one that only says where the record stands tells nothing
 * of it, and one too long to quote is no lead; the next prose paragraph is
 * tried, up to a few. With none, the rest is the whole decision.
 */
export function splitDecision(decision: string): SplitDecision {
  const paras = decision.split(/\n\s*\n/);
  let tried = 0;
  for (let at = 0; at < paras.length && tried < LOOK; at++) {
    const raw = paras[at]!.trim();
    if (!raw || NOT_PROSE.test(raw) || LIST.test(raw)) continue;
    tried++;
    const text = plainText(raw);
    const end = text.search(/[.!?:](\s|$)/);
    const first = end >= 0 ? text.slice(0, end + 1) : text;
    if (first.endsWith(':') || first.length > LEAD_MAX || STANDING.test(first)) continue;
    // Where the sentence ends in the paragraph's own Markdown, with any marks that close it.
    let cut = raw.length;
    for (let i = 1; i <= raw.length; i++) {
      if (plainText(raw.slice(0, i)) === first) {
        cut = i;
        while (cut < raw.length && /[*_`]/.test(raw[cut]!)) cut++;
        break;
      }
    }
    const left = raw.slice(cut).trim();
    return { lead: first, rest: [...paras.slice(0, at), ...(left ? [left] : []), ...paras.slice(at + 1)].join('\n\n').trim() };
  }
  return { lead: '', rest: decision };
}

/** The decision's lead alone: what a list row shows before the full body. */
export const leadOf = (decision: string): string => splitDecision(decision).lead;
