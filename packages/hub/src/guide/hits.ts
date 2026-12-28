/**
 * The pages of Vantage's own guide that answer what a person typed in
 * search, so "how do I make a plan" finds the page and not nothing. A page
 * answers when it holds every word typed. Its name must hold one of them;
 * with two words or more, its line or the name of one of its parts will do.
 */
import { chapterNumber, guideHref, type GuideBook } from './book.ts';
import { shippedGuide } from './shipped.ts';

/** Words a question is made of, which say nothing of what it is about. */
const ASKING = new Set('a an and are be can do does for from get how i in is it make my of on or set the to use what when where who why with you your vantage'.split(' '));
/** The least a person types before the guide answers. */
const LEAST = 3;
/** What a word in a page's name counts, past any number of lesser places. */
const IN_TITLE = 9;

const wordsOf = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** One word in one or in many. */
const stem = (w: string): string => (w.length > LEAST && w.endsWith('s') ? w.slice(0, -1) : w);

export interface GuideHit {
  readonly title: string;
  readonly href: string;
  /** Its chapter, for a page of the book. */
  readonly no?: number;
}

export function guideHits(typed: string, most: number, b: GuideBook = shippedGuide()): GuideHit[] {
  const asked = [...new Set(wordsOf(typed).filter((w) => !ASKING.has(w)).map(stem))];
  if (asked.join('').length < LEAST) return [];
  const holds = (text: string, w: string): boolean => wordsOf(text).some((x) => x.startsWith(w));
  const found: { readonly hit: GuideHit; readonly score: number }[] = [];
  for (const p of b.pages.values()) {
    const parts = [...p.text.matchAll(/\*\*([^*\n]+)\*\*|^##+ (.+)$/gm)].map((m) => m[1] ?? m[2]!).join(' ');
    let score = 0;
    let named = false;
    let all = true;
    for (const w of asked) {
      const at = holds(p.title, w) ? IN_TITLE : holds(p.line, w) ? 3 : holds(parts, w) ? 2 : 0;
      score += at;
      named ||= at === IN_TITLE;
      if (!at && !holds(p.text, w)) all = false;
    }
    if (!all || !(named || (score && asked.length > 1))) continue;
    const no = chapterNumber(b, p.id);
    // Of two that fit as well, the shorter name says the thing itself.
    found.push({ hit: { title: p.title, href: guideHref(b, p.id), ...(no ? { no } : {}) }, score: score - wordsOf(p.title).length / 10 });
  }
  return found.sort((x, y) => y.score - x.score).slice(0, most).map((x) => x.hit);
}
