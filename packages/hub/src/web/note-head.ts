/**
 * A note's headline (VAN-5017): what its row says before anyone opens it.
 * A line that stands alone in bold, or a heading, is the title its writer
 * gave it. A question is headed by the sentence that asks. Anything else is
 * headed by its first sentence, past a first line that only introduces. It
 * is one line of words with no link in it, since the row is the button that
 * opens the note, and the opened note holds every word the headline left out.
 */
import { escapeHtml } from './html.ts';
import { plain } from './guide-blocks.ts';

export interface Headline {
  /** One line of HTML: words and code alone. */
  readonly head: string;
  /** What the opened note says under it; empty when the headline says it all. */
  readonly rest: string;
}

/** The most a headline holds, in characters: two lines of the row. */
const HEAD_MAX = 150;
/** The most an answer holds in the row, which is there to be read: four lines of it. */
export const ANSWER_MAX = 280;
/** A first line this short that ends in a colon introduces what follows it; one over a picture says what the picture is. */
const INTRO = /^<p>[^<]{0,60}:<\/p>\s*(?=<(p|ul)>(?!<a class="v-shown"|<img ))/;
/** Where a sentence ends: its mark, then a space and what starts another, or a picture. */
const END = /[.!?](?=(?:<\/[a-z]+>)*\s+(?:(?:<[a-z][^>]*>)*["“]?[A-Z0-9]|<a class="v-shown"|<img ))/g;

/** The words a row has room for, cut between two of them; inside one alone when it is a long one, such as a link. */
const cutWords = (words: string, max: number): string => {
  const cut = words.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return (at < max / 2 ? cut : cut.slice(0, at)).replace(/[,;:]$/, '');
};

/** The words of a piece of HTML, with no tag. */
export const wordsIn = (html: string): string => plain(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

/** What a row cannot hold, so the opened note must. */
const HELD = /<(a|img) /;
/** A picture or a page the words draw in place (doc-attached.ts). */
const DRAWN = /<a class="v-shown"[^>]*>.*?<\/a>|<img [^>]*>/gs;

/** What a drawn picture or page shows, in its words. */
const saysOf = (drawn: string): string => drawn.replace(/<img [^>]*?alt="([^"]*)"[^>]*>/g, '$1');

/** A line without what it draws at either end. One drawn between words, or alone, says what it shows. */
const spoken = (head: string): string => {
  const words = head.replace(DRAWN, (d, at: number) => (wordsIn(head.slice(0, at)) && wordsIn(head.slice(at + d.length)) ? saysOf(d) : ' '));
  return wordsIn(words) ? words : saysOf(head);
};

/** Every tag it opens it also closes. */
const whole = (html: string): boolean => {
  let open = 0;
  for (const m of html.matchAll(/<(\/?)([a-z0-9]+)[^>]*>/g)) if (m[2] !== 'br' && m[2] !== 'img') open += m[1] ? -1 : 1;
  return open === 0;
};

interface Cut {
  readonly head: string;
  readonly rest: string;
  /** The rest is the whole note, the headline's words among them. */
  readonly all?: true;
}

/** The first sentence of a paragraph, and what follows it. */
function sentence(p: string, after: string): Cut {
  for (const e of p.matchAll(END)) {
    const end = e.index + 1 + /^(?:<\/[a-z]+>)*/.exec(p.slice(e.index + 1))![0].length;
    if (whole(p.slice(0, end))) return { head: p.slice(0, end), rest: `<p>${p.slice(end).trim()}</p>${after}` };
  }
  return { head: p, rest: after };
}

function cutOf(html: string, asks: boolean): Cut {
  const titled = /^<p>\s*<strong>(.*?)<\/strong>\s*<\/p>\s*(.*)$/s.exec(html) ?? /^<h[1-6][^>]*>(.*?)<\/h[1-6]>\s*(.*)$/s.exec(html);
  if (titled) return { head: titled[1]!, rest: titled[2]! };
  const intro = INTRO.exec(html);
  const from = intro ? html.slice(intro[0].length) : html;
  const list = intro?.[1] === 'ul' ? /^<ul>\s*<li>(.*?)<\/li>(.*)$/s.exec(from) : null;
  if (list) {
    const one = sentence(list[1]!, '');
    return { head: one.head, rest: `${one.rest}${/<li>/.test(list[2]!) ? `<ul>${list[2]!}` : list[2]!.replace(/^\s*<\/ul>/, '')}` };
  }
  const para = /^<p>(.*?)<\/p>\s*(.*)$/s.exec(from);
  // A note that opens with a list, a table, or code has no first sentence: its first words head it, and it is read whole.
  if (!para) return { head: escapeHtml(wordsIn(/<(li|td|th|code)[^>]*>(.*?)<\/\1>/s.exec(from)?.[2] ?? from)), rest: html, all: true };
  if (asks) {
    const said = wordsIn(para[1]!).split(/(?<=[.!?])\s+(?=[A-Z])/);
    const question = said.findLast((s) => s.endsWith('?'));
    if (question) return said.length === 1 && !para[2] && !HELD.test(para[1]!) ? { head: escapeHtml(question), rest: '' } : { head: escapeHtml(question), rest: html, all: true };
  }
  return sentence(para[1]!, para[2]!);
}

/** A note's headline from its words as HTML; `asks` when it is a question, and `max` how much of it the row holds. */
export function headline(html: string, asks = false, max = HEAD_MAX): Headline {
  const { head, rest, all } = cutOf(html.trim(), asks);
  const shown = spoken(head);
  const words = wordsIn(shown);
  const long = words.length > max;
  const line = long ? `${escapeHtml(cutWords(words, max))}…` : shown.replace(/<(?!\/?code>)[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  // Words the row cut, and a link or a picture it cannot hold, are read in the opened note.
  return { head: line, rest: !all && (long || HELD.test(head)) ? `<p>${head}</p>${rest}` : rest };
}
