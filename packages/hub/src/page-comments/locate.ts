/**
 * Where a comment's part stands in the words of its thing now (VAN-3048).
 * A save asks it of each comment on what was saved, and the app asks it of
 * the page it draws, so both find the same words. A passage is matched on
 * its letters and digits alone: the hub reads the page's text and the
 * browser reads what it drew, and the two space and punctuate it apart.
 * The app imports this file, so it imports no code of the hub's.
 */
import { slideNow, type BoxAnchor, type LineAnchor, type PassageAnchor, type SlideAnchor } from './contract.ts';

/** The parts a comment everyone reads may sit on. */
export type SharedAnchor = PassageAnchor | BoxAnchor | LineAnchor | SlideAnchor;

export interface SlideWords {
  readonly id: string;
  readonly title: string;
  readonly text: string;
}

/** What a comment's part is looked for in: the words of a page or a record, a deck's slides, or a diagram's boxes and lines. */
export type PartWords =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'slides'; readonly slides: readonly SlideWords[] }
  | { readonly kind: 'boxes'; readonly boxes: readonly { readonly id: string; readonly name: string }[]; /** Each line, as the names of the boxes it joins. */ readonly lines: readonly (readonly [string, string])[] };

/** How much of the text on each side is kept, and read, to find a passage again. */
const AROUND = 32;
/** Letters and digits of a quote that say enough by themselves to follow it to a new place. */
const LONG = 24;
/** Letters and digits that say enough when they stand in one place only. */
const PLAIN = 12;
/** Letters and digits around a short quote that must still stand there. */
const CONTEXT = 6;

interface Folded {
  readonly text: string;
  /** For each letter kept, where it was. */
  readonly at: readonly number[];
}

const KEPT = /[\p{L}\p{N}]/u;

function fold(text: string): Folded {
  let out = '';
  const at: number[] = [];
  let i = 0;
  for (const ch of text) {
    if (KEPT.test(ch)) {
      for (const c of ch.toLowerCase()) {
        out += c;
        for (let k = 0; k < c.length; k++) at.push(i);
      }
    }
    i += ch.length;
  }
  return { text: out, at };
}

/** How many letters two texts share, read from the end of the first two, or from their start. */
function shared(a: string, b: string, fromEnd: boolean): number {
  const most = Math.min(a.length, b.length);
  let n = 0;
  while (n < most && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n++;
  return n;
}

export interface Span {
  readonly start: number;
  readonly end: number;
}

/** Where the quoted words stand in `text` now, or undefined when they are gone. A short quote that moved out of the words around it is gone: the same few words elsewhere are other words. */
export function locate(q: Pick<PassageAnchor, 'text' | 'start' | 'prefix' | 'suffix'>, text: string): Span | undefined {
  const quote = fold(q.text).text;
  if (!quote) {
    const i = q.text.trim() ? text.indexOf(q.text.trim()) : -1;
    return i < 0 ? undefined : { start: i, end: i + q.text.trim().length };
  }
  const page = fold(text);
  const before = fold(q.prefix).text, after = fold(q.suffix).text;
  const hits: { i: number; score: number; far: number }[] = [];
  for (let i = page.text.indexOf(quote); i >= 0; i = page.text.indexOf(quote, i + 1)) {
    const score = shared(before, page.text.slice(Math.max(0, i - before.length), i), true) + shared(after, page.text.slice(i + quote.length, i + quote.length + after.length), false);
    hits.push({ i, score, far: Math.abs(page.at[i]! - q.start) });
  }
  const best = hits.sort((a, b) => b.score - a.score || a.far - b.far)[0];
  if (!best) return undefined;
  const need = quote.length >= LONG || (hits.length === 1 && quote.length >= PLAIN) ? 0 : Math.min(CONTEXT, before.length + after.length);
  if (best.score < need) return undefined;
  const last = page.at[best.i + quote.length - 1]!;
  return { start: page.at[best.i]!, end: last + String.fromCodePoint(text.codePointAt(last)!).length };
}

/** The passage as it stands at `span`: its words as they were quoted, and what is around them now. */
export function passageAt(a: Pick<PassageAnchor, 'text'>, text: string, span: Span): PassageAnchor {
  return { kind: 'passage', text: a.text, start: span.start, end: span.end, prefix: text.slice(Math.max(0, span.start - AROUND), span.start), suffix: text.slice(span.end, span.end + AROUND) };
}

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** The slide's place in the deck now, with every word the comment kept still on it. */
function slideAt(a: SlideAnchor, slides: readonly SlideWords[]): SlideAnchor | undefined {
  const i = slideNow(a, slides);
  if (i === undefined) return undefined;
  const slide = slides[i]!;
  if (!a.whole) {
    const said = words(a.words);
    // The words kept are cut at a length, so the last may be half a word.
    if (a.words.length >= 500) said.pop();
    const now = new Set(words(`${slide.title} ${slide.text}`));
    if (said.some((w) => !now.has(w))) return undefined;
  }
  const before = slides[i - 1]?.id, after = slides[i + 1]?.id;
  return { ...a, slide: i, id: slide.id, ...(slide.title ? { title: slide.title.replace(/\s+/g, ' ').trim().slice(0, 300) } : {}), beside: { ...(before !== undefined ? { before } : {}), ...(after !== undefined ? { after } : {}) } };
}

const same = (a: string, b: string): boolean => fold(a).text === fold(b).text;

/** The part as it stands in these words, its place brought up to date; undefined when it is no longer there. */
export function follow(a: SharedAnchor, now: PartWords): SharedAnchor | undefined {
  if (a.kind === 'passage') {
    const span = now.kind === 'text' ? locate(a, now.text) : undefined;
    return span && now.kind === 'text' ? passageAt(a, now.text, span) : undefined;
  }
  if (a.kind === 'slide') return now.kind === 'slides' ? slideAt(a, now.slides) : undefined;
  if (now.kind !== 'boxes') return undefined;
  if (a.kind === 'box') {
    const names = a.ids.map((id) => now.boxes.find((b) => b.id === id)?.name);
    // A comment written with ids alone takes the names they have; one that kept names keeps what it was on.
    return names.every((n) => n !== undefined) ? { ...a, names: a.names.length ? a.names : names } : undefined;
  }
  return now.lines.some(([from, to]) => (same(from, a.from) && same(to, a.to)) || (same(from, a.to) && same(to, a.from))) ? a : undefined;
}

/** The words a comment is on, as it shows them once they are gone. */
export const wordsOf = (a: SharedAnchor): string => (a.kind === 'passage' ? a.text : a.kind === 'slide' && !a.whole ? a.words : '');
